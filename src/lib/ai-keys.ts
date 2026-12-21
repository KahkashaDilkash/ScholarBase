/**
 * Multi-key rotation for the shared AI provider keys.
 *
 * `GEMINI_API_KEY` / `GROQ_API_KEY` are the primary keys; `GEMINI_API_KEY_1`
 * through `_20` (and the Groq equivalent) are extra keys from separate
 * accounts or projects. Free-tier quotas are per key, so when one key answers
 * `429` the next request should go out on a different one instead of failing
 * the run.
 *
 * Why rotate instead of firing every key in parallel: a parallel fan-out
 * multiplies quota consumption by the number of keys (every request counts,
 * including the ones you discard) and is exactly the behaviour that drains a
 * free tier. Rotation spends one request per attempt, and requests that are
 * already concurrent naturally land on different keys because the cursor
 * advances per call.
 *
 * State lives on `globalThis` for the same reason as `background-jobs.ts`:
 * Next.js bundles server code per route, so a module-scoped cursor would be
 * instantiated once per bundle and the routes would not share it.
 */
export type AiProvider = "gemini" | "groq";

/**
 * Which pool a request may draw from.
 *
 * `all` is user-facing work: every key, primary first, and a 429 on the primary
 * rotates into the numbered ones.
 *
 * `background` is scheduled work: the primary key is reserved for users and is
 * never spent by a cron. A crawl that runs every minute would otherwise hold the
 * shared key's per-minute quota when someone opens a page; the numbered keys
 * exist exactly so background work has its own pool.
 */
export type AiKeyScope = "all" | "background";

const ENV_BASE: Record<AiProvider, string> = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
};

/** Numbered keys documented in `.env.example` (`_1` … `_20`). */
const MAX_NUMBERED_KEYS = 20;

/** How long a key that answered `429`/quota is passed over. Gemini's free
 * limits are mostly per minute, so a minute is enough to stop hammering. */
const KEY_COOLDOWN_MS = 60_000;
/**
 * A 429 that says the *daily* allowance is gone does not recover in a minute:
 * retrying it every 60 s burns the whole pool in seconds. Park it for an hour
 * so the remaining keys (and the next scheduled tick) get the requests.
 */
const KEY_DAILY_COOLDOWN_MS = 60 * 60 * 1_000;
/**
 * A key the provider calls invalid or restricted will never work again in this
 * process, so it is parked for hours instead of a minute.
 */
const KEY_DEAD_COOLDOWN_MS = 6 * 60 * 60 * 1_000;
/**
 * Background work yields after this many keys. Grinding the whole pool on a
 * quota wall turns one cron run into many minutes that keep its lease and
 * heavy-job slot held, so the next cycle only sees "busy". The next scheduled
 * run retries with fresh keys anyway.
 */
const MAX_BACKGROUND_KEY_ATTEMPTS = 2;

type RotationState = {
  cursor: number;
  cooldownUntil: Map<string, number>;
};

const STATE_KEY = Symbol.for("scholarbase.ai-key-rotation");

function state(): RotationState {
  const host = globalThis as typeof globalThis & {
    [STATE_KEY]?: RotationState;
  };
  host[STATE_KEY] ??= { cursor: 0, cooldownUntil: new Map() };
  return host[STATE_KEY];
}

/** The primary key, reserved for user-facing work. `null` when unset. */
export function primaryAiApiKey(provider: AiProvider): string | null {
  return process.env[ENV_BASE[provider]]?.trim() || null;
}

/**
 * Every configured key for a provider, primary first, duplicates removed.
 *
 * With `scope: "background"` the primary key is filtered out: scripts get the
 * numbered pool only. When no numbered key is configured that pool is empty and
 * the caller must treat the provider as unavailable rather than fall back.
 *
 * Empty entries are ignored: `.env.example` ships every numbered key as `""`,
 * so "configured" must mean "non-empty", not "present".
 */
export function aiApiKeys(
  provider: AiProvider,
  scope: AiKeyScope = "all",
): string[] {
  const base = ENV_BASE[provider];
  const names = [
    base,
    ...Array.from(
      { length: MAX_NUMBERED_KEYS },
      (_, index) => `${base}_${index + 1}`,
    ),
  ];
  const keys = names
    .map((name) => process.env[name]?.trim())
    .filter((key): key is string => Boolean(key));
  const unique = [...new Set(keys)];
  if (scope === "all") return unique;
  const reserved = primaryAiApiKey(provider);
  const numbered = reserved ? unique.filter((key) => key !== reserved) : unique;
  // Local enrichment must keep moving even when every numbered key is in a
  // quota cooldown and the primary is the only live key. Production keeps the
  // primary reserved unless the operator opts in explicitly.
  const allowPrimaryFallback =
    process.env.SYNTH_ENRICH_USE_PRIMARY_KEY === "1" ||
    process.env.NODE_ENV === "development";
  if (reserved && allowPrimaryFallback) return [...numbered, reserved];
  return numbered;
}

