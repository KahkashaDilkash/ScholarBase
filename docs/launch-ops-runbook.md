# Launch Ops Runbook (Phase 1/2 hardening)

Operational items that code changes alone cannot close. Each is either a
manual dashboard action or an environment variable that must exist **before**
the corresponding code reaches production.

## 1. Required environment variables

| Variable | Where | Required? | What happens if missing |
|---|---|---|---|
| `EMAIL_UNSUBSCRIBE_SECRET` | Coolify staging + production environment | **YES — deploy-breaking by design** | Outreach email signing/verification throws at first use instead of silently borrowing `CRON_SECRET`. Set it to any long random value (`openssl rand -hex 32`). Existing links signed under the old fallback stop verifying; they are outreach one-click-unsubscribe links only, so the blast radius is old marketing emails. |
| `SUPABASE_CA_CERT_BASE64` | Coolify application environment | **YES — startup failing by design** | `src/lib/db.ts` throws at import in production when the CA is absent. `next build` is exempt via `NEXT_PHASE`; the running Coolify container must have the certificate. |
| `NEXT_PUBLIC_SENTRY_DSN` | Coolify build environment + Sentry project | Recommended | Sentry initialises disabled; the app runs but you are back to finding out from user complaints. |
| `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` / `SENTRY_PROJECT` | Coolify/CI build environment only | Recommended | Enables source-map upload during the image build. Never expose `SENTRY_AUTH_TOKEN` to the browser or runtime container. |
| `TURNSTILE_SECRET_KEY` / `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Coolify application environment; production build also needs the matching `NEXT_PROD_PUBLIC_TURNSTILE_SITE_KEY` GitHub secret | Already required | Contact form fails closed without them. Use a matching site/secret pair and allow the exact staging or production hostname in Cloudflare Turnstile. |

`GEMINI_API_KEY_1.._10` and `GROQ_API_KEY_1.._10` are the background pool.
`src/lib/ai-keys.ts` gives scheduled jobs (`enrich-synth-papers`,
`journal-about-importer`, `openalex-journal-import`, `send-outreach`) the
numbered keys only, so a crawl that runs every minute cannot hold the shared
key's per-minute quota when someone opens a page. User-facing requests use every
key, primary first, and rotate onto the numbered ones when the primary answers
`429`/quota. Blank entries are ignored, duplicates are dropped, and a user's
BYOK key never falls back to server keys. Rotation is not parallel fan-out on
purpose: firing every key at once would multiply quota consumption, which is the
problem it is meant to solve.

Consequence worth knowing: with every numbered key blank, scheduled AI work
does nothing (`skippedReason: "missing_ai_keys"` in the synth enrichment run,
`GEMINI_API_KEY or GROQ_API_KEY must be configured` for journal about).

## 2. Lock origin traffic to Cloudflare (rate-limit bypass)

`getClientIp()` trusts `cf-connecting-ip` unconditionally. If the Coolify
deployment URL is directly reachable, anyone can spoof that header and walk
around IP-keyed rate limits (login attempts, contact form, search). The code
cannot fix this — it is an edge configuration:

1. **Origin firewall rule (recommended):** at the reverse proxy/firewall, allow
   only traffic from Cloudflare’s published IP ranges and trusted operations
   networks.
   (Cloudflare publishes these at
   <https://www.cloudflare.com/ips/>; refresh them periodically or use an
   Upstash/CDN-maintained list.)
2. **Alternative — Authenticated Origin Pulls:** enable this in Cloudflare (SSL/TLS
   → Origin Server) and require the Cloudflare client certificate at Coolify’s
   side at the Coolify origin if the plan supports it.
3. **Verify:** `curl -H "cf-connecting-ip: 1.2.3.4" https://<origin-host>/`
   from a non-Cloudflare network must fail (403) once rule 1 is active; the
   same request via `https://scholarbase.app` (through Cloudflare) works.

