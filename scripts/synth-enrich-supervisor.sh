#!/usr/bin/env bash
# scripts/synth-enrich-supervisor.sh
#
# Keeps Scholar Synth enrichment running on this machine against the
# production database (reached through an SSH tunnel), without ever stopping
# on its own:
#   - reopens the tunnel when it drops,
#   - restarts `next dev` when it stops answering,
#   - backs off (and keeps trying) when the AI providers answer 429/5xx,
#   - logs one line per attempt to $SYNTH_ENRICH_LOG.
#
# The cron itself holds the Redis lease, so this supervisor can safely coexist
# with another run: a locked run just returns 202 and is retried.
#
# Usage:
#   scripts/synth-enrich-supervisor.sh                 # foreground
#   nohup scripts/synth-enrich-supervisor.sh &         # keep it alive
#   kill "$(cat /tmp/opencode/synth-enrich-supervisor.pid)"   # stop it
#
# Env knobs: SYNTH_ENRICH_LIMIT (20), SYNTH_ENRICH_SHARDS (1),
# SYNTH_ENRICH_INTERVAL_SECONDS (10), SYNTH_ENRICH_CURL_TIMEOUT_SECONDS (300),
# SYNTH_ENRICH_MAX_BACKOFF_SECONDS (1800), SYNTH_ENRICH_LOG, SYNTH_ENRICH_PID_FILE,
# PROD_TUNNEL_PORT (15442), PRODUCTION_DB_CONTAINER, SYNTH_SSH_HOST, SYNTH_SSH_KEY.
set -uo pipefail

cd "$(dirname "$0")/.."

# Load .env first: the knobs below are assigned once, so sourcing it later
# would silently ignore SYNTH_ENRICH_SHARDS and friends set in .env.
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

LOG_FILE="${SYNTH_ENRICH_LOG:-/tmp/opencode/synth-enrich-supervisor.log}"
PID_FILE="${SYNTH_ENRICH_PID_FILE:-/tmp/opencode/synth-enrich-supervisor.pid}"
LIMIT="${SYNTH_ENRICH_LIMIT:-20}"
# Parallel worker slots. Each shard holds its own Redis lease and pops from the
# shared pool atomically, so they never walk the same paper.
SHARDS="${SYNTH_ENRICH_SHARDS:-1}"
INTERVAL="${SYNTH_ENRICH_INTERVAL_SECONDS:-10}"
MAX_BACKOFF="${SYNTH_ENRICH_MAX_BACKOFF_SECONDS:-300}"
# Must exceed SYNTH_PDF_WALK_BUDGET_MS plus the parallel AI extraction of a run.
CURL_TIMEOUT="${SYNTH_ENRICH_CURL_TIMEOUT_SECONDS:-300}"
PROD_TUNNEL_PORT="${PROD_TUNNEL_PORT:-15442}"
DB_CONTAINER="${PRODUCTION_DB_CONTAINER:-supabase-db-wymwfhtdtx1numd0ulns7fx8}"
SSH_HOST="${SYNTH_SSH_HOST:-ubuntu@100.114.43.64}"
SSH_KEY="${SYNTH_SSH_KEY:-$HOME/.ssh/scholarbase_oracle}"
# A gap this large between loop iterations means the machine was suspended:
# even a full cycle plus the maximum backoff stays well below it.
RESUME_MARKER="${SYNTH_ENRICH_RESUME_MARKER:-/tmp/opencode/synth-enrich-supervisor.clock}"
RESUME_GAP_SECONDS="${SYNTH_ENRICH_RESUME_GAP_SECONDS:-900}"

mkdir -p "$(dirname "$LOG_FILE")"
echo $$ > "$PID_FILE"
trap 'rm -f "$PID_FILE"' EXIT
# A trapped TERM must still stop the loop; without the exit the handler runs
# and the supervisor keeps going while the caller thinks it is dead.
trap 'exit 0' INT TERM

log() { echo "$(date -Is) $*" >> "$LOG_FILE"; }

db_password() {
  echo "${DIRECT_URL_PROD:-}" |
    sed -E 's#postgresql://postgres(\.[^:]*)?:([^@]+)@.*#\2#'
}

ensure_tunnel() {
  if ss -ltn 2>/dev/null | grep -q ":${PROD_TUNNEL_PORT} "; then return 0; fi
  log "tunnel: reopening port ${PROD_TUNNEL_PORT}"
  local db_ip
  db_ip=$(ssh -i "$SSH_KEY" -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
    "sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{println}}{{end}}' ${DB_CONTAINER}" 2>/dev/null |
    grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1)
  if [ -z "$db_ip" ]; then
    log "tunnel: could not discover the database container IP"
    return 1
  fi
  nohup ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=10 -o ServerAliveCountMax=6 \
    -i "$SSH_KEY" -L "${PROD_TUNNEL_PORT}:${db_ip}:5432" "$SSH_HOST" >>"$LOG_FILE" 2>&1 &
  local i
  for i in $(seq 1 20); do
    if (exec 3<>"/dev/tcp/127.0.0.1/${PROD_TUNNEL_PORT}") 2>/dev/null; then
      exec 3>&-
      log "tunnel: ready"
      return 0
    fi
    sleep 1
  done
  log "tunnel: did not become ready"
  return 1
}

