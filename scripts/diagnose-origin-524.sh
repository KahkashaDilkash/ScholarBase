#!/usr/bin/env bash
#
# READ-ONLY origin diagnostics for a Cloudflare 524 on scholarbase.app.
#
# Purpose: answer "was the Node process starved, was the box out of memory,
# was Postgres stuck, or was the path between Cloudflare and the container at
# fault?" — the fork that a 524 alone cannot tell you.
#
# Safety contract — do not break it when extending this file:
#   * Every command here READS. No restarts, no prune, no kill, no VACUUM, no
#     writes to Coolify or Postgres. There is deliberately no `docker inspect`
#     without --format, because the full JSON embeds the container environment
#     (Supabase keys, CRON_SECRET, DATABASE_URL). Only named fields are read.
#   * Nothing is written on the server. The report is echoed to stdout so it can
#     be `tee`'d locally.
#   * Secret-ish values are never printed: no env files, no connection strings,
#     no `docker inspect` env, no Coolify database queries.
#
# Usage (copy it over, then run it there — the key never leaves your machine):
#   scp -i ~/.ssh/scholarbase_oracle scripts/diagnose-origin-524.sh \
#     ubuntu@100.114.43.64:/tmp/diag-524.sh
#   ssh -i ~/.ssh/scholarbase_oracle ubuntu@100.114.43.64 \
#     'bash /tmp/diag-524.sh --since 2026-12-13T10:45:00Z' \
#     | tee ~/sb-524-$(date -u +%Y%m%dT%H%MZ).txt
#
# Piping it instead (ssh … 'bash -s' < this-file) also works, but do not add
# `ssh -t`: a remote pty echoes the script back and garbles the report, and any
# inner command that reads stdin can swallow the rest of the script.
#
# Options:
#   --since <docker-time>   Log window passed to `docker logs --since`
#                           (default: "12 hours ago"; ISO-8601 UTC is best)
#   --app <container>       App container name (default: auto-detect)
#   --db <container>        Postgres container name (default: auto-detect)
#   --db-user <role>        Postgres role for the read-only queries (default:
#                           postgres; use supabase_admin if auth is rejected)
#   --proxy <container>     Reverse-proxy container name (default: auto-detect)
#
set -uo pipefail

SINCE="12 hours ago"
APP_NAME=""
DB_NAME=""
DB_USER="postgres"
DB_ROLE=""
DB_C=""
PROXY_NAME=""

usage() {
  # Everything from the line after the shebang to `set -uo pipefail`.
  sed -n '2,/^set -uo pipefail$/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --since)   SINCE="${2:?--since needs a value}"; shift 2 ;;
    --app)     APP_NAME="${2:?--app needs a value}"; shift 2 ;;
    --db)      DB_NAME="${2:?--db needs a value}"; shift 2 ;;
    --db-user) DB_USER="${2:?--db-user needs a value}"; shift 2 ;;
    --proxy)   PROXY_NAME="${2:?--proxy needs a value}"; shift 2 ;;
    -h|--help) usage 0 ;;
    *) echo "Unknown argument: $1" >&2; usage 2 ;;
  esac
done

# Only an absolute ISO timestamp can be compared with a container's StartedAt.
case "$SINCE" in
  [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*) SINCE_ISO="$SINCE" ;;
  *) SINCE_ISO="" ;;
esac

# Docker needs root on a standard Coolify host.
DOCKER="docker"
if ! docker ps >/dev/null 2>&1; then
  if command -v sudo >/dev/null 2>&1; then
    DOCKER="sudo docker"
  fi
fi

h() { printf '\n\n===== %s =====\n' "$*"; }

# Runs a command with a timeout, indents its output, never aborts the report.
try() {
  local out
  out="$(timeout 25 "$@" 2>&1)"
  if [ -n "$out" ]; then printf '%s\n' "$out" | sed 's/^/  /'; else echo "  (no output)"; fi
}

try_shell() {
  local out
  out="$(timeout 25 bash -c "$1" 2>&1)"
  if [ -n "$out" ]; then printf '%s\n' "$out" | sed 's/^/  /'; else echo "  (no output)"; fi
}