Once the origin is locked to Cloudflare, set `TRUST_CLOUDFLARE=true` in the
Coolify staging and production environments. Unset, `getClientIp()` uses the
rightmost `x-forwarded-for` hop — behind Cloudflare and Coolify that is the
edge proxy, so unrelated visitors collapse onto one Upstash rate-limit bucket.

Do NOT try to “fix” this in `rate-limit.ts` — any header check without an
origin trust decision is spoofable by definition.

## 2a. Cloudflare edge rate-limit rule (public read paths)

The zone has one rate limiting rule, **“Protect Public Read Routes”**
(Cloudflare dashboard → Security → Security rules → Rate limiting rules).
Keep it a **denylist** of system/private prefixes plus static-asset
extensions, never an allowlist of public sections. A new public module
(`/academic-positions`, `/call-for-papers`, `/journal-finder`, `/synth`, …)
then needs no rule change, and renamed sections cannot leave stale paths
behind. The old allowlist still listed `/journals`, `/vacancies`, `/results`
(now 301 redirects in `next.config.ts`), plus `/blog` and `/events`, which no
longer exist.

Expression:

```txt
not starts_with(http.request.uri.path, "/api/")
and not starts_with(http.request.uri.path, "/_next/")
and not starts_with(http.request.uri.path, "/cdn-cgi/")
and not starts_with(http.request.uri.path, "/auth/")
and not starts_with(http.request.uri.path, "/admin")
and not starts_with(http.request.uri.path, "/workspace")
and not starts_with(http.request.uri.path, "/messages")
and not starts_with(http.request.uri.path, "/notifications")
and not cf.bot_management.verified_bot
and not ends_with(http.request.uri.path, ".js")
and not ends_with(http.request.uri.path, ".mjs")
and not ends_with(http.request.uri.path, ".css")
and not ends_with(http.request.uri.path, ".map")
and not ends_with(http.request.uri.path, ".svg")
and not ends_with(http.request.uri.path, ".png")
and not ends_with(http.request.uri.path, ".jpg")
and not ends_with(http.request.uri.path, ".jpeg")
and not ends_with(http.request.uri.path, ".gif")
and not ends_with(http.request.uri.path, ".webp")
and not ends_with(http.request.uri.path, ".avif")
and not ends_with(http.request.uri.path, ".ico")
and not ends_with(http.request.uri.path, ".woff")
and not ends_with(http.request.uri.path, ".woff2")
and not ends_with(http.request.uri.path, ".ttf")
and not ends_with(http.request.uri.path, ".otf")
and not ends_with(http.request.uri.path, ".eot")
and not ends_with(http.request.uri.path, ".json")
and not ends_with(http.request.uri.path, ".webmanifest")
and not ends_with(http.request.uri.path, ".txt")
and not ends_with(http.request.uri.path, ".html")
and not ends_with(http.request.uri.path, ".docx")
and not ends_with(http.request.uri.path, ".pdf")
```

Why each line:

- `/api/` — API routes already carry their own Upstash limits
  (`src/lib/rate-limit.ts`), including crons and QStash jobs.
- `/_next/` and the asset extensions — static chunks, fonts, images and files
  served from `public/` must never spend the budget; one page view would
  otherwise count dozens of requests.
- `/cdn-cgi/` — Cloudflare-injected endpoints (challenge platform, email
  decoding).
- `/auth/` — callback and verify-institution must survive a login burst.
- `/admin`, `/workspace`, `/messages`, `/notifications` — private sections are
  already gated by `src/proxy.ts` / layout auth plus per-action limits.
- `cf.bot_management.verified_bot` — keeps Googlebot and other verified
  crawlers out of the limit; Cloudflare warns that limiting verified bots can
  damage SEO. Drop this line if AI-crawler origin load becomes the bigger
  problem.
- `.txt`, `.json`, `.webmanifest`, `.html`, `.docx`, `.pdf` — files served from
  `public/` (`manifest.json`, email templates, publishing templates) and the
  generated `/robots.txt` metadata route.
