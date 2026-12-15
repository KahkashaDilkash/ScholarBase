#!/usr/bin/env bash
# scripts/production-watchdog.sh
#
# One-shot production liveness check, meant to run from a systemd timer every
# 60 s on the Oracle host. It probes /api/health through Traefik (the same path
# a visitor takes, minus Cloudflare) and, after a run of consecutive failures,
# restarts the production container or triggers a Coolify redeploy.
# A second, alert-only probe on /api/health?deep=1 reports "Node is up but the
# database is unreachable", and Docker's own healthchecks are read for the
# production Supabase stack so a dead auth/storage/realtime container is
# recovered too.
#
# Why a ladder instead of just `docker restart`: production has gone down for
# 21-142 minutes at a time (2026-12-14/15) while `restart=unless-stopped` did
# nothing, because the container had been explicitly stopped or removed. Every
# recovery in that incident was a Coolify redeploy, so when no container is
# left to start the script calls the Coolify deploy API instead.
#
# It probes 127.0.0.1 with --resolve rather than the public URL on purpose:
# Cloudflare answers a plain curl with 403, so a public probe would report a
# "down" site that is actually healthy.
#
#   sudo WATCHDOG_DRY_RUN=1 scripts/production-watchdog.sh   # report, never act
#
# Install: see scripts/systemd/README.md.

set -uo pipefail

PROBE_HOST="${WATCHDOG_PROBE_HOST:-scholarbase.app}"
# Liveness: "is this Node process serving again?" This is what drives recovery.
PROBE_PATH="${WATCHDOG_PROBE_PATH:-/api/health}"
# Diagnosis: "can this process still reach Postgres?" A failure here alerts but
# never restarts, because a slow-but-alive database is not fixed by bouncing the
# app — and bouncing it during a slow-database incident makes that incident worse.
DEEP_PATH="${WATCHDOG_DEEP_PATH:-/api/health?deep=1}"
PROBE_RESOLVE="${WATCHDOG_PROBE_RESOLVE:-${PROBE_HOST}:443:127.0.0.1}"
PROBE_URL="https://${PROBE_HOST}${PROBE_PATH}"
DEEP_URL="https://${PROBE_HOST}${DEEP_PATH}"
PROBE_TIMEOUT="${WATCHDOG_PROBE_TIMEOUT:-8}"

# The production Supabase stack, checked through Docker's own healthchecks.
# Empty disables the sweep.
SUPABASE_STACK="${WATCHDOG_SUPABASE_STACK:-wymwfhtdtx1numd0ulns7fx8}"

# Failures in a row before acting. One failure is a hiccup (a deploy, a GC
# pause); three minutes of a dead origin is not.
FAIL_THRESHOLD="${WATCHDOG_FAIL_THRESHOLD:-3}"
# Do not re-act while a restart or redeploy is still settling.
COOLDOWN_SECONDS="${WATCHDOG_COOLDOWN_SECONDS:-300}"
# A container this young is a deploy in progress, not an outage.
BOOT_GRACE_SECONDS="${WATCHDOG_BOOT_GRACE_SECONDS:-240}"

APP_IMAGE="${WATCHDOG_APP_IMAGE:-scholarbase:production}"
APP_UUID="${WATCHDOG_APP_UUID:-k19yabpevnu7wnyiupridxmw}"
COOLIFY_API="${WATCHDOG_COOLIFY_API:-http://127.0.0.1:8000}"
COOLIFY_TOKEN="${COOLIFY_API_TOKEN:-}"

STATE_DIR="${WATCHDOG_STATE_DIR:-/var/lib/scholarbase-watchdog}"
STATE_FILE="${STATE_DIR}/consecutive-failures"
DEEP_FILE="${STATE_DIR}/deep-failures"
LAST_ACTION_FILE="${STATE_DIR}/last-action"
ALERT_URL="${WATCHDOG_ALERT_URL:-}"
DRY_RUN="${WATCHDOG_DRY_RUN:-0}"

log() {
  printf '%s production-watchdog: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

notify() {
  if [ -n "$ALERT_URL" ]; then
    if [ "${WATCHDOG_ALERT_JSON:-0}" = "1" ]; then
      # Slack reads "text", Discord reads "content"; each ignores the other key.
      curl -fsS -m 5 -X POST -H 'Content-Type: application/json' \
        --data-binary "$(printf '{"text":%s,"content":%s}' "$(json_string "$1")" "$(json_string "$1")")" \
        "$ALERT_URL" >/dev/null 2>&1 || true
    else
      curl -fsS -m 5 -X POST --data-binary "$1" "$ALERT_URL" >/dev/null 2>&1 || true
    fi
  fi
}

json_string() {
  printf '"%s"' "$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
}

read_state() {
  local value
  value=$(cat "$1" 2>/dev/null || echo 0)
  case "$value" in ''|*[!0-9]*) value=0 ;; esac
  printf '%s' "$value"
}