# Coolify names containers `<random>-<timestamp>`, so a container NAME never
# contains "scholarbase"/"app"/"db". The image is the only reliable identifier;
# the first version of this script matched names and silently found nothing.
pick_by_image() {
  timeout 15 $DOCKER ps --format '{{.Names}}\t{{.Image}}' 2>/dev/null \
    | grep -E "$1" | awk '{print $1}' | head -1
}

pick_by_name() {
  timeout 15 $DOCKER ps --format '{{.Names}}' 2>/dev/null \
    | grep -E "$1" | head -1
}

psql_q() {
  # $1 = SQL. Read-only by contract; -X keeps .psqlrc out of the way.
  #
  # No `docker exec -i` on purpose: `-i` attaches this script's own stdin, and
  # when the script is piped in with `bash -s` the exec'd process can consume
  # the remaining lines before bash parses them. `psql -c` never reads stdin.
  timeout 30 $DOCKER exec "$DB_C" \
    psql -X -A -F'|' -U "$DB_ROLE" -d postgres -v ON_ERROR_STOP=0 -c "$1" 2>&1 \
    | sed 's/^/  /'
}

# Single unaligned value, for shell tests ("does this DB have pg_cron?").
psql_v() {
  timeout 30 $DOCKER exec "$DB_C" \
    psql -X -A -t -U "$DB_ROLE" -d postgres -c "$1" 2>/dev/null \
    | tr -d '[:space:]'
}

printf 'ScholarBase 524 origin diagnostic — READ-ONLY\n'
printf 'script revision: %s\n' "2026-12-13.3"
printf 'generated: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
printf 'log window: docker --since "%s"\n' "$SINCE"

# ---------------------------------------------------------------- host health
h "HOST: identity and capacity"
try uname -srm
try nproc
try cat /proc/loadavg
try uptime
try free -m
try sh -c 'swapon --show 2>/dev/null || echo "swap: none"'
try df -h /
try systemd-detect-virt

h "HOST: reboots and OOM kills (the two things that look identical from a browser)"
try sh -c "last -x reboot 2>/dev/null | head -5 || echo 'last: unavailable'"
try sh -c "uptime -s 2>/dev/null || true"
try sh -c "dmesg -T 2>/dev/null | grep -iE 'out of memory|oom-kill|killed process|oom_reaper' | tail -20 || echo 'dmesg needs root or is restricted'"
try sh -c "journalctl -k --no-pager 2>/dev/null | grep -iE 'out of memory|oom-kill|killed process' | tail -20 || true"

# ---------------------------------------------------------------- containers
h "DOCKER: running containers (status + uptime; a short uptime means it restarted)"
try_shell "$DOCKER ps --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}'"

h "DOCKER: live CPU / memory per container (docker stats snapshot)"
try_shell "$DOCKER stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}'"

h "DOCKER: restart counts, health status, start times"
try_shell "for c in \$($DOCKER ps --format '{{.Names}}'); do
  printf '%-45s restarts=%-3s health=%-12s started=%s\n' \"\$c\" \
    \"\$($DOCKER inspect --format '{{.RestartCount}}' \"\$c\" 2>/dev/null)\" \
    \"\$($DOCKER inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \"\$c\" 2>/dev/null)\" \
    \"\$($DOCKER inspect --format '{{.State.StartedAt}}' \"\$c\" 2>/dev/null)\"
done"

h "DOCKER: app container resource limits (0/0 = unlimited, the usual 2-OCPU starvation setup)"
[ -n "$APP_NAME" ] || APP_NAME="$(pick_by_image 'scholarbase:production')"
[ -n "$APP_NAME" ] || APP_NAME="$(pick_by_image 'scholarbase')"
if [ -n "$APP_NAME" ]; then
  echo "  app container: $APP_NAME"
  try_shell "$DOCKER inspect --format 'cpus={{.HostConfig.NanoCpus}} mem_limit={{.HostConfig.Memory}} cpu_shares={{.HostConfig.CpuShares}}' '$APP_NAME'"
  # A redeploy replaces the container, and `docker logs` only ever holds the
  # current container's lifetime — the most common way this report comes back
  # with empty log sections for the window you actually care about.
  if [ -n "$SINCE_ISO" ]; then
    started="$(timeout 15 $DOCKER inspect --format '{{.State.StartedAt}}' "$APP_NAME" 2>/dev/null)"
    if [ -n "$started" ] && [[ "$started" > "$SINCE_ISO" ]]; then
      echo "  !! this container started at $started — after --since $SINCE_ISO"
      echo "  !! its logs cannot cover the earlier incident (it replaced the old"
      echo "  !! container). Use the PROXY section for that window: the proxy"
      echo "  !! container outlives app redeploys."
    fi
  fi