/**
 * Round-robin key for a new request, skipping keys still cooling down from a
 * quota error. Returns `null` when the provider is not configured at all.
 *
 * When every key is cooling down it returns one anyway: a fresh `429` is
 * cheaper than refusing to call the provider.
 */
export function pickAiApiKey(
  provider: AiProvider,
  scope: AiKeyScope = "all",
): string | null {
  const keys = aiApiKeys(provider, scope);
  if (keys.length === 0) return null;

  const { cursor, cooldownUntil } = state();
  const now = Date.now();

  for (let offset = 0; offset < keys.length; offset += 1) {
    const index = (cursor + offset) % keys.length;
    if ((cooldownUntil.get(keys[index]) ?? 0) <= now) {
      state().cursor = (index + 1) % keys.length;
      return keys[index];
    }
  }

  const key = keys[cursor % keys.length];
  state().cursor = (cursor + 1) % keys.length;
  return key;
}

/**
 * `true` when at least one key of the pool is not cooling down, i.e. a request
 * has a real chance of succeeding. Callers use it to skip work whose only
 * possible outcome is a fresh 429 (for example walking a PDF just to fail the
 * extraction afterwards).
 */
export function hasAvailableAiKey(
  provider: AiProvider,
  scope: AiKeyScope = "all",
): boolean {
  const keys = aiApiKeys(provider, scope);
  if (keys.length === 0) return false;
  const { cooldownUntil } = state();
  const now = Date.now();
  return keys.some((key) => (cooldownUntil.get(key) ?? 0) <= now);
}

/** `true` for the provider errors that a different key can fix. */
export function isQuotaError(error: unknown): boolean {
  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  return (
    message.includes("429") ||
    message.includes("rate limit") ||
    message.includes("quota")
  );
}

/**
 * `true` when the provider rejected the *key* (invalid, revoked, restricted
 * organization, 401/403), not the request. Another key can fix it, so rotation
 * must move on instead of failing the whole provider.
 *
 * A generic 400 stays out: it is usually a malformed prompt or an oversized
 * request, and retrying it on every key would multiply the load for nothing.
 */
export function isKeyLevelError(error: unknown): boolean {
  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  return (
    /\b(?:401|403)\b/.test(message) ||
    message.includes("api key not valid") ||
    message.includes("api_key_invalid") ||
    message.includes("invalid api key") ||
    message.includes("organization has been restricted") ||
    message.includes("permission denied")
  );
}

/** A quota error whose message says the daily allowance, not the per-minute one. */
export function isDailyQuotaError(error: unknown): boolean {
  if (!isQuotaError(error)) return false;
  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  return /per day|daily|\brpd\b|requests? per day|quota.*(?:day|daily)/.test(
    message,
  );
}

/** Only failures that another provider can plausibly recover from. */
export function isRetryableAiError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    isQuotaError(error) ||
    /(?:\b5\d{2}\b|timeout|timed out|fetch failed|network|econnreset|unavailable|overloaded)/i.test(
      message,
    )
  );
}

/**
 * Run `attempt` with `key`, retrying on the other configured keys of the same
 * provider when it fails with a quota/rate-limit error.
 *
 * `key` is always tried first, even when it is not part of the server pool: in
 * that case it is a user's BYOK key, and silently falling back to server keys
 * would spend our quota on their behalf. Only server-pool keys rotate.
 *
 * Non-quota errors are rethrown immediately: a malformed response or a network
 * failure is not fixed by another key, and retrying would multiply load.
 */
export async function callWithAiKeyRotation<T>(
  provider: AiProvider,
  key: string,
  attempt: (key: string) => Promise<T>,
  scope: AiKeyScope = "all",
): Promise<T> {
  const pool = aiApiKeys(provider, scope);
  const fallbacks = pool.includes(key)
    ? pool.filter((candidate) => candidate !== key)
    : [];

  const candidates =
    scope === "background"
      ? [key, ...fallbacks].slice(0, MAX_BACKGROUND_KEY_ATTEMPTS)
      : [key, ...fallbacks];

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return await attempt(candidate);
    } catch (error) {
      lastError = error;
      if (isKeyLevelError(error)) {
        state().cooldownUntil.set(candidate, Date.now() + KEY_DEAD_COOLDOWN_MS);
        continue;
      }
      if (!isQuotaError(error)) throw error;
      state().cooldownUntil.set(
        candidate,
        Date.now() +
          (isDailyQuotaError(error) ? KEY_DAILY_COOLDOWN_MS : KEY_COOLDOWN_MS),
      );
    }
  }
  throw lastError;
}

/** Forgets the cursor and cooldowns. Tests only. */
export function resetAiKeyRotation(): void {
  state().cursor = 0;
  state().cooldownUntil.clear();
}