- `.xml` is deliberately **not** excluded: sitemap and RSS routes are dynamic
  database work and an attacker could hammer them. If feed readers ever show
  up blocked in Security Events, exclude feed paths
  (`ends_with(http.request.uri.path, "/feed.xml")`), not every XML route.

Free-plan limits that shape this expression:

- Available rule-expression fields are **path** and **verified bot** only.
  `http.request.method` needs Business; the `matches` regex operator needs
  Business or Enterprise. `starts_with()` / `ends_with()` are functions and
  work on Free. This expression is 1,619 characters (the limit is 4,096).
- The counting characteristic is **IP only** (counters are per IP and per
  data center), so a shared campus/office IP can look like one client.
- One rule; the counting period is fixed at 10 s. A **Block** action lasts
  the 10 s mitigation period. A **Managed Challenge** uses request throttling
  on Free/Pro/Business (`mitigation_timeout: 0` via API): the challenge resets
  the counter instead of applying a fixed block, so passing the challenge lets
  the visitor straight through.
- Action: Managed Challenge (least disruptive) or Block. Never a long block
  on read paths.

Tuning: normal navigation is one request per page — every route `<Link>` is
`prefetch={false}`, enforced by `test/security/link-prefetch.test.ts` — so
25 requests / 10 s is generous for a real user. Watch Security Events after
launch; if shared NAT IPs get challenged, raise **Requests** rather than
narrowing the expression. On a paid plan, switch the characteristic to
“IP with NAT support” (Business+) before raising the limit.

Maintenance: change this expression only when a new *private/system* prefix
appears (`src/app/**/page.tsx` and `src/app/api/**/route.ts` are the
inventory) or a new asset type is served from `public/`. A new public section
needs no change.

## 3. Supabase dashboard (go/no-go, from the launch audit)

1. Run `supabase/realtime/broadcast-messages.sql` against the **production**
   self-hosted production Supabase instance (the repo runbook only verified it on staging). Manual test:
   Account B tries to subscribe to Account A’s conversation → must receive
   nothing.
2. Auth → enable **“Secure email change”** (dual-confirmation) so a stolen
   session cannot silently redirect an account’s email.

## 4. Sentry on the free Developer tier ($0, no card)

Wired in three files: `src/instrumentation-client.ts` (browser bootstrap),
`src/instrumentation.ts` (`register()` + `onRequestError`, which captures
failed Server Actions / routes / renders), and `src/sentry.server.config.ts`
(Node runtime). All three are no-ops until a DSN exists.
**Do NOT run the Sentry CLI wizard** (`npx @sentry/wizard`): it generates
`sentry.client.config.ts` / `sentry.edge.config.ts` + wraps `next.config.ts`,
duplicating and conflicting with the tested wiring above.

Sentry quota safety and deployment notes:

- The Developer plan has **no payment method by construction**, and Sentry's
  own docs state quota-exhausted data **is dropped, not charged**. Charging
  requires you to opt into a paid plan or a PAYG budget with a card — which
  this project never does. There is also **spike protection** for
  errors/spans/replays in Settings > Subscription — turn it on.
- This project launches **ERRORS-ONLY**, so the error quota is the only one
  that can ever move: `tracesSampleRate: 0` in both init files means spans
  are never created, replay is never configured, and the client keeps an
  `ignoreErrors` list for ResizeObserver/ad-blocker noise. A healthy launch
  produces tens of crashes a month, not thousands — asserted in
  `test/security/sentry-wiring.test.ts`.
- If you ever want profiling, raise `tracesSampleRate` to 0.1 deliberately —
  never by accident — and watch the spans graph for a week first. Same for
  error-only replay (`replaysOnErrorSampleRate: 1.0`), which needs an explicit
  recording integration we do not install today.
- Confirm your exact quotas on Settings > Subscription (Developer numbers
  move over time); the in-repo posture above makes you robust to whatever
  they are.

