# Production watchdog (systemd timer)

`scripts/production-watchdog.sh` runs once a minute and does three things:

1. **App liveness** — probes `https://scholarbase.app/api/health` through Traefik
   on `127.0.0.1`. After three consecutive failures it restarts the production
   container, or, if the container no longer exists, triggers a Coolify
   redeploy.
2. **Database reachability** — probes `/api/health?deep=1` (a real `SELECT 1`
   through Supavisor). This one **alerts only**: restarting the app cannot fix a
   database, and bouncing it during a slow-database incident makes that incident
   worse.
3. **Supabase** — reads Docker's own healthchecks for the 14 containers of the
   production stack. After three consecutive bad observations it restarts the
   unhealthy service, except `supabase-db-*`, which is alert-only.

It exists because production served its 503 error page for 21, 70 and 142 minutes
on 2026-12-14/15 while `restart=unless-stopped` did nothing: the container had been
explicitly stopped or removed, and every recovery in that incident was a manual
redeploy.

It probes the local proxy, not the public URL, because Cloudflare answers a plain
`curl` to the public host with `403`.

## What is covered

| failure | reaction |
| --- | --- |
| Production container hung / returning 5xx | `docker restart` after 3 min |
| Production container stopped | `docker start` after 3 min |
| Production container deleted | Coolify redeploy after 3 min (**needs `COOLIFY_API_TOKEN`**) |
| Edge (Traefik/TLS/router) broken, app healthy | **no restart** — the app is also asked directly on `:3000`; an edge-only fault is alerted instead of "fixed" by a pointless restart |
| A Supabase service unhealthy (auth, storage, kong, supavisor, realtime, …) | `docker restart` of that one container after 3 min |
| The database (`supabase-db-*`) unhealthy or stopped | **alert only**, never restarted |
| The Oracle VM, Cloudflare or DNS down | nothing — the watchdog runs on that VM |

The database is deliberately excluded from automatic restarts: a restart drops
every pooled connection and can interrupt a checkpoint, so a degraded stack is
preferable to a botched recovery. When the database is unhealthy the sweep also
skips the app probe, because restarting the app cannot fix a dead database.

Staging is **not** covered by default. Its containers are often stopped on
purpose to keep RAM free on a 2-OCPU host.

## Install on the host

```bash
sudo install -m 0755 scripts/production-watchdog.sh /usr/local/bin/production-watchdog.sh
sudo install -m 0644 scripts/systemd/scholarbase-watchdog.service /etc/systemd/system/
sudo install -m 0644 scripts/systemd/scholarbase-watchdog.timer   /etc/systemd/system/
sudo systemctl daemon-reload
```

Create the optional environment file:

```bash
sudo tee /etc/scholarbase-watchdog.env >/dev/null <<'EOF'
# Coolify > Keys & Tokens > API tokens, with write access. Without it the
# watchdog can restart a stopped container but cannot recreate a deleted one.
COOLIFY_API_TOKEN=
# Optional: any endpoint that accepts a POST body (ntfy, Slack webhook, ...).
WATCHDOG_ALERT_URL=
EOF
sudo chmod 600 /etc/scholarbase-watchdog.env
```

Enable it:

```bash
sudo systemctl enable --now scholarbase-watchdog.timer
systemctl list-timers scholarbase-watchdog.timer
sudo journalctl -u scholarbase-watchdog -f
```

## Test it without touching production

```bash
# healthy: prints nothing and exits 0
sudo WATCHDOG_DRY_RUN=1 /usr/local/bin/production-watchdog.sh

# healthy, but say so: one line for the probe, plus any Supabase container
# Docker reports as bad (dry-run never restarts anything)
sudo WATCHDOG_DRY_RUN=1 WATCHDOG_VERBOSE=1 /usr/local/bin/production-watchdog.sh

# one simulated app failure: must log "probe failed" and, with threshold 1, a dry-run recovery
sudo WATCHDOG_DRY_RUN=1 WATCHDOG_PROBE_PATH=/__nope__ WATCHDOG_FAIL_THRESHOLD=1 \
  /usr/local/bin/production-watchdog.sh
sudo rm -f /var/lib/scholarbase-watchdog/consecutive-failures
```