else
  echo "  (could not auto-detect the app container; re-run with --app <name>)"
fi

# ---------------------------------------------------------------- app liveness
h "APP: is the Node process answering right now? (5 probes, 5s cap each)"
if [ -n "$APP_NAME" ]; then
  echo "  A stalled event loop shows up here as non-200 or >2s total, not as an error log."
  echo "  /synth/papers is probed too: it is the page that was timing out."
  for path in / /synth/papers; do
    for i in 1 2; do
      timeout 20 $DOCKER exec "$APP_NAME" \
        curl -sS -o /dev/null \
        -w "  $path #$i: http=%{http_code} total=%{time_total}s connect=%{time_connect}s\n" \
        --max-time 5 "http://127.0.0.1:3000$path" 2>&1 \
        || echo "  $path #$i: no timing (container blocked past 5s, or the request was cut)"
    done
  done
  echo "  --- /api/health (only responds once that route exists) ---"
  timeout 20 $DOCKER exec "$APP_NAME" \
    curl -sS -o /dev/null -w "  /api/health: http=%{http_code} total=%{time_total}s\n" \
    --max-time 5 http://127.0.0.1:3000/api/health 2>&1 || true
else
  echo "  (skipped: no app container)"
fi

h "APP: log line volume per minute in the window (a silent gap = frozen event loop)"
if [ -n "$APP_NAME" ]; then
  timeout 40 $DOCKER logs --timestamps --since "$SINCE" "$APP_NAME" 2>&1 \
    | awk '{print substr($1,1,16)}' | sort | uniq -c | tail -40 | sed 's/^/  /'
fi

h "APP: recent errors / stalls / cron runs (tail 150)"
if [ -n "$APP_NAME" ]; then
  timeout 40 $DOCKER logs --since "$SINCE" "$APP_NAME" 2>&1 \
    | grep -iE 'error|warn|fatal|timeout|econn|etimedout|heap|pool|prisma|journal-about|enrich|embed|out of memory|csp-violation' \
    | tail -150 | sed 's/^/  /'
fi

# ---------------------------------------------------------------- proxy
h "PROXY: container (Traefik — imgproxy is an image service, not the reverse proxy)"
if [ -z "$PROXY_NAME" ]; then
  PROXY_NAME="$(pick_by_name '^coolify-proxy$')"
  [ -n "$PROXY_NAME" ] || PROXY_NAME="$(pick_by_image 'traefik')"
fi
if [ -n "$PROXY_NAME" ]; then
  echo "  proxy container: $PROXY_NAME"
  h "PROXY: 499/502/503/504 and gateway errors in the window"
  proxy_hits="$(timeout 40 $DOCKER logs --since "$SINCE" "$PROXY_NAME" 2>&1 \
    | grep -aE ' 499 | 502 | 503 | 504 |Gateway Timeout|context deadline|no available server' \
    | tail -60)"
  if [ -n "$proxy_hits" ]; then
    printf '%s\n' "$proxy_hits" | sed 's/^/  /'
  else
    echo "  (no 499/5xx lines). Two possibilities, and they matter:"
    echo "    - nothing was rejected at the proxy, or"
    echo "    - Traefik access logging is off, so there is nothing to see."
    echo "  Check whether request lines appear at all:"
    echo "    $DOCKER logs --tail 20 '$PROXY_NAME'"
  fi
else
  echo "  (no proxy container detected; re-run with --proxy <name>)"
fi

# ---------------------------------------------------------------- postgres
h "POSTGRES: containers"
# Coolify's own metadata DB is called `coolify-db` and uses the `coolify` role.
# Matching /db/ first picked that one, so every query failed with
# `role "postgres" does not exist` — a whole section of the first report was
# wasted. The application DB is a `supabase-db-*` container, and there can be
# more than one (production + staging stacks on the same host).
if [ -n "$DB_NAME" ]; then
  DB_LIST="$DB_NAME"
else
  DB_LIST="$(timeout 15 $DOCKER ps --format '{{.Names}}' 2>/dev/null | grep -E 'supabase-db' | tr '\n' ' ')"