Deliberate scope cuts, revisit post-launch:
- Edge runtime (`src/proxy.ts`) not instrumented (thin CSP/header layer).
- `next.config.ts` enables `withSentryConfig` only when all three build
  credentials exist. It uploads source maps and deletes them from the build
  output afterwards; runtime capture still works without those credentials.
- `src/app/error.tsx` and `src/app/global-error.tsx` explicitly report errors
  caught by the App Router boundaries, including errors that do not reach the
  browser's global handlers.

Setup steps: create the project at sentry.io, set `NEXT_PUBLIC_SENTRY_DSN` in
the Coolify build environment, then rebuild the image (NEXT_PUBLIC_ vars bake
at build time). CSP already allows `https://*.ingest.sentry.io`,
`https://*.ingest.us.sentry.io`, and `https://*.ingest.de.sentry.io` under
`connect-src` — the last one matters because this org lives in the EU region;
asserted region-aware by `test/security/sentry-wiring.test.ts`.
Then verify with `POST /api/monitoring/sentry-test` (see §5 below).

## 5. Verify Sentry end-to-end after deploy

Log in as admin on the live site and run this in the browser console:

```js
await (await fetch("/api/monitoring/sentry-test", { method: "POST" })).json()
```

- `{ success: true, initialized: true, flushed: true, eventId }` → a test exception was flushed to Sentry; it should
  appear under Issues within seconds, and DevTools Network should show an
  envelope POST to `o*.ingest*.sentry.io` (proves the CSP allowlist works).
- `{ success: false, initialized: false }` → the SDK never initialised in
  that server instance: restart the dev server locally or rebuild/redeploy the
  Coolify image so `register()` picks up the DSN, then retry.
- `{ success: false, initialized: true, flushed: false, eventId }` →
  captured locally but the transport never drained: check the server
  terminal for Sentry transport errors, `curl -I https://<dsn-host>` for
  egress, and confirm the DSN key/project in Sentry Settings > Projects >
  Client Keys.
- `{ configured: false }` → the deployment lacks the DSN: set the env var
  in Coolify and **rebuild/redeploy** (NEXT_PUBLIC_ vars are inlined at build time).
- `403` → you are not admin-logged-in on that tab.

## 6. Origin saturation (Cloudflare error 524)

`error 524` means Cloudflare reached the origin and waited the full 100 s
timeout. `output: "standalone"` runs exactly **one** `node server.js` process,
and every Coolify scheduled task reaches that same process over HTTP, so a
scheduled PDF/embedding run competes with page rendering for the same 2 OCPU
host that also runs the self-hosted Supabase stack.

What the code now does about it:

- `src/lib/background-jobs.ts` allows only one CPU-heavy job at a time
  (`enrich-synth-papers`, `embed-content`). A second run gets `202` with
  `{"success":true,"skipped":"busy"}` and the name of the job holding the queue;
  the next tick picks the work up again.
- The four Redis-guarded jobs (`synth-paper-enrichment`,
  `journal-about-importer`, `openalex-journal-import`, `send-outreach`) take a
  lease from `src/lib/lease.ts`. A held lease answers `202`
  `{"success":true,"skipped":"locked"}`, so a skipped tick is not painted as a
  failed run in Coolify.
- The lease renews every third of its TTL and lapses two minutes after its
  holder stops renewing. That matters because a deploy **SIGKILLs** the old
  container (`die exit=137`): a `finally` never runs, so a single-shot
  `SET NX PX 600000` used to block every tick for ten minutes after one deploy.
  Observed 2026-12-15: five consecutive `409 locked` runs between 04:38 and
  04:42, all caused by the 04:36 deploy killing the run that held the key.
- The enrichment PDF walk stops after exactly the clamped `limit` candidate
  papers **or** 45 s
  (`PDF_WALK_BUDGET_MS` in
  `src/lib/synth/seo-enrichment.ts`). The 45 s budget is passed into each fetch
  as a hard deadline and every redirect hop has its own 10 s request timeout
  (`OA_REQUEST_TIMEOUT_MS`, `OA_TOTAL_TIMEOUT_MS` in
  `src/lib/synth/oa-resolver.ts`), so one slow publisher link cannot overrun
  the run.