ensure_server() {
  local code
  # Hard timeout: a dev server that accepts the connection but never answers
  # (event loop busy with PDF parsing) used to hang the whole supervisor here.
  code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/health 2>/dev/null)
  if [ "$code" = "200" ]; then return 0; fi
  log "server: unhealthy (${code:-no response}); restarting next dev"
  pgrep -f 'ScholarBase/node_modules/.bin/next dev' | xargs -r kill 2>/dev/null
  sleep 2
  local password
  password=$(db_password)
  # Node's Happy Eyeballs address selection can hang against some networks
  # (observed after a laptop resume: every Upstash request timed out while
  # curl reached the same host fine). Keep the plain IPv4 order.
  NODE_OPTIONS="--no-network-family-autoselection${NODE_OPTIONS:+ $NODE_OPTIONS}" \
    DATABASE_URL="postgresql://postgres:${password}@127.0.0.1:${PROD_TUNNEL_PORT}/postgres" \
    DIRECT_URL="postgresql://postgres:${password}@127.0.0.1:${PROD_TUNNEL_PORT}/postgres" \
    # Pin the port: without it Next silently moves to 3001+ when 3000 is still
    # held by a dying process, and the health check on 3000 never passes again.
    nohup npm run dev -- -p 3000 >>"$LOG_FILE" 2>&1 &
  local i
  for i in $(seq 1 90); do
    if [ "$(curl -s -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/health 2>/dev/null)" = "200" ]; then
      log "server: ready"
      return 0
    fi
    sleep 2
  done
  log "server: failed to become ready"
  return 1
}

# Wall-clock gap detector: after a suspend the SSH tunnel still looks bound
# locally and the dev server still answers HTTP, but their sockets are dead and
# every Upstash/DB request times out. Resetting both is what makes the resume
# instant instead of half an hour of failing cycles.
detect_resume() {
  local now previous
  now=$(date +%s)
  previous=$(cat "$RESUME_MARKER" 2>/dev/null || echo "$now")
  echo "$now" > "$RESUME_MARKER"
  [ $((now - previous)) -gt "$RESUME_GAP_SECONDS" ]
}

force_recover() {
  log "resume detected (gap > ${RESUME_GAP_SECONDS}s): resetting tunnel and dev server"
  pgrep -f "ssh -N .*-L ${PROD_TUNNEL_PORT}:" | xargs -r kill 2>/dev/null
  pgrep -f 'ScholarBase/node_modules/.bin/next dev' | xargs -r kill 2>/dev/null
  sleep 2
}

backoff=$INTERVAL
log "supervisor: start (limit=${LIMIT} shards=${SHARDS} interval=${INTERVAL}s pid=$$)"
while true; do
  if detect_resume; then
    force_recover
  fi
  if ! ensure_tunnel || ! ensure_server; then
    sleep 60
    continue
  fi

  # Wait only on these curls: the tunnel and dev server are also children of
  # this shell and a bare `wait` would block on them forever.
  local_tmp=$(mktemp)
  shard_pids=()
  for shard in $(seq 0 $((SHARDS - 1))); do
    (
      curl -s -m "$CURL_TIMEOUT" -H "Authorization: Bearer ${CRON_SECRET:-}" \
        "http://127.0.0.1:3000/api/cron/enrich-synth-papers?limit=${LIMIT}&shard=${shard}" >>"$local_tmp"
      echo >>"$local_tmp"
    ) &
    shard_pids+=($!)
  done
  for shard_pid in "${shard_pids[@]}"; do wait "$shard_pid"; done
  response=$(cat "$local_tmp")
  rm -f "$local_tmp"
  log "run: $(echo "$response" | tr '\n' ' ')"

  # A quota window or a provider outage is temporary: back off, then continue.
  # Only when EVERY shard was rate-limited (or the request itself failed) is
  # there nothing left to try - one shard's 429 must not pause the others.
  rate_limited=$(echo "$response" | grep -oE '"aiFailedReasons"' | wc -l)
  hard_errors=$(echo "$response" | grep -oE '"error"' | wc -l)
  if [ -z "$response" ] ||
    [ "$hard_errors" -gt 0 ] ||
    [ "$rate_limited" -ge "$SHARDS" ]; then
    backoff=$((backoff * 2))
    [ "$backoff" -gt "$MAX_BACKOFF" ] && backoff=$MAX_BACKOFF
    log "backoff: ${backoff}s (rate-limited shards: ${rate_limited}/${SHARDS})"
    sleep "$backoff"
  else
    backoff=$INTERVAL
    sleep "$INTERVAL"
  fi
done