fi

app_nets=""
app_ips=""
if [ -n "$APP_NAME" ]; then
  app_nets="$(timeout 15 $DOCKER inspect --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$APP_NAME" 2>/dev/null)"
  app_ips="$(timeout 15 $DOCKER inspect --format '{{range $v := .NetworkSettings.Networks}}{{$v.IPAddress}} {{end}}' "$APP_NAME" 2>/dev/null)"
fi
app_ip_sql=""
for ip in $app_ips; do app_ip_sql="${app_ip_sql:+$app_ip_sql,}'$ip'"; done

db_role() {
  local role
  for role in "$DB_USER" supabase_admin; do
    if timeout 20 $DOCKER exec "$1" psql -X -A -t -U "$role" -d postgres -c 'select 1' >/dev/null 2>&1; then
      printf '%s' "$role"
      return 0
    fi
  done
  return 1
}

report_db() {
  local name="$1" role
  echo
  echo "  ---- db container: $name"
  if ! role="$(db_role "$name")"; then
    echo "  !! no read-only role accepted (tried $DB_USER, supabase_admin)."
    echo "  !! re-run with: --db $name --db-user <role>"
    return 0
  fi
  echo "  role: $role"
  DB_C="$name"
  DB_ROLE="$role"

  # Coolify attaches every container to the same network, so "shares a Docker
  # network" is true for both stacks and identifies nothing. A live connection
  # FROM the app container's IP is unambiguous — that is the DB the site uses.
  if [ -n "$app_ip_sql" ]; then
    echo "-- is this the DB the app uses? (app IP(s): $app_ips)"
    psql_q "select count(*) as connections_from_app from pg_stat_activity where client_addr in ($app_ip_sql);"
  fi

  echo "-- version and hard limits"
  psql_q "select version();"
  psql_q "show statement_timeout; show idle_in_transaction_session_timeout; show max_connections; show shared_buffers; show work_mem; show log_min_duration_statement;"

  echo
  echo "-- connections by state (a pile of 'idle in transaction' blocks the pool)"
  psql_q "select state, count(*) from pg_stat_activity where backend_type='client backend' group by state order by 2 desc;"

  echo
  echo "-- longest-running client backends right now"
  psql_q "select pid, usename, state, wait_event_type, wait_event, round(extract(epoch from (now()-query_start))) as secs, left(regexp_replace(query, '\s+', ' ', 'g'), 140) as query from pg_stat_activity where backend_type='client backend' and pid <> pg_backend_pid() order by secs desc nulls last limit 15;"

  echo
  echo "-- table sizes and estimated live rows (is LiteratureWork a five-million-row table?)"
  # n_live_tup lives on pg_stat_user_tables, not pg_class; selecting it off
  # pg_class fails the whole statement (that error was in the first report).
  psql_q "select c.relname, c.reltuples::bigint as est_rows, pg_size_pretty(pg_total_relation_size(c.oid)) as total from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in ('LiteratureWork','Journal','Post','User','EmbeddingJob','Notification','Message') order by pg_total_relation_size(c.oid) desc;"

  echo
  echo "-- indexes on LiteratureWork (the /synth/papers query needs isIndexable + enrichedAt + slug)"
  psql_q "select indexname, indexdef from pg_indexes where schemaname='public' and tablename='LiteratureWork';"

  echo
  echo "-- seq scans vs index scans (a high seq_scan on a big table is a missing index)"
  psql_q "select relname, seq_scan, idx_scan, n_live_tup from pg_stat_user_tables where schemaname='public' order by seq_scan desc limit 12;"

  echo
  echo "-- pg_stat_statements present?"
  psql_q "select extname from pg_extension where extname='pg_stat_statements';"
  echo "-- top 12 statements by total time (only if the extension above exists)"
  timeout 30 $DOCKER exec "$DB_C" psql -X -A -F'|' -U "$DB_ROLE" -d postgres -c \
    "select calls, round(total_exec_time::numeric,1) as total_ms, round(mean_exec_time::numeric,2) as mean_ms, rows, left(regexp_replace(query, '\s+', ' ', 'g'), 110) as query from pg_stat_statements order by total_exec_time desc limit 12;" 2>&1 \
    | grep -v 'pg_stat_statements' | sed 's/^/  /' || true

  # pg_stat_statements has no timestamps. If the incident was caused by a
  # scheduled job, cron.job_run_details is the ONLY table that says "this ran at
  # 10:45 and took 70 s" — it is the difference between a theory and an answer.
  if [ -n "$SINCE_ISO" ] && [ "$(psql_v "select to_regclass('cron.job') is not null;")" = "t" ]; then
    echo
    echo "-- pg_cron jobs that ran since $SINCE_ISO (start/end/duration per run)"
    psql_q "select j.jobname, j.schedule, d.status, d.start_time, d.end_time, d.end_time - d.start_time as duration from cron.job j join cron.job_run_details d on d.jobid = j.jobid where d.start_time >= '$SINCE_ISO' order by d.start_time desc limit 40;"
  fi

  # Slow-statement logging is off by default (-1), and that is exactly why a
  # 100 s stall leaves no trace. Only useful once log_min_duration_statement is
  # set, which the limits above report.
  echo
  echo "-- postgres log in the window (slow statements, errors) — empty means not logged"
  log_hits="$(timeout 40 $DOCKER logs --since "$SINCE" "$DB_C" 2>&1 \
    | grep -aE 'duration: [0-9]{4,}|ERROR|FATAL|deadlock' | tail -30)"
  if [ -n "$log_hits" ]; then
    printf '%s\n' "$log_hits" | sed 's/^/  /'
  else
    echo "  (nothing. Check log_min_duration_statement above: -1 means slow"
    echo "   statements are never logged, so absence here proves nothing.)"
  fi
}