- A paper whose every OA location failed is recorded on `LiteratureWork`
  (`enrichAttempts`, `lastEnrichError`, `lastEnrichAt`) and skipped for 30 days
  after 3 failures, so the journal cursor advances instead of re-walking dead
  links on every wrap.
- A publisher host that refused 3 requests in a row is skipped for 6 h
  (`synth:pdf-host:<host>` in Redis, cleared on the first success). The refusal
  is a property of the host, not the paper: over 6 h on 2026-12-15, eight hosts
  produced ~1,600 of ~1,900 failed PDF attempts (ScienceDirect 403, PMC HTML
  landing page, Wiley 403, Taylor & Francis 403). Skipped papers are deferred,
  not exhausted, so they return when the block lapses. Inspect with
  `redis-cli --scan --pattern 'synth:pdf-host:*'`, or read the `host:` field of
  the `[synth/seo-enrichment] OA PDF skipped` log lines.
- The run summary also reports `aiFailedReasons` (`rate_limited`,
  `empty_payload`, `invalid_json`, `timeout`, `http_<status>`, `other`), one entry
  per failed paper so it sums to `aiFailed`. A run of `providersUsed: {gemini:0,
  groq:0}` with `rate_limited` is quota; with `empty_payload` it is the model
  answering nothing usable.
- Extraction is routed by what each provider can read: Gemini takes 65k
  characters, Groq 24k (`MAX_SYNTH_PAPER_TEXT` / `MAX_GROQ_PAPER_TEXT`). A paper
  under Groq's cap goes to Groq first and leaves the scarcer Gemini quota for
  the long papers only Gemini reads in full. The other provider is always the
  fallback, so a wrong guess costs one request. `providerVerifiedQuotes` in the
  summary records the verified quotes each provider produced, which is the only
  data that can settle whether one model extracts better.
- `src/lib/db.ts` applies `DB_STATEMENT_TIMEOUT_MS` (default 30 s) to every
  pooled connection so a stuck statement fails instead of holding a request
  until Cloudflare kills it.
- `GET /api/health` (`src/app/api/health/route.ts`) is the healthcheck target:
  static `ok`, no auth, no database. `?deep=1` adds a `SELECT 1` for humans
  only. The heavy cron routes log one `run finished` line with `durationMs`.

For a 524 storm, check in this order:

1. `docker stats --no-stream` and `dmesg -T | grep -i -E "oom|killed process"`
   on the host, plus `cat /proc/loadavg`. The homepage does one auth call, so
   if `/` times out the process or host is starved — not a slow query.
2. Pause the three Coolify tasks (`enrich-synth-papers`, `embed-content`,
   `generate-journal-about`) and reload. Recovery confirms in-process cron
   starvation; if it stays down, look at the database:
   `select pid, now()-query_start as dur, state, left(query,80) from pg_stat_activity where state <> 'idle' order by dur desc limit 10;`
3. Under Supavisor transaction pooling the per-connection `SET` may not stick to
   the backend a later statement reuses. Make the cap durable at the role level:

   ```sql
   ALTER ROLE <app_role> SET statement_timeout = '30s';
   ```

   Never raise it to hide a missing index — fix the query.

### 6a. Make the next 524 explainable

Measured on the production host (2026-12-13): `2` OCPUs, ~11.9 GB RAM, 2.2 GB
already in swap, 37 containers (two complete Supabase stacks plus production
and staging apps). The app answered `/` in 20 ms and `/synth/papers` in
30–74 ms at `loadavg` ~1.8, so the load alone does not explain a 100 s hang:
the failure is episodic. It also left no trace, because:

- `log_min_duration_statement = -1` on both database clusters: slow statements
  are never logged.
- The app container is replaced on every deploy, and `docker logs` dies with
  it. `cron.job_run_details` had no runs in the window, so pg_cron was not it.

Three instruments close that gap. The first is host-level and permanent:

