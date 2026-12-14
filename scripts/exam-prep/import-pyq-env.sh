#!/usr/bin/env bash
set -euo pipefail

# Imports an extracted exam paper into the selected remote environment through
# the existing Oracle SSH tunnel. Imports are unpublished unless --publish is
# explicitly passed; production publishing also requires --confirm-production.
#
# Examples:
#   bash scripts/exam-prep/import-pyq-env.sh --staging \
#     --file out/commerce-june-2026/extracted.json --seed-syllabus
#   bash scripts/exam-prep/import-pyq-env.sh --production \
#     --file out/commerce-june-2026/extracted.json
#   bash scripts/exam-prep/import-pyq-env.sh --production \
#     --file out/commerce-june-2026/extracted.json \
#     --confirm-production --publish

TARGET="${1:-}"
shift || true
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
    echo "Usage: $0 --staging|--production --file <extracted.json> [options]" >&2
    exit 2
    ;;
esac

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Environment file not found: $ENV_FILE" >&2
  exit 1
fi

set +u
set -a
. "./$ENV_FILE"
set +a
set -u

SSH_HOST="${SCHOLARBASE_SSH_HOST:-ubuntu@100.114.43.64}"
SSH_KEY="${SCHOLARBASE_SSH_KEY:-$HOME/.ssh/scholarbase_oracle}"
LOCAL_PORT="${PRISMA_TUNNEL_PORT:-}"
TUNNEL_PID=""
TUNNEL_LOG=""

cleanup() {
  if [[ -n "$TUNNEL_PID" ]]; then kill "$TUNNEL_PID" 2>/dev/null || true; fi
  if [[ -n "$TUNNEL_LOG" ]]; then rm -f "$TUNNEL_LOG"; fi
}
trap cleanup EXIT INT TERM

if [[ ! -r "$SSH_KEY" ]]; then
  echo "ERROR: SSH key not found or unreadable: $SSH_KEY" >&2
  exit 1
fi
if [[ -z "${DIRECT_URL:-}" ]]; then
  echo "ERROR: DIRECT_URL is missing from $ENV_FILE." >&2
  exit 1
fi

FILE_PATH=""
PUBLISH=0
CONFIRM_PRODUCTION=0
FORWARD_ARGS=()
while (($# > 0)); do
  case "$1" in
    --file)
      [[ $# -ge 2 ]] || { echo "Missing value for --file" >&2; exit 2; }
      FILE_PATH="$2"
      FORWARD_ARGS+=(--file "$2")
      shift 2
      ;;
    --publish)
      PUBLISH=1
      FORWARD_ARGS+=(--publish)
      shift
      ;;
    --confirm-production)
      CONFIRM_PRODUCTION=1
      shift
      ;;
    --)
      shift
      FORWARD_ARGS+=("$@")
      break
      ;;
    *)
      FORWARD_ARGS+=("$1")
      shift
      ;;
  esac
done

if [[ -z "$FILE_PATH" || ! -f "$FILE_PATH" ]]; then
  echo "ERROR: --file must point to an existing extracted.json file." >&2
  exit 2
fi
if [[ "$ENVIRONMENT" == "PRODUCTION" && "$PUBLISH" -eq 1 && "$CONFIRM_PRODUCTION" -ne 1 ]]; then
  echo "ERROR: Production publishing requires --confirm-production --publish." >&2
  exit 2
fi

# The Node importer resolves the author from the selected environment's
# OPENALEX_IMPORT_AUTHOR_ID, then OPENALEX_IMPORT_AUTHOR_EMAIL.
DB_PASSWORD=$(printf '%s' "$DIRECT_URL" | sed -E 's#postgresql://[^:]+:([^@]+)@.*#\1#')
if [[ -z "$DB_PASSWORD" || "$DB_PASSWORD" == "$DIRECT_URL" ]]; then
  echo "ERROR: Could not extract the database password from DIRECT_URL." >&2
  exit 1
fi

echo "Target: $ENVIRONMENT"
echo "Database container: $DB_CONTAINER"
echo "Import author: OPENALEX_IMPORT_AUTHOR_ID or OPENALEX_IMPORT_AUTHOR_EMAIL"
echo "Published: $([[ "$PUBLISH" -eq 1 ]] && echo yes || echo no)"

DB_IP=$(ssh -i "$SSH_KEY" -o BatchMode=yes "$SSH_HOST" \
  "sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{println}}{{end}}' '$DB_CONTAINER'" \
  | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1) || true
if [[ -z "$DB_IP" ]]; then
  echo "ERROR: Could not discover $DB_CONTAINER on $SSH_HOST." >&2
  exit 1
fi

if [[ -z "$LOCAL_PORT" ]]; then
  for candidate_port in $(seq 15432 15442); do
    if ! (exec 3<>"/dev/tcp/127.0.0.1/${candidate_port}") 2>/dev/null; then
      LOCAL_PORT="$candidate_port"
      break
    fi
  done
fi
if [[ -z "$LOCAL_PORT" ]]; then
  echo "ERROR: No free local port found in 15432-15442." >&2
  exit 1
fi

TUNNEL_LOG=$(mktemp -t scholarbase-exam-import.XXXXXX)
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=10 \
  -o ServerAliveCountMax=6 -i "$SSH_KEY" \
  -L "$LOCAL_PORT:$DB_IP:5432" "$SSH_HOST" 2>"$TUNNEL_LOG" &
TUNNEL_PID=$!

tunnel_ready=0
for _ in $(seq 1 30); do
  if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    echo "ERROR: SSH tunnel exited before becoming ready." >&2
    sed -n '1,20p' "$TUNNEL_LOG" >&2
    exit 1
  fi
  if (exec 3<>"/dev/tcp/127.0.0.1/${LOCAL_PORT}") 2>/dev/null; then
    exec 3>&-
    tunnel_ready=1
    break
  fi
  sleep 1
done

if [[ "$tunnel_ready" -ne 1 ]]; then
  echo "ERROR: SSH tunnel did not become ready on port $LOCAL_PORT." >&2
  sed -n '1,20p' "$TUNNEL_LOG" >&2
  exit 1
fi

export DATABASE_URL="postgresql://postgres:${DB_PASSWORD}@127.0.0.1:${LOCAL_PORT}/postgres"
export DIRECT_URL="$DATABASE_URL"
node scripts/exam-prep/import-pyq.mjs "${FORWARD_ARGS[@]}"