if [ -n "$DB_LIST" ]; then
  for db in $DB_LIST; do report_db "$db"; done
else
  echo "  (no supabase-db container detected; re-run with --db <name>)"
fi

# ---------------------------------------------------------------- next steps
cat <<'EOF'


===== HOW TO READ THIS REPORT =====

0. DOCKER: how many containers, and of what
   - Count the Supabase stacks. Two complete stacks (storage/auth/db/kong/
     realtime/analytics/... per stack) plus two app containers on one box is
     the single biggest explanation for a 2-vCPU host that 524s: postgres,
     gotrue, kong and logflare compete with the web process for the same cores.
   - Two supabase-db containers: the one whose "shares a docker network with
     the app" line says yes is the one the site actually queries.

1. APP probes (section "is the Node process answering right now?")
   - non-200 or total > 2s        -> the Node process is starved. The 524 is
                                     in-process CPU/GC, not the network.
   - all 200 in < 300 ms          -> the process is healthy now. Compare with
                                     the log-volume-per-minute table: a gap of
                                     whole minutes during the 524 window means
                                     the same thing, historically.
   - "this container started after --since" -> the app was redeployed and the
     old container (with the incident's logs) is gone. The PROXY section still
     covers the window, because the proxy container outlives redeploys.

2. HOST: free -m / loadavg / dmesg OOM lines
   - loadavg above nproc          -> CPU saturation (crons + Postgres on one box)
   - "killed process ... node"    -> the container was OOM-killed; Coolify then
                                     restarted it, which the browser shows as a
                                     524/502, and RestartCount > 0 confirms it.
   - swap in use on an ARM box    -> the whole VM is thrashing, everything stalls.

3. DOCKER stats / restart counts
   - a short uptime or RestartCount > 0 on the app -> it restarted during the
     incident. That is a memory or crash problem, not a slow query.
   - "Up N minutes" with restarts=0 is a redeploy, not a crash. The difference
     matters: a crash is a bug, a redeploy just erased the evidence.

4. POSTGRES: longest-running backends + seq scans
   - a query with large `secs` during the window -> the DB was the stall.
   - high seq_scan on LiteratureWork with a big n_live_tup -> `/synth/papers`
     is doing a table scan; the fix is an index, not a timeout bump.

5. PROXY: 504 lines
   - 504 with no app error -> the proxy could not get a connection; look at
     connection limits and at whether the app was blocked at that second.
   - no lines at all -> check that Traefik access logging is on before
     concluding "the proxy saw nothing".

To catch the next one live, leave this running during the incident (it only
attaches listeners, it does not modify anything):

   sudo docker events --filter type=container \
     --filter event=oom --filter event=die --filter event=restart \
     --format '{{.Time}} {{.Actor.Attributes.name}} {{.Action}}'

EOF