# ------------------------------------------------------- supabase stack sweep
# The app probe proves Next.js -> Supavisor -> Postgres and nothing more. A
# visitor also talks to auth (login), storage (uploads) and realtime directly,
# and none of those failures move the app's own health endpoint. Docker already
# runs a healthcheck on almost every service in the stack, so this reads
# Docker's verdict instead of re-implementing fourteen probes.
#
# Everything except the database is restarted after FAIL_THRESHOLD bad
# observations. The database is alert-only: restarting it drops every pooled
# connection, and an interrupted checkpoint is a worse outcome than a few
# minutes of a degraded stack. That one stays a human decision.
DB_BAD=0

sweep_supabase() {
  [ -n "$SUPABASE_STACK" ] || return 0

  local names
  names=$(docker ps -a --filter "name=$SUPABASE_STACK" --format '{{.Names}}' 2>/dev/null)
  if [ -z "$names" ]; then
    log "warning: no containers match Supabase stack '$SUPABASE_STACK'; the sweep is doing nothing"
    return 0
  fi

  local name state health exitcode policy key fails last_at bad
  # One inspect for the whole stack: fourteen separate calls would cost ~350 ms
  # every minute for the same data.
  while IFS='|' read -r name state health exitcode policy; do
    name=${name#/}
    [ -n "$name" ] || continue

    bad=0
    case "$state" in
      running)
        [ "$health" = "unhealthy" ] && bad=1
        ;;
      exited)
        # `minio-createbucket-*` is a one-shot job: it exits 0 with restart
        # policy "no" by design. Only an unexpected exit, or a service that
        # should have been restarted by its own policy, is an outage.
        if [ "$exitcode" != "0" ] || [ "$policy" = "always" ] || [ "$policy" = "unless-stopped" ]; then
          bad=1
        fi
        ;;
      *) bad=1 ;;   # dead, created, paused
    esac

    if [ "$bad" -eq 0 ]; then
      rm -f "${STATE_DIR}/supabase-${name}.failures"
      continue
    fi

    key="${STATE_DIR}/supabase-${name}.failures"
    fails=$(( $(read_state "$key") + 1 ))
    printf '%s\n' "$fails" > "$key"

    case "$name" in
      supabase-db-*)
        DB_BAD=1
        log "CRITICAL: $name is $state/${health} ($fails/$FAIL_THRESHOLD consecutive); the database is never restarted automatically"
        [ "$fails" -eq "$FAIL_THRESHOLD" ] && \
          notify "ScholarBase: the production database $name is $state/${health}. Not restarting it automatically — check 'docker logs $name'."
        continue
        ;;
    esac

    log "$name is $state/${health} ($fails/$FAIL_THRESHOLD consecutive)"
    [ "$fails" -lt "$FAIL_THRESHOLD" ] && continue

    last_at=$(read_state "${STATE_DIR}/supabase-${name}.last-action")
    if [ "$last_at" -gt 0 ] && [ $((now - last_at)) -lt "$COOLDOWN_SECONDS" ]; then
      log "$name still $state, but it was restarted $((now - last_at))s ago (< ${COOLDOWN_SECONDS}s); waiting"
      continue
    fi

    if [ "$DRY_RUN" = "1" ]; then
      log "DRY RUN: would restart $name ($state/${health})"
      continue
    fi

    printf '%s\n' "$now" > "${STATE_DIR}/supabase-${name}.last-action"
    log "action: restarting $name ($state/${health})"
    notify "ScholarBase: Supabase $name is $state/${health}; restarting it"
    docker restart --time 15 "$name" >/dev/null && log "restart issued for $name"
  # Container names never contain whitespace, so word splitting is safe here.
  # shellcheck disable=SC2086
  done < <(docker inspect --format '{{.Name}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.State.ExitCode}}|{{.HostConfig.RestartPolicy.Name}}' $names 2>/dev/null)
}

mkdir -p "$STATE_DIR"
failures=$(read_state "$STATE_FILE")
now=$(date +%s)

sweep_supabase

# Restarting the app while its database is down only churns the container: the
# app cannot answer ?deep=1 without a database. Alert and stop here instead.
if [ "$DB_BAD" = "1" ]; then
  log "skipping the app probe: the database is unhealthy, so an app restart cannot help"
  exit 0
fi

# ---------------------------------------------------------------- probe
code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time "$PROBE_TIMEOUT" \
  --resolve "$PROBE_RESOLVE" "$PROBE_URL" 2>/dev/null) || code=000

if [ "$code" = "200" ]; then
  if [ "$failures" -ne 0 ]; then
    log "recovered (http 200) after $failures failed probe(s)"
  fi
  printf '0\n' > "$STATE_FILE"

  # Node answers. Does it still reach Postgres? Alert-only, never a restart.
  deep=$(curl -sS -o /dev/null -w '%{http_code}' --max-time "$PROBE_TIMEOUT" \
    --resolve "$PROBE_RESOLVE" "$DEEP_URL" 2>/dev/null) || deep=000
  if [ "$deep" = "200" ]; then
    [ "$(read_state "$DEEP_FILE")" -ne 0 ] && log "deep check recovered: the database is reachable again"
    printf '0\n' > "$DEEP_FILE"
    [ "${WATCHDOG_VERBOSE:-0}" = "1" ] && log "probe ok: http=200 deep=200"
  else
    deepfails=$(( $(read_state "$DEEP_FILE") + 1 ))
    printf '%s\n' "$deepfails" > "$DEEP_FILE"
    log "deep check failed: http=$deep ($deepfails/$FAIL_THRESHOLD) — the app serves, the database does not"
    if [ "$deepfails" -eq "$FAIL_THRESHOLD" ]; then
      notify "ScholarBase: the app answers but ?deep=1 returns $deep for $deepfails probes. The watchdog is not restarting the app for this; see what the Supabase sweep reports."
    fi
  fi
  exit 0
