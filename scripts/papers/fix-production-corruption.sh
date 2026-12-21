#!/usr/bin/env bash
set -euo pipefail

# Fix production option/stem corruption end-to-end:
#   1. Source cool_prod.env (secrets stay in that file; this script never prints them)
#   2. Open an SSH tunnel to the production DB container
#   3. Point DATABASE_URL at the local tunnel
#   4. Scan all production ExamQuestion rows for corruption (read-only)
#   5. Re-import each fixed extracted.json if corruption is found
#   6. Re-verify until zero corrupted questions remain
#
# Usage:
#   bash scripts/papers/fix-production-corruption.sh
#
# Required env (from cool_prod.env):
#   SCHOLARBASE_SSH_HOST, SCHOLARBASE_SSH_KEY, DIRECT_URL,
#   PRODUCTION_DB_CONTAINER (optional, defaults to supabase-db-wymwfhtdtx1numd0ulns7fx8)

ENV_FILE="./cool_prod.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: $ENV_FILE not found. Run from repo root." >&2
  exit 2
fi

set -a
. "./$ENV_FILE"
set +a

# SCHOLARBASE_SSH_HOST / SCHOLARBASE_SSH_KEY are not in cool_prod.env;
# import-pyq-env.sh provides defaults, mirror them here.
SCHOLARBASE_SSH_HOST="${SCHOLARBASE_SSH_HOST:-ubuntu@100.114.43.64}"
SCHOLARBASE_SSH_KEY="${SCHOLARBASE_SSH_KEY:-$HOME/.ssh/scholarbase_oracle}"
: "${DIRECT_URL:?missing DIRECT_URL in $ENV_FILE}"

PRODUCTION_DB_CONTAINER="${PRODUCTION_DB_CONTAINER:-supabase-db-wymwfhtdtx1numd0ulns7fx8}"
LOCAL_PORT="${PRISMA_TUNNEL_PORT:-15432}"
TUNNEL_LOG="$(mktemp -t scholarbase-fix-tunnel.XXXXXX)"
TUNNEL_PID=""

cleanup() {
  if [[ -n "${TUNNEL_PID:-}" ]]; then
    kill "$TUNNEL_PID" 2>/dev/null || true
    wait "$TUNNEL_PID" 2>/dev/null || true
  fi
  rm -f "$TUNNEL_LOG"
}
trap cleanup EXIT INT TERM

DB_PASSWORD=$(printf '%s' "$DIRECT_URL" | sed -E 's#postgresql://[^:]+:([^@]+)@.*#\1#')
if [[ -z "$DB_PASSWORD" || "$DB_PASSWORD" == "$DIRECT_URL" ]]; then
  echo "ERROR: Could not extract database password from DIRECT_URL." >&2
  exit 2
fi

echo "==> Discovering production DB container IP..."
DB_IP=$(ssh -i "$SCHOLARBASE_SSH_KEY" -o BatchMode=yes "$SCHOLARBASE_SSH_HOST" \
  "sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{println}}{{end}}' '$PRODUCTION_DB_CONTAINER'" \
  2>/dev/null \
  | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1) || true

if [[ -z "$DB_IP" ]]; then
  echo "ERROR: Could not discover $PRODUCTION_DB_CONTAINER on $SCHOLARBASE_SSH_HOST." >&2
  exit 1
fi
echo "    DB_IP=$DB_IP"

echo "==> Opening SSH tunnel on localhost:$LOCAL_PORT -> $DB_IP:5432..."
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=10 -o ServerAliveCountMax=6 \
  -i "$SCHOLARBASE_SSH_KEY" -L "$LOCAL_PORT:$DB_IP:5432" "$SCHOLARBASE_SSH_HOST" \
  2>"$TUNNEL_LOG" &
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
echo "    Tunnel ready."

export DATABASE_URL="postgresql://postgres:${DB_PASSWORD}@127.0.0.1:${LOCAL_PORT}/postgres"
export DIRECT_URL="$DATABASE_URL"

# Repo root is two levels up from scripts/papers/
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# List of extracted.json files already fixed locally (from PDFs where needed).
FIXED_FILES=(
  "data/papers/08/2013/ugc-net-commerce-june-2013-paper-3/out-june-2013-paper-3/extracted.json"
  "data/papers/08/2014/ugc-net-commerce-december-2014-paper-3/out-december-2014-paper-3/extracted.json"
  "data/papers/08/2014/ugc-net-commerce-june-2014-paper-2/out-june-2014-paper-2/extracted.json"
  "data/papers/17/2014/ugc-net-management-december-2014-paper-3/out-december-2014-paper-3/extracted.json"
  "data/papers/55/2014/ugc-net-hrm-december-2014-paper-3/out-december-2014-paper-3/extracted.json"
  "data/papers/55/2017/ugc-net-hrm-january-2017-paper-3/out-january-2017-paper-3/extracted.json"
  "data/papers/08/2014/ugc-net-commerce-december-2014-paper-2/out-december-2014-paper-2/extracted.json"
  "data/papers/87/2021/ugc-net-computer-science-and-applications-november-2021/out-november-2021/extracted.json"
)

run_verify() {
  echo "==> Scanning production ExamQuestion rows for corruption (read-only)..."
  node "$REPO_ROOT/scripts/exam-prep/verify-question-options.mjs"
}

run_verify || true

# If corrupted questions exist, re-import the fixed extracted.json files.
ATTEMPT=0
MAX_ATTEMPTS=5
while true; do
  ATTEMPT=$((ATTEMPT + 1))
  if [[ $ATTEMPT -gt $MAX_ATTEMPTS ]]; then
    echo "ERROR: Still corrupted after $MAX_ATTEMPTS attempts. Stopping." >&2
    exit 1
  fi

  # Re-check corruption count before importing.
  if node "$REPO_ROOT/scripts/exam-prep/verify-question-options.mjs" >/tmp/kilo/verify-out.txt 2>&1; then
    echo "==> All production questions verified clean. Done."
    exit 0
  fi

  echo "    Corruption still present (attempt $ATTEMPT). Re-importing fixed files..."
  tail -20 /tmp/kilo/verify-out.txt

  for f in "${FIXED_FILES[@]}"; do
    full="$REPO_ROOT/$f"
    if [[ ! -f "$full" ]]; then
      echo "    WARNING: not found, skipping: $f" >&2
      continue
    fi
    echo "    Re-importing: $f"
    ALLOW_INCOMPLETE=""
    if [[ "$f" == *"computer-science-and-applications-november-2021"* ]]; then
      ALLOW_INCOMPLETE="--allow-incomplete"
    fi
    bash "$REPO_ROOT/scripts/exam-prep/import-pyq-env.sh" --production \
      --file "$full" \
      --confirm-production --publish \
      $ALLOW_INCOMPLETE \
      >/tmp/kilo/import-$(basename "$f").log 2>&1 || {
        echo "    WARNING: import failed for $f; see /tmp/kilo/import-$(basename "$f").log" >&2
      }
  done

  echo "    Re-import batch complete. Re-verifying..."
done