A clean production run prints exactly `probe ok: http=200 deep=200` and nothing
about Supabase. `minio-createbucket-*` is a one-shot job that exits 0, so the
sweep ignores it by design.

## Alerts

Set `WATCHDOG_ALERT_URL` to any endpoint that accepts a `POST`. It fires when
the watchdog restarts/starts a container, when it triggers a redeploy, when it
could not recover, and once per outage when the edge is broken but the app
itself is healthy.

Two body formats:

| target | settings |
| --- | --- |
| [ntfy.sh](https://ntfy.sh) (no account, phone push) | `WATCHDOG_ALERT_URL=https://ntfy.sh/scholarbase-<random>` — then subscribe to that topic in the ntfy app |
| Slack / Discord incoming webhook | add `WATCHDOG_ALERT_JSON=1` (sends `{"text":…,"content":…}`; Slack reads `text`, Discord reads `content`) |
| your own endpoint | leave the default plain-text body |

Test the URL without waiting for an outage:

```bash
URL=$(sudo sed -n 's/^WATCHDOG_ALERT_URL=//p' /etc/scholarbase-watchdog.env)
curl -fsS -X POST -d 'watchdog alert test' "$URL" && echo " -> delivered"
```

Alerts are push-on-failure, which is correct for an app outage on a healthy box.
They cannot tell you the **box** died, because the watchdog dies with it — pair
this with an external uptime check on `https://scholarbase.app/api/health`.

## Tuning

| variable | default | meaning |
| --- | --- | --- |
| `WATCHDOG_FAIL_THRESHOLD` | `3` | consecutive failed probes before acting (3 min) |
| `WATCHDOG_COOLDOWN_SECONDS` | `300` | wait after a recovery before acting again |
| `WATCHDOG_BOOT_GRACE_SECONDS` | `240` | ignore failures while a container is this young (deploy in progress) |
| `WATCHDOG_APP_IMAGE` | `scholarbase:production` | image suffix used to find the container |
| `WATCHDOG_APP_UUID` | `k19yabpevnu7wnyiupridxmw` | Coolify app uuid for the redeploy fallback |
| `WATCHDOG_ALERT_URL` | empty | POST target for failure alerts |
| `WATCHDOG_ALERT_JSON` | `0` | set `1` for Slack/Discord webhooks |
| `WATCHDOG_SUPABASE_STACK` | `wymwfhtdtx1numd0ulns7fx8` | container-name filter for the Supabase sweep; empty disables it |
| `WATCHDOG_PROBE_PATH` | `/api/health` | liveness path; three failures restart the app |
| `WATCHDOG_DEEP_PATH` | `/api/health?deep=1` | database path; failures alert only, never restart |

## Watching a second stack (staging)

The same script covers staging with a second timer, pointed at different names:

```bash
sudo tee /etc/systemd/system/scholarbase-watchdog-staging.service >/dev/null <<'EOF'
[Unit]
Description=ScholarBase staging watchdog
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/production-watchdog.sh
EnvironmentFile=-/etc/scholarbase-watchdog-staging.env
TimeoutStartSec=120
Nice=5
EOF

sudo tee /etc/systemd/system/scholarbase-watchdog-staging.timer >/dev/null <<'EOF'
[Unit]
Description=Run the ScholarBase staging watchdog every minute

[Timer]
OnBootSec=90s
OnUnitActiveSec=60s
Unit=scholarbase-watchdog-staging.service

[Install]
WantedBy=timers.target
EOF

sudo tee /etc/scholarbase-watchdog-staging.env >/dev/null <<'EOF'
WATCHDOG_PROBE_HOST=staging.scholarbase.app
WATCHDOG_APP_IMAGE=scholarbase:staging
WATCHDOG_APP_UUID=92fpvjhtgkba3yqdjhupe1zz
WATCHDOG_SUPABASE_STACK=1gzzigqz5jnyp8nsmjxzcauc
# Separate state, or the two timers fight over the same counters.
WATCHDOG_STATE_DIR=/var/lib/scholarbase-watchdog-staging
COOLIFY_API_TOKEN=
WATCHDOG_ALERT_URL=
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now scholarbase-watchdog-staging.timer
```

Only enable this while staging is actually meant to be up: if it is stopped to
save RAM, the watchdog will keep starting it again.