fi

failures=$((failures + 1))
printf '%s\n' "$failures" > "$STATE_FILE"
log "probe failed: http=$code ($failures/$FAIL_THRESHOLD consecutive)"

[ "$failures" -lt "$FAIL_THRESHOLD" ] && exit 0

# ---------------------------------------------------------------- guards
last_action=$(read_state "$LAST_ACTION_FILE")
if [ "$last_action" -gt 0 ] && [ $((now - last_action)) -lt "$COOLDOWN_SECONDS" ]; then
  log "still failing, but the last recovery was $((now - last_action))s ago (< ${COOLDOWN_SECONDS}s); waiting"
  exit 0
fi

container=$(docker ps -a --format '{{.Names}}|{{.Image}}' \
  | awk -F'|' -v img="$APP_IMAGE" '$2 ~ img {print $1; exit}')

if [ -n "$container" ]; then
  started_at=$(docker inspect "$container" --format '{{.State.StartedAt}}' 2>/dev/null || echo '')
  started_epoch=$(date -d "$started_at" +%s 2>/dev/null || echo 0)
  if [ "$started_epoch" -gt 0 ] && [ $((now - started_epoch)) -lt "$BOOT_GRACE_SECONDS" ]; then
    log "$container started $((now - started_epoch))s ago (< ${BOOT_GRACE_SECONDS}s boot grace); a deploy is probably in progress"
    exit 0
  fi
  state=$(docker inspect "$container" --format '{{.State.Status}}' 2>/dev/null || echo unknown)
else
  state=absent
fi

# -------------------------------------------------------------- diagnose
# A failing edge probe is not always a dead app: a missing router, an expired
# certificate or a proxy restart also return 503 while the process is fine.
# Ask the container directly before restarting it.
if [ "$state" = "running" ] && [ -n "$container" ]; then
  direct_ip=$(docker inspect "$container" \
    --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' 2>/dev/null | awk '{print $1}')
  direct=000
  if [ -n "$direct_ip" ]; then
    direct=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 \
      "http://${direct_ip}:3000${PROBE_PATH}" 2>/dev/null) || direct=000
  fi
  if [ "$direct" = "200" ]; then
    log "edge failed (http=$code) but ${container} answers ${direct_ip}:3000${PROBE_PATH} directly: this is a proxy/TLS/edge fault, not the app — not restarting"
    [ "$failures" -eq "$FAIL_THRESHOLD" ] && \
      notify "ScholarBase: the edge returns $code but the app answers directly on :3000. Proxy/TLS fault — the watchdog is not restarting the container."
    exit 0
  fi
  log "container also fails when asked directly (http=$direct)"
fi

# ---------------------------------------------------------------- recover
if [ "$DRY_RUN" = "1" ]; then
  log "DRY RUN: would recover (container=$container state=$state http=$code)"
  exit 0
fi

printf '%s\n' "$now" > "$LAST_ACTION_FILE"

case "$state" in
  running|unknown)
    log "action: restarting $container (http=$code for $failures probes)"
    notify "ScholarBase: $PROBE_URL returned $code for $failures probes; restarting $container"
    docker restart --time 15 "$container" >/dev/null && log "restart issued"
    ;;
  exited|created|paused|dead)
    log "action: starting stopped container $container (state=$state)"
    notify "ScholarBase: $PROBE_URL returned $code for $failures probes; starting $container"
    docker start "$container" >/dev/null && log "start issued"
    ;;
  *)
    if [ -z "$COOLIFY_TOKEN" ]; then
      log "CRITICAL: no $APP_IMAGE container exists and COOLIFY_API_TOKEN is unset, so a redeploy cannot be triggered"
      notify "ScholarBase: production container is gone ($PROBE_URL http=$code); manual redeploy required"
      exit 1
    fi
    log "action: no $APP_IMAGE container; triggering Coolify redeploy of $APP_UUID"
    notify "ScholarBase: production container is gone ($PROBE_URL http=$code); triggering Coolify redeploy"
    if curl -fsS -m 30 -X POST -H "Authorization: Bearer $COOLIFY_TOKEN" \
      "$COOLIFY_API/api/v1/deploy?uuid=$APP_UUID&force=false" >/dev/null; then
      log "Coolify deploy accepted"
    else
      log "CRITICAL: Coolify deploy call failed"
      exit 1
    fi
    ;;
esac

exit 0
