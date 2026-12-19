/**
 * Client-side observability bootstrap (M7 of the launch-readiness audit:
 * "find out from an alert, not a user complaint").
 *
 * This file runs in the browser before the app becomes interactive (Next.js
 * file convention — see node_modules/next/dist/docs/.../instrumentation-client.md).
 * Initialising here means uncaught errors, promise rejections and failed
 * fetches are captured even when a page never hydrates far enough to reach a
 * React error boundary.
 *
 * Gated on the DSN: no `NEXT_PUBLIC_SENTRY_DSN` (local dev, CI, vitest) means
 * the SDK never initialises and never touches the network. The DSN is public
 * by design — it only identifies the project, it cannot authorise anything.
 */
import * as Sentry from "@sentry/nextjs";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
    // ERRORS-ONLY posture for the free Developer tier (see docs/launch-ops-runbook.md).
    // This project launches for error DETECTION, not performance profiling:
    // a zero transaction sample rate means spans are never created and the
    // quota only ever carries real crashes. Raise to 0.1 deliberately when
    // there is a profiling question worth spending quota on - never by accident.
    tracesSampleRate: 0,
    // The single biggest quota thief on the client is not your code - it is
    // browser/extension noise firing `window.onerror`. These four are the
    // classic false positives; each one kept lets a real crash through that
    // would otherwise be silently dropped past the monthly cap.
    ignoreErrors: [
      "ResizeObserver loop completed with undelivered notifications",
      "ResizeObserver loop limit exceeded",
      "Network request failed",
      "Load failed",
      // Browser wallet extension injection noise (e.g. MetaMask inpage.js).
      "Failed to connect to MetaMask",
      // Turbopack worker bootstrap: when the user navigates away from /shield
      // while the detector/rewriter worker is still inside importScripts loading
      // its chunks, the fetch is aborted and this NetworkError fires on the main
      // thread. The worker's own onerror handler (ShieldStudio / local-rewriter)
      // already handles genuine failures with a user-facing toast and reset; this
      // copy reaching window.onerror is teardown noise, not a real crash. Users
      // on stale cached bundles (before PR #13's onerror fix) also hit this path.
      /Failed to execute 'importScripts' on 'WorkerGlobalScope'/,
    ],
  });
}
