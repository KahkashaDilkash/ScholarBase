#!/usr/bin/env bash
# scripts/exam-prep/deploy-pyq.sh
#
# Deploys an extracted UGC-NET PYQ paper (produced by
# scripts/exam-prep/extract_pyq.py) to the selected database (--staging uses
# cool_staging.env, --production uses cool_prod.env) through an SSH tunnel.
# Imports are UNPUBLISHED unless --publish is explicitly passed; production
# publishing additionally requires --confirm-production (parity with
# import-pyq-env.sh).
#
# This script only handles the database import step. The PDF extraction step
# (scripts/exam-prep/extract_pyq.py) runs locally and produces the
# extracted.json file that this script consumes.
#
# Usage:
#   # Import an already-extracted paper (draft, not visible in Question Bank)
#   bash scripts/exam-prep/deploy-pyq.sh --staging \
#     --file data/papers/00/out-22-june-morning/extracted.json
#
#   # Import + publish to the Question Bank
#   bash scripts/exam-prep/deploy-pyq.sh --staging \
#     --file data/papers/00/out-22-june-morning/extracted.json --publish
#
#   # Production: import + publish (both flags required)
#   bash scripts/exam-prep/deploy-pyq.sh --production \
#     --file data/papers/00/2026/out-22-june-morning/extracted.json \
#     --confirm-production --publish
#
#   # Also seed syllabus units before importing
#   bash scripts/exam-prep/deploy-pyq.sh --staging \
#     --seed-syllabus --file data/papers/00/out-22-june-morning/extracted.json
#
#   # Full pipeline: extract a PDF then import the result
#   bash scripts/exam-prep/deploy-pyq.sh --staging \
#     --pdf data/papers/00/UGC_NET_Paper_1_22_June_Morning_Questions.pdf \
#     --answer-key-pdf data/papers/00/UGC_NET_Paper_1_22_June_Morning_Answer_Key.pdf \
#     --paper-title "UGC-NET Paper 1 22 June Morning" --year 2026 \
#     --session "June 2026" --shift Morning --publish
#
# Requires: cool_staging.env (DIRECT_URL + SUPABASE_* for visual uploads)
#           SSH key at $HOME/.ssh/scholarbase_oracle
set -euo pipefail

TARGET="${1:-}"
case "$TARGET" in
  --staging)
    ENVIRONMENT="STAGING"
    ENV_FILE="cool_staging.env"
    DB_CONTAINER="${STAGING_DB_CONTAINER:-supabase-db-1gzzigqz5jnyp8nsmjxzcauc}"
    ;;
  --production)
    ENVIRONMENT="PRODUCTION"
    ENV_FILE="cool_prod.env"
    DB_CONTAINER="${PRODUCTION_DB_CONTAINER:-supabase-db-wymwfhtdtx1numd0ulns7fx8}"
    ;;
  *)
    echo "Usage: $0 --staging|--production [options]" >&2
    exit 2
    ;;
esac
shift || true

# ---- Parse remaining options ----
FILE_PATH=""
PDF_PATH=""
ANSWER_KEY_PDF=""
PAPER_TITLE=""
YEAR=""
SESSION=""
SHIFT=""
SUBJECT="ugc-net-paper-1"
EXPECTED_QUESTIONS="50"
OUT_DIR=""
WITH_EXPLANATIONS=0
EXPLAIN_BATCH_SIZE=""
MODEL=""
GROQ_MODEL=""
DELAY=""
SEED_SYLLABUS=0
PUBLISH=0
CONFIRM_PRODUCTION=0
NO_UPLOAD=0
ALLOW_INCOMPLETE=0
FORCE=0
AUTHOR_ID=""