```sql
-- production database (supabase-db-…, the one with the 185k-row Journal table)
ALTER SYSTEM SET log_min_duration_statement = 5000;   -- 5 s
SELECT pg_reload_conf();
-- rollback: ALTER SYSTEM RESET log_min_duration_statement; SELECT pg_reload_conf();
-- check:    SHOW log_min_duration_statement;
```

Then `docker logs <db> | grep duration:` names the statement and its runtime
for the next incident instead of leaving a theory.

**This does not work as written on the current Supabase image.** The database
container starts Postgres with `-c log_min_messages=fatal`, and a command-line
setting beats `postgresql.auto.conf`. Duration lines are logged at `LOG`, which
`fatal` suppresses, so a 6 s statement leaves no trace even with
`log_min_duration_statement = 5s` (verified 2026-12-15). Add
`-c log_min_messages=log` to the database service command in Coolify before
trusting this section. Until then `cron.job_run_details.start_time/end_time` is
the only reliable record of a pg_cron job's cost.

The other two are app-level: `GET /api/health` exists after the next deploy, and
each heavy cron logs `run finished durationMs=…`. Register the Coolify
healthcheck (it runs inside the container, so no Cloudflare/Traefik in the
path):

| Field | Value | Why |
| --- | --- | --- |
| Port | `3000` | `Dockerfile`: `ENV PORT=3000`, `EXPOSE 3000`. Port 80 never listens. |
| Path | `/api/health` | Static. `/` renders the whole app every probe. |
| Expected | `200`, body `ok` | Body match stops a stray listener looking healthy |
| Interval / Timeout / Retries / Start | `15` / `5` / `3` / `30` | Unhealthy in ~60 s, before Cloudflare's 100 s |

Docker never restarts an unhealthy container, so this is a thermometer, not a
fix: probe red while pages 524 means the process itself stalled; probe green
while Cloudflare 524s means the edge→container path (Traefik, connection
limits, Cloudflare) is at fault.

### 6b. Database memory

`shared_buffers = 128MB` (Supabase default) against a **1.8 GB** `Journal` table
with vector columns is why a single-row `UPDATE` measured 1,871 ms mean in
`pg_stat_statements`. `shared_buffers` is Postgres' own page cache held in
**RAM** (anonymous shared memory inside the database container) — the data
itself lives on the NVMe disk, and the cache is a copy of recently read pages.
It is not "ROM": nothing is persisted there and the setting only sizes a
memory region.

The read path is three levels: `shared_buffers` (Postgres) → OS page cache
(`buff/cache` in `free -m`, also RAM, reclaimable) → disk. With ~11.9 GB total
and ~5.8 GB currently in the page cache, a larger `shared_buffers` trades
reclaimable page cache for Postgres-managed pages; it does not add memory.

```sql
-- production database; in /etc/postgresql/postgresql.conf or via ALTER SYSTEM
ALTER SYSTEM SET shared_buffers = '2GB';
ALTER SYSTEM SET effective_cache_size = '6GB';
-- needs a restart (shared_buffers is not reloadable):
--   docker restart supabase-db-<ref>   (brief downtime for that stack)
-- rollback: ALTER SYSTEM RESET shared_buffers; … then restart
```

Size it to ~25% of the host's RAM at most, keep at least 2 GB free for the
Supabase control plane and both app containers, and watch `free -m` swap after
the restart. The real fix for the 185k-row table is batched writes (one
`UPDATE … FROM (VALUES …)` instead of 366k round-trips), not a bigger cache.

### 6c. Why a scheduled task shows "Failed" in Coolify

Coolify marks a run failed whenever the task's `curl --fail` sees a non-2xx
status, so the HTTP code is the first thing to read. Observed on 2026-12-15:

