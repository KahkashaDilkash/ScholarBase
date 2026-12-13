/**
 * Content-Security-Policy construction.
 *
 * PHASE 1 ONLY — this ships as `Content-Security-Policy-Report-Only` on purpose.
 * An enforcing CSP on the Next.js App Router is the classic way to cause a total
 * outage: one wrong directive and every page is blank. Report-only records the
 * same violations while blocking nothing, so we can see what actually breaks
 * before letting it break anything. Flipping to enforcing is a separate,
 * deliberate commit once the observation window is clean.
 *
 * Why a nonce at all: the App Router emits inline bootstrap scripts for the RSC
 * payload and hydration. `'unsafe-inline'` would permit an injected inline
 * script, which defeats most of the point — a nonce makes the policy actually
 * constrain script execution. Same-origin scripts remain allowed so Next.js and
 * Cloudflare's same-origin email decoder can run without weakening the policy
 * with `'unsafe-inline'`.
 *
 * `style-src` keeps `'unsafe-inline'` for now. Tailwind and React both emit
 * style attributes, and `nextjs-toploader` injects a `<style>` element at
 * runtime. Removing it is the most valuable tightening still available, and it
 * is deliberately NOT part of Phase 1 — it needs a class-to-hash refactor across
 * every component.
 */

/**
 * The header we actually send.
 *
 * PHASE 2 — this is now ENFORCING. It shipped as
 * `Content-Security-Policy-Report-Only` first, which let us find two real problems
 * without a single outage: Supabase Realtime's `wss://` was missing from
 * `connect-src`, and `worker-src` was silently inheriting `script-src`. Both
 * would have shipped as production breakage.
 *
 * Rollback is deliberately one line: change this constant back to
 * `Content-Security-Policy-Report-Only` and redeploy.
 */
export const CSP_HEADER = "Content-Security-Policy";

/**
 * Where violations are posted.
 *
 * NOT temporary, and this was corrected after originally planning to delete it
 * at the end of Phase 1. Reports are MORE valuable while enforcing, not less —
 * this is how a violation surfaces without waiting for a user to report a broken
 * page. With the policy working, volume should be near zero, so the log cost is
 * negligible.
 *
 * It remains log-only and not backed by the database: CSP reports are a
 * high-volume, low-value firehose, and a table for this would add schema and
 * storage pressure without operational value (AGENTS.md Rule 1).
 */
export const CSP_REPORT_URI = "/api/csp-report";

/**
 * The single place the policy string is assembled.
 *
 * A function rather than a constant because the nonce is per-request. A module
 * level constant would invite "optimising" this into a static header in
 * `next.config.ts`, which is exactly what makes a nonce useless — and
 * `next.config.ts` cannot hold it anyway, since `headers()` there emits one
 * fixed value for every request.
 */
/**
 * `'unsafe-eval'` is granted in DEVELOPMENT ONLY.
 *
 * React's development build calls `eval()` for stack-trace reconstruction, and
 * Turbopack's HMR client uses it too. Without this, enforcing CSP makes
 * `next dev` unusable — every page logs "eval() is not supported in this
 * environment" and React's error decoding is dead.
 *
 * It is deliberately NOT granted in production. Verified by scanning the
 * deployed `/_next/static/chunks` for `dpl=ef71d77a…`: no `eval(`, and the only
 * `Function(...)` call is Next's `noModule` legacy `polyfill-nomodule` chunk
 * (`Function("return this")()` in its globalThis fallback), which a
 * module-capable browser never loads and which short-circuits on `globalThis`
 * regardless.
 *
 * A `blocked=eval` report therefore almost never means "our code": the caller
 * is identified by the report's `source-file`, which `src/app/api/csp-report`
 * logs. Observed live on `/blog` (a 404 page) while Cloudflare injects
 * `/cdn-cgi/challenge-platform/…/jsd/main.js` into the document: same-origin, so
 * `script-src 'self'` loads it, and its obfuscated payload decodes call targets
 * at runtime. Adding `'unsafe-eval'` to silence one report would permanently
 * allow string-to-code execution, which is the single most valuable thing this
 * policy buys.
 */
const IS_DEV = process.env.NODE_ENV !== "production";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_HTTP_ORIGIN = SUPABASE_URL ? new URL(SUPABASE_URL).origin : "";
const SUPABASE_WS_ORIGIN = SUPABASE_HTTP_ORIGIN.replace(/^https:/, "wss:");

export function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    // Same-origin scripts cover Next's chunks and Cloudflare's same-origin
    // email decoder. Do not add `unsafe-inline`; the nonce protects inline code.
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' https://challenges.cloudflare.com${
      IS_DEV ? " 'unsafe-eval'" : ""
    }`,
    // See the note above: required by Tailwind/React attributes and TopLoader.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://lh3.googleusercontent.com ${SUPABASE_HTTP_ORIGIN}`,
    // Supabase client auth runs in the browser.
    //
    // `wss://` is NOT optional here. Supabase Realtime (message + notification
    // presence, see Sidebar.tsx) opens a WebSocket, and the HTTPS origin
    // does not cover it — CSP matches the full scheme. The report-only window
    // caught this as `directive=connect-src blocked=wss://…/
    // realtime/v1/websocket`. Enforcing without this line would have silently
    // killed realtime in production while looking fine in every test.
    // Dev-only loopback WebSockets: Turbopack's HMR client, and any local dev
    // tool (Console Ninja, a debugger) that opens a `ws://localhost:<port>`
    // socket. Production never gets these, and `'self'` is deliberately not
    // relied on for `ws://` — CSP matches the whole scheme, so a loopback
    // socket is NOT same-origin under `connect-src` and is blocked, producing
    //   Connecting to 'ws://localhost:…/' violates … "connect-src 'self'"
    // Pinned to loopback only, and stripped entirely from the production
    // policy by the IS_DEV gate below.
    // Sentry envelope endpoint. Three explicit region wildcards, not one broad
    // `https://*.sentry.io`: the browser only ever POSTs envelopes to
    // `o<org>.ingest.<region>.sentry.io`, and the region follows the Sentry
    // org (this project lives in EU -> `.de`). A region move changes the DSN
    // host and silently re-breaks reporting - `sentry-wiring.test.ts` asserts
    // all three, so that fails in CI instead of in a user's console.
    `connect-src 'self' ${SUPABASE_HTTP_ORIGIN} ${SUPABASE_WS_ORIGIN} https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io${
      IS_DEV ? " ws://localhost:* ws://127.0.0.1:*" : ""
    }`,
    // Cloudflare Turnstile is an iframe widget.
    "frame-src https://challenges.cloudflare.com",
    // Explicit, because `worker-src` FALLS BACK to script-src when unset — the
    // headless sweep surfaced this as:
    //   Creating a worker from '/sw.js' violates ... "script-src"
    // It happens to work today only because script-src contains 'self'. Stating
    // it means tightening script-src (e.g. dropping 'self' in Phase 2) cannot
    // silently take the service worker — and with it PWA installability — down.
    "worker-src 'self'",
    // Baseline hardening. `frame-ancestors` supersedes X-Frame-Options, which
    // stays in next.config.ts for older clients.
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_URI}`,
  ].join("; ");
}
