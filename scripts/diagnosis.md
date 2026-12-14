# ScholarBase production diagnosis

This guide explains how to diagnose intermittent `503`, `502`, `504`, and
Cloudflare `524` errors on the production host.

The diagnostic script is read-only. It does not restart containers, kill
processes, prune Docker data, modify PostgreSQL, or expose container secrets.

## Run the diagnostic

Run it immediately during or just after an incident, before restarting the
server if possible:

```bash
scp -i ~/.ssh/scholarbase_oracle \
  scripts/diagnose-origin-524.sh \
  ubuntu@100.114.43.64:/tmp/diagnose-origin-524.sh

ssh -i ~/.ssh/scholarbase_oracle ubuntu@100.114.43.64 \
  'bash /tmp/diagnose-origin-524.sh --since "15 minutes ago"'
```

For a precise UTC window:

```bash
ssh -i ~/.ssh/scholarbase_oracle ubuntu@100.114.43.64 \
  'bash /tmp/diagnose-origin-524.sh --since 2026-12-14T17:00:00Z'
```

Save a local report when investigating an incident:

```bash
ssh -i ~/.ssh/scholarbase_oracle ubuntu@100.114.43.64 \
  'bash /tmp/diagnose-origin-524.sh --since "30 minutes ago"' \
  | tee "diagnosis-$(date -u +%Y%m%dT%H%M%SZ).txt"
```

The script is [`diagnose-origin-524.sh`](./diagnose-origin-524.sh).

## 503 decision tree

Run these checks from inside the production app container when the error is
active:

```bash
curl -i --max-time 5 http://127.0.0.1:3000/api/health
curl -i --max-time 8 'http://127.0.0.1:3000/api/health?deep=1'
```

Interpret the results:

| Result | Likely cause |
| --- | --- |
| Shallow health fails | Node process stalled, crashed, or container is unavailable |
| Shallow health is `200`, public site is `503` | Traefik, Cloudflare, routing, or deployment transition |
| Shallow health is `200`, deep health is `503` | PostgreSQL, Supavisor, pool, or database connectivity |
| App container has a new start time | Recent redeploy or container replacement; old app logs are gone |
| Restart count increased | Container crash or OOM event |
| Load average is greater than the CPU count | CPU saturation and request starvation |
| `dmesg` shows OOM/killed process | Host or container memory exhaustion |

## What to inspect in the report

### Host

Check:

- CPU count and load average
- Free memory and swap usage
- OOM-kill messages
- Disk capacity

On the current Oracle host, load above `2` means the 2-CPU machine is
oversubscribed. Swap activity can make request latency much worse even when
the memory percentage looks acceptable.

### Docker

Check:

- Production and staging container uptime
- Container restart counts
- Container health status
- CPU and memory per container
- Production app resource limits

Production, staging, and two complete self-hosted Supabase stacks sharing a
2-CPU host can starve the single standalone Next.js process during background
jobs.

### Application

The script probes:

- `/`
- `/synth/papers`
- `/api/health`

The health endpoint is intentionally static and does not use authentication or
PostgreSQL. It answers whether the Node process is scheduling work. The
optional `?deep=1` check performs `SELECT 1` and is for diagnosis only.

### Proxy

Check Traefik logs for:

- `499`
- `502`
- `503`
- `504`
- `Gateway Timeout`
- `no available server`

If no proxy access/error lines exist, access logging may be disabled. Absence
of proxy logs does not prove that the proxy was healthy.

### PostgreSQL

Check:

- Active and idle connections
- Long-running queries
- `max_connections`
- `statement_timeout`
- `pg_stat_statements`
- Table sizes and sequential scans

The script is read-only and does not change PostgreSQL logging. If slow-query
evidence is required for a future incident, enable an appropriate
`log_min_duration_statement` value through the production database runbook,
then revert it after the investigation.

## Background-job precautions

ScholarSynth PDF enrichment and embedding jobs are CPU-heavy and run inside
the shared standalone `node server.js` process. Keep production enrichment at
a conservative limit on the current host:

```text
SYNTH_ENRICH_LIMIT=2
```

Do not increase it to `5` or `10` until staging or one Supabase stack is moved
off the host and CPU/load behavior has been measured.

The enrichment job now:

- Uses exactly the passed, clamped limit.
- Classifies permanent PDF failures such as `403`, `404`, `405`, `410`, HTML,
  invalid PDF, oversize, and no extracted text.
- Does not retry known-permanent URLs.
- Retries transient network, timeout, DNS, and server errors.
- Holds the process-wide heavy-job guard so it does not overlap embedding.

## Coolify health check

Configure the production application health check as:

| Setting | Value |
| --- | --- |
| Port | `3000` |
| Path | `/api/health` |
| Expected status | `200` |
| Expected body | `ok` |
| Interval | `15s` |
| Timeout | `5s` |
| Retries | `3` |
| Start period | `30s` |

Use the health-gated deployment behavior so traffic is not switched to a new
container before the replacement Node process is ready.

## Live container events

During an active incident, this read-only command helps capture crashes,
restarts, and OOM events:

```bash
sudo docker events \
  --filter type=container \
  --filter event=oom \
  --filter event=die \
  --filter event=restart \
  --format '{{.Time}} {{.Actor.Attributes.name}} {{.Action}}'
```

Do not restart the host until the diagnostic report and container events have
been captured. A restart can remove the app container and erase the logs that
identify the original cause.