| what Coolify shows | cause | action |
| --- | --- | --- |
| `409 {"success":false,"error":"locked"}` | another run held the job's Redis lock. Was almost always a **deploy**: the old container is SIGKILLed (`die exit=137`), `finally` never releases the key, and it stayed for the rest of a 10-minute TTL | fixed: `src/lib/lease.ts` renews while alive and lapses in 2 min; a skip now returns `202` |
| `202 {"success":true,"skipped":"locked"}` | the previous tick is still working through the same queue | normal, no action |
| `502 {"error":"Groq request failed"}` | `generate-journal-about` could not reach either AI provider. The app log names the reason: `Gemini returned HTTP 429 … quota` and `Groq returned HTTP 400: Organization has been restricted` | fix the keys/quota; the job cannot generate until then |
| `curl: (28) Failed to connect … port 3000` | no production container existed | the 2026-12-14/15 outage; see §7 |
| `curl: (22) … error: 500` | a genuine bug, look for the `[cron/…]` line in `docker logs` | fix |

The dashboard is a health signal only if every "Failed" means something. That
is why a skipped or deferred tick answers `202`, not `409`.

## 7. Automatic recovery (production watchdog)

On 2026-12-14/15 production served Traefik's 503 error page for 21, 70 and 142
minutes. `service=error-pages@file` in the proxy access log is the signature:
the router only exists as labels on the running container, so a stopped or
deleted container means every request gets the error page. Nothing recovered on
its own, `restart=unless-stopped` never fired, and no OOM was recorded — each
outage ended at a manual redeploy.

`scripts/production-watchdog.sh` (systemd timer, every 60 s) covers both layers
and, after three consecutive bad observations, acts:

- **App** — probes `https://scholarbase.app/api/health` through Traefik on
  `127.0.0.1`, then restarts the production container, or triggers a Coolify
  redeploy if no container exists. If the app still answers on `:3000` directly,
  the fault is at the edge and it alerts instead of restarting.
- **Database** — probes `/api/health?deep=1`, which runs `SELECT 1` through
  Supavisor. Alert-only: restarting the app cannot fix a database, and bouncing
  it during a slow-database incident makes that incident worse.
- **Supabase** — reads Docker's healthchecks for the 14 containers of the
  production stack and restarts the unhealthy one (auth, storage, kong,
  supavisor, realtime, …). `supabase-db-*` is **alert-only**: a restart drops
  every pooled connection, so that stays a human decision, and while the
  database is bad the app probe is skipped because restarting the app cannot fix
  it.

`scripts/systemd/README.md` has the install steps, the tuning knobs, and a
second-timer recipe for staging.

Two details worth remembering:

- It probes the **local** proxy with `--resolve`. Cloudflare answers a plain
  `curl` to the public host with `403`, so a public probe would report a healthy
  site as down.
- The watchdog is a backstop, not a diagnosis. Keep
  `docker events --filter type=container` recording to a file so the next stop
  or destroy names itself.
- It cannot see the host die, or Cloudflare/DNS fail, because it runs on that
  host. Pair it with an external uptime monitor on
  `https://scholarbase.app/api/health`.

### Reading `/var/log/docker-events.log`

`docker-events.service` records `create`, `start`, `stop`, `die` (with the exit
code) and `destroy` for every container. The two signatures are distinct:

```
# a deploy — new container up first, then the old one is retired
1797309434 k19yabpe…-20261215T043637 create
1797309434 k19yabpe…-20261215T043637 start
1797309482 k19yabpe…-20261215T025914 stop
1797309482 k19yabpe…-20261215T025914 die exit=137
1797309483 k19yabpe…-20261215T025914 destroy

# an outage — something removes the only container, nothing replaces it
<time>     k19yabpe…-<older>     stop
<time>     k19yabpe…-<older>     die exit=0        # or 137 / 143
<time>     k19yabpe…-<older>     destroy
```

In the first case a `create` precedes the `stop`; in the second there is no
`create` until the watchdog or a human redeploys, typically minutes later. The
2026-12-14/15 outages were the second shape. The exit code separates the rest:
`137` is SIGKILL, `143` is SIGTERM (an orderly `docker stop`), `0` is the
process choosing to exit.