while (($# > 0)); do
  case "$1" in
    --file)
      [[ $# -ge 2 ]] || { echo "Missing value for --file" >&2; exit 2; }
      FILE_PATH="$2"; shift 2 ;;
    --pdf)
      [[ $# -ge 2 ]] || { echo "Missing value for --pdf" >&2; exit 2; }
      PDF_PATH="$2"; shift 2 ;;
    --answer-key-pdf)
      [[ $# -ge 2 ]] || { echo "Missing value for --answer-key-pdf" >&2; exit 2; }
      ANSWER_KEY_PDF="$2"; shift 2 ;;
    --paper-title)
      [[ $# -ge 2 ]] || { echo "Missing value for --paper-title" >&2; exit 2; }
      PAPER_TITLE="$2"; shift 2 ;;
    --year)
      [[ $# -ge 2 ]] || { echo "Missing value for --year" >&2; exit 2; }
      YEAR="$2"; shift 2 ;;
    --session)
      [[ $# -ge 2 ]] || { echo "Missing value for --session" >&2; exit 2; }
      SESSION="$2"; shift 2 ;;
    --shift)
      [[ $# -ge 2 ]] || { echo "Missing value for --shift" >&2; exit 2; }
      SHIFT="$2"; shift 2 ;;
    --subject)
      [[ $# -ge 2 ]] || { echo "Missing value for --subject" >&2; exit 2; }
      SUBJECT="$2"; shift 2 ;;
    --expected-questions)
      [[ $# -ge 2 ]] || { echo "Missing value for --expected-questions" >&2; exit 2; }
      EXPECTED_QUESTIONS="$2"; shift 2 ;;
    --out-dir)
      [[ $# -ge 2 ]] || { echo "Missing value for --out-dir" >&2; exit 2; }
      OUT_DIR="$2"; shift 2 ;;
    --with-explanations) WITH_EXPLANATIONS=1; shift ;;
    --explain-batch-size)
      [[ $# -ge 2 ]] || { echo "Missing value for --explain-batch-size" >&2; exit 2; }
      EXPLAIN_BATCH_SIZE="$2"; shift 2 ;;
    --model)
      [[ $# -ge 2 ]] || { echo "Missing value for --model" >&2; exit 2; }
      MODEL="$2"; shift 2 ;;
    --groq-model)
      [[ $# -ge 2 ]] || { echo "Missing value for --groq-model" >&2; exit 2; }
      GROQ_MODEL="$2"; shift 2 ;;
    --delay)
      [[ $# -ge 2 ]] || { echo "Missing value for --delay" >&2; exit 2; }
      DELAY="$2"; shift 2 ;;
    --seed-syllabus) SEED_SYLLABUS=1; shift ;;
    --publish) PUBLISH=1; shift ;;
    --confirm-production) CONFIRM_PRODUCTION=1; shift ;;
    --no-upload) NO_UPLOAD=1; shift ;;
    --allow-incomplete) ALLOW_INCOMPLETE=1; shift ;;
    --force) FORCE=1; shift ;;
    --author-id)
      [[ $# -ge 2 ]] || { echo "Missing value for --author-id" >&2; exit 2; }
      AUTHOR_ID="$2"; shift 2 ;;
    *)
      echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

# ---- Validate environment file ----
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Environment file not found: $ENV_FILE" >&2
  exit 1
fi

# ---- Validate SSH key ----
SSH_HOST="${SCHOLARBASE_SSH_HOST:-ubuntu@100.114.43.64}"
SSH_KEY="${SCHOLARBASE_SSH_KEY:-$HOME/.ssh/scholarbase_oracle}"

if [[ ! -r "$SSH_KEY" ]]; then
  echo "ERROR: SSH key not found or unreadable: $SSH_KEY" >&2
  exit 1
fi

# ---- Load target env (authoritative) ----
set +u
set -a
. "./$ENV_FILE"
set +a
set -u

if [[ -z "${DIRECT_URL:-}" ]]; then
  echo "ERROR: DIRECT_URL is missing from $ENV_FILE." >&2
  exit 1
fi

# Mirror import-pyq-env.sh: production publishing is a deliberate two-flag act.
if [[ "$ENVIRONMENT" == "PRODUCTION" && "$PUBLISH" -eq 1 && "$CONFIRM_PRODUCTION" -ne 1 ]]; then
  echo "ERROR: Production publishing requires --confirm-production --publish." >&2
  exit 2
fi

# ---- Extract database password from DIRECT_URL ----
DB_PASSWORD=$(printf '%s' "$DIRECT_URL" | sed -E 's#postgresql://[^:]+:([^@]+)@.*#\1#')
if [[ -z "$DB_PASSWORD" || "$DB_PASSWORD" == "$DIRECT_URL" ]]; then
  echo "ERROR: Could not extract the database password from DIRECT_URL." >&2
  exit 1
fi

echo "============================================="
echo "  PYQ Deployment — $ENVIRONMENT"
echo "============================================="
echo ""
echo "Target environment: $ENVIRONMENT"
echo "Database container: $DB_CONTAINER"
echo ""
# ---- Optional: run PDF extraction locally (no DB needed) ----
if [[ -n "$PDF_PATH" ]]; then
  if [[ ! -f "$PDF_PATH" ]]; then
    echo "ERROR: PDF not found: $PDF_PATH" >&2
    exit 1
  fi

  if [[ -z "$PAPER_TITLE" || -z "$YEAR" || -z "$SESSION" || -z "$SHIFT" ]]; then
    echo "ERROR: --paper-title, --year, --session, and --shift are required with --pdf." >&2
    exit 2
  fi

  if [[ -z "$OUT_DIR" ]]; then
    PAPER_SLUG=$(echo "$PAPER_TITLE" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g; s/--*/-/g; s/^-//; s/-$//')
    CYCLE_SLUG=$(echo "${SUBJECT}-${YEAR}-${SESSION}-${SHIFT}" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g; s/--*/-/g; s/^-//; s/-$//')
    OUT_DIR="data/papers/00/out-${CYCLE_SLUG}"
  fi

  EXTRACT_ARGS=(
    --pdf "$PDF_PATH"
    --subject "$SUBJECT"
    --paper-title "$PAPER_TITLE"
    --year "$YEAR"
    --session "$SESSION"
    --shift "$SHIFT"
    --expected-questions "$EXPECTED_QUESTIONS"
    --out-dir "$OUT_DIR"
  )

  if [[ -n "$ANSWER_KEY_PDF" ]]; then
    if [[ ! -f "$ANSWER_KEY_PDF" ]]; then
      echo "ERROR: Answer key PDF not found: $ANSWER_KEY_PDF" >&2
      exit 1
    fi
    EXTRACT_ARGS+=(--answer-key-pdf "$ANSWER_KEY_PDF")
  fi

  if [[ "$WITH_EXPLANATIONS" -eq 1 ]]; then
    EXTRACT_ARGS+=(--with-explanations)
  fi

  if [[ -n "$EXPLAIN_BATCH_SIZE" ]]; then
    EXTRACT_ARGS+=(--explain-batch-size "$EXPLAIN_BATCH_SIZE")
  fi

  if [[ -n "$MODEL" ]]; then
    EXTRACT_ARGS+=(--model "$MODEL")
  fi

  if [[ -n "$GROQ_MODEL" ]]; then
    EXTRACT_ARGS+=(--groq-model "$GROQ_MODEL")
  fi

  if [[ -n "$DELAY" ]]; then
    EXTRACT_ARGS+=(--delay "$DELAY")
  fi

  if [[ "$FORCE" -eq 1 ]]; then
    EXTRACT_ARGS+=(--force)
  fi

  echo "---------------------------------------------"
  echo "  Step 1: Extracting PYQ PDF"
  echo "---------------------------------------------"
  echo "  PDF: $PDF_PATH"
  echo "  Output: $OUT_DIR"
  echo ""
  python3 scripts/exam-prep/extract_pyq.py "${EXTRACT_ARGS[@]}"

  FILE_PATH="$OUT_DIR/extracted.json"
  echo ""
  echo "  Extraction complete: $FILE_PATH"
  echo ""
fi

if [[ -z "$FILE_PATH" ]]; then
  echo "ERROR: --file (or --pdf to extract first) is required." >&2
  exit 2
fi

if [[ ! -f "$FILE_PATH" ]]; then
  echo "ERROR: extracted.json not found: $FILE_PATH" >&2
  exit 2
fi

# ---- Discover database container IP ----
echo "Discovering database container IP ($DB_CONTAINER)..."
DB_IP=$(ssh -i "$SSH_KEY" -o BatchMode=yes "$SSH_HOST" \
  "sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{println}}{{end}}' $DB_CONTAINER" 2>/dev/null \
  | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1) || true

if [[ -z "$DB_IP" ]]; then
  echo "ERROR: Could not discover database container IP." >&2
  echo "  Make sure you can SSH to $SSH_HOST and the container $DB_CONTAINER is running." >&2
  exit 1
fi
echo "  Database IP: $DB_IP"

# ---- Pick a free local port ----
LOCAL_PORT=""
for candidate_port in $(seq 15432 15442); do
  if ! (exec 3<>/dev/tcp/127.0.0.1/${candidate_port}) 2>/dev/null; then
    LOCAL_PORT="$candidate_port"
    break
  fi
done

if [[ -z "$LOCAL_PORT" ]]; then
  echo "ERROR: No free local port found in 15432-15442." >&2
  exit 1
fi

# ---- Open SSH tunnel ----
TUNNEL_PID=""
TUNNEL_LOG=""

cleanup() {
  echo ""
  echo "Stopping SSH tunnel..."
  if [[ -n "$TUNNEL_PID" ]]; then kill "$TUNNEL_PID" 2>/dev/null || true; fi
  if [[ -n "$TUNNEL_LOG" ]]; then rm -f "$TUNNEL_LOG"; fi
}
trap cleanup EXIT INT TERM

echo "Opening SSH tunnel on local port $LOCAL_PORT -> $DB_IP:5432..."
TUNNEL_LOG=$(mktemp -t scholarbase-pyq-deploy.XXXXXX)
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=10 -o ServerAliveCountMax=6 \
  -i "$SSH_KEY" -L "$LOCAL_PORT:$DB_IP:5432" "$SSH_HOST" 2>"$TUNNEL_LOG" &
TUNNEL_PID=$!

tunnel_ready=0
for _ in $(seq 1 30); do
  if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    echo "ERROR: SSH tunnel exited before it became ready."
    sed -n '1,20p' "$TUNNEL_LOG" >&2
    exit 1
  fi
  if (exec 3<>/dev/tcp/127.0.0.1/${LOCAL_PORT}) 2>/dev/null; then
    exec 3>&-
    tunnel_ready=1
    break
  fi
  sleep 1
done

if [[ "$tunnel_ready" -ne 1 ]]; then
  echo "ERROR: SSH tunnel did not accept connections on 127.0.0.1:${LOCAL_PORT} within 30s."
  sed -n '1,20p' "$TUNNEL_LOG" >&2
  exit 1
fi

# ---- Override DATABASE_URL/DIRECT_URL to point through the tunnel ----
export DATABASE_URL="postgresql://postgres:${DB_PASSWORD}@127.0.0.1:${LOCAL_PORT}/postgres"
export DIRECT_URL="$DATABASE_URL"

echo ""
echo "============================================="
echo "  Step 2: Importing PYQ to $ENVIRONMENT database"
echo "============================================="
echo ""

# ---- Seed syllabus if requested ----
IMPORT_ARGS=()
if [[ "$SEED_SYLLABUS" -eq 1 ]]; then
  IMPORT_ARGS+=(--seed-syllabus)
fi

if [[ "$PUBLISH" -eq 1 ]]; then
  IMPORT_ARGS+=(--publish)
fi

if [[ "$NO_UPLOAD" -eq 1 ]]; then
  IMPORT_ARGS+=(--no-upload)
fi

if [[ "$ALLOW_INCOMPLETE" -eq 1 ]]; then
  IMPORT_ARGS+=(--allow-incomplete)
fi

IMPORT_ARGS+=(--file "$FILE_PATH")

if [[ -n "$AUTHOR_ID" ]]; then
  IMPORT_ARGS+=(--author-id "$AUTHOR_ID")
fi

node scripts/exam-prep/import-pyq.mjs "${IMPORT_ARGS[@]}"

echo ""
echo "============================================="
echo "  PYQ deployment to $ENVIRONMENT complete"
echo "============================================="

