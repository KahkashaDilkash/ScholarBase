#!/usr/bin/env bash
set -euo pipefail

# Fix production assertion-reason corruption directly in the DB.
#
# Usage:
#   bash scripts/exam-prep/fix-production-db.sh
#
# Requires cool_prod.env with DIRECT_URL, and SSH access to the Oracle host.

ENV_FILE="./cool_prod.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: $ENV_FILE not found. Run from repo root." >&2
  exit 2
fi

set -a
. "./$ENV_FILE"
set +a

: "${DIRECT_URL:?missing DIRECT_URL in $ENV_FILE}"

SSH_HOST="${SCHOLARBASE_SSH_HOST:-ubuntu@100.114.43.64}"
SSH_KEY="${SCHOLARBASE_SSH_KEY:-$HOME/.ssh/scholarbase_oracle}"
LOCAL_PORT="${PRISMA_TUNNEL_PORT:-15432}"

# Kill any existing tunnel on this port
if (exec 3<>"/dev/tcp/127.0.0.1/${LOCAL_PORT}") 2>/dev/null; then
  exec 3>&-
  echo "WARNING: Port $LOCAL_PORT is already in use. Existing tunnel may be running."
  echo "         Kill it first: pkill -f 'ssh -N -L ${LOCAL_PORT}'" >&2
  exit 1
fi

DB_PASSWORD=$(printf '%s' "$DIRECT_URL" | sed -E 's#postgresql://[^:]+:([^@]+)@.*#\1#')
if [[ -z "$DB_PASSWORD" || "$DB_PASSWORD" == "$DIRECT_URL" ]]; then
  echo "ERROR: Could not extract database password from DIRECT_URL." >&2
  exit 2
fi

# Discover DB IP
echo "==> Discovering production DB container IP..."
DB_IP=$(ssh -i "$SSH_KEY" -o BatchMode=yes "$SSH_HOST" \
  "sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{println}}{{end}}' 'supabase-db-wymwfhtdtx1numd0ulns7fx8'" \
  2>/dev/null \
  | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1) || true

if [[ -z "$DB_IP" ]]; then
  echo "ERROR: Could not discover DB container on $SSH_HOST." >&2
  exit 1
fi
echo "    DB_IP=$DB_IP"

# Open SSH tunnel
echo "==> Opening SSH tunnel on localhost:$LOCAL_PORT -> $DB_IP:5432..."
TUNNEL_LOG="$(mktemp -t scholarbase-fix-tunnel.XXXXXX)"
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=10 -o ServerAliveCountMax=6 \
  -i "$SSH_KEY" -L "$LOCAL_PORT:$DB_IP:5432" "$SSH_HOST" \
  2>"$TUNNEL_LOG" &
TUNNEL_PID=$!

cleanup() {
  kill "$TUNNEL_PID" 2>/dev/null || true
  wait "$TUNNEL_PID" 2>/dev/null || true
  rm -f "$TUNNEL_LOG"
}
trap cleanup EXIT INT TERM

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

echo "==> Running assertion-reason DB fix..."
node scripts/exam-prep/fix-production-assertion-reason.mjs
