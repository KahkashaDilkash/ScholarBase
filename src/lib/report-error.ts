import * as Sentry from "@sentry/nextjs";

/**
 * Describe one `console.error` argument without assuming it is serializable
 * (`Prisma` errors, request objects and circular structures all reach catch
 * blocks in this app).
 */
function toMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    try {
      return String(value);
    } catch {
      return "[unserializable]";
    }
  }
}

/**
 * Log an unexpected error and report it to Sentry.
 *
 * Use this instead of `console.error` whenever an error is caught and handled
 * locally. Next.js only calls `onRequestError` for errors that ESCAPE a Server
 * Action, Route Handler or render — a caught error that is only logged with
 * `console.error` never reaches Sentry (console output is not captured by the
 * SDK by default). That gap is why production failures could stay invisible
 * even with a valid DSN.
 *
 * The `console.error` call is kept with the exact same arguments so server
 * logs, local dev and tests that spy on `console.error` are unchanged. When
 * the SDK has not been initialised (no DSN, `next build`, vitest),
 * `captureException` / `captureMessage` are no-ops.
 */
export function reportError(message: unknown, ...rest: unknown[]): void {
  console.error(message, ...rest);

  const error = [message, ...rest].find(
    (value): value is Error => value instanceof Error,
  );
  if (error) {
    Sentry.captureException(error);
    return;
  }

  // Callers that log a message plus non-Error context (invalid payloads,
  // provider failures returned as plain objects/strings). Keep the context in
  // the event text so the report is still actionable.
  const detail = [message, ...rest]
    .map(toMessage)
    .filter((part) => part.length > 0)
    .join(" ");
  Sentry.captureMessage(detail, { level: "error" });
}
