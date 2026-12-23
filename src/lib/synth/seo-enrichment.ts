import { getEnrichmentStore, type SynthStore } from "./local-store";
import { aiApiKeys, hasAvailableAiKey, pickAiApiKey } from "@/lib/ai-keys";
import prisma from "@/lib/db";
import { acquireLease, LEASE_TTL_MS } from "@/lib/lease";
import { createSynthSlug } from "./access";
import { EXTRACTION_PRESETS } from "./constants";
import { MAX_GROQ_PAPER_TEXT } from "./constants";
import { extractGroundedMatrixCells, type ExtractionAiProvider } from "./extractor";
import {
  extractOaPdfInMemory,
  isHostRefusalOaFailure,
  isPermanentOaFailure,
} from "./oa-resolver";
import { searchOpenAlexPapers } from "./openalex";
import { hasRankedJournalQuality, mergeStructuredSummaries } from "./paper-seo";
import type { ExtractedCellPayload, PaperCandidate } from "./types";

const LOCK_KEY = "synth:seo-enrich:lock";
/**
 * Shards run concurrently, each under its own lease, so a long PDF walk in one
 * does not idle the others. The shard id only partitions locks; the pool is
 * consumed atomically with LPOP, so shards never walk the same paper.
 */
const MAX_SHARDS = 8;
/**
 * Process-wide cap on concurrent AI extraction calls. One shard can collect
 * many readable PDFs in a cycle; fanning them all out at once (8 shards x
 * papers) instantly drains the free-tier per-key RPM/TPM and parks every key
 * in cooldown. The default matches the ~10 healthy keys in the pool.
 */
const MAX_AI_CONCURRENCY = Math.max(
  1,
  Number(process.env.SYNTH_AI_CONCURRENCY) || 8,
);
const CURSOR_KEY = "synth:seo-enrich:cursor";
/**
 * Leftover OpenAlex candidates from the current journal batch, kept as a Redis
 * list of `{ mode, candidate }` entries. A batch is ~50 works but a run walks
 * only `limit`, and the cursor used to advance every run, so most of each
 * batch was discarded unused. A list (not a JSON blob) because several shards
 * pop from it concurrently: LPOP is atomic, read-modify-write is not.
 */
const POOL_KEY = "synth:seo-enrich:pool";
const POOL_TTL_SECONDS = 60 * 60 * 24 * 7;
/** Journal batches tried per run while looking for a non-empty pool. */
const POOL_FILL_ATTEMPTS = 3;
/** Bounded retry queue for papers whose OA PDF links all failed. */
const RETRY_KEY = "synth:seo-enrich:retry";
/**
 * Retries per run, and never more than the fresh candidates behind them: a
 * retry has already failed on the same URLs, so it has a lower expected yield
 * than a paper the cursor just surfaced.
 */
const RETRY_BATCH = 2;
const RETRY_MAX_ATTEMPTS = 3;
/**
 * Shared by PDF and AI failures. The AI side adds an entry whenever both
 * providers refused a paper, so a quota window does not permanently lose
 * papers whose PDF was fine; 1,000 entries keep weeks of retries without
 * unbounded Redis growth.
 */
const RETRY_MAX_ENTRIES = 1_000;
const RETRY_TTL_SECONDS = 60 * 60 * 24 * 30;
/** How long a work whose OA locations all failed stays out of the crawl. */
const RETRY_AFTER_FAILURE_MS = 30 * 24 * 60 * 60 * 1_000;
const ENRICH_ERROR_MAX_CHARS = 200;
const DEFAULT_LIMIT = 2;
const MAX_LIMIT = 100;
const OPENALEX_POOL_SIZE = 50;
/**
 * Wall-clock ceiling for the PDF walk. It is now threaded into the fetch as a
 * hard deadline, so a single publisher link cannot overrun it.
 *
 * 45 s is sized for the shared web process in production. A local supervised
 * run can raise it with `SYNTH_PDF_WALK_BUDGET_MS` (clamped to 10 min) so one
 * run walks far more papers instead of returning to the scheduler.
 */
const PDF_WALK_BUDGET_MS = (() => {
  const raw = Number(process.env.SYNTH_PDF_WALK_BUDGET_MS);
  if (!Number.isFinite(raw) || raw <= 0) return 45_000;
  return Math.min(600_000, Math.max(5_000, Math.trunc(raw)));
})();
/**
 * How many OA locations are fetched at once. The walk used to be sequential,
 * so one slow publisher link could eat the whole wall-clock budget and a run
 * attempted ~2 papers. Each fetch is I/O-bound, and the per-PDF memory cap
 * (15 MB) is the only shared resource, so a small pool multiplies throughput
 * without raising peak memory beyond a few PDFs.
 */
const PDF_WALK_CONCURRENCY = 3;
const PDF_WALK_MAX_CONCURRENCY = 8;
/**
 * A publisher host that just refused several requests will refuse the next one
 * too. Measured over 6 h in production: eight hosts produced ~1,600 of ~1,900
 * failed PDF attempts (ScienceDirect 403, PMC HTML landing page, Wiley 403,
 * Taylor & Francis 403). The refusal is a property of the host, not of the
 * paper, so it is remembered per host instead of being rediscovered for every
 * paper in the walk.
 */
const HOST_FAILURE_KEY_PREFIX = "synth:pdf-host-v2:";
/**
 * Transient failures (timeouts, DNS, 5xx) get a separate, short-lived counter.
 * Blocking a reachable host for 6 h after three timeouts starved the pool:
 * nearly every publisher host ended up blocked while still serving PDFs.
 */
const HOST_SOFT_FAILURE_KEY_PREFIX = "synth:pdf-host-soft:";
/** Consecutive refusals before a host is skipped. */
const HOST_BLOCK_THRESHOLD = 3;
const HOST_SOFT_BLOCK_THRESHOLD = 10;
/**
 * How long a host stays skipped. Measured: at 24 h the block list grew to 127
 * hosts and nearly every candidate had all of its OA locations blocked, so the
 * walk stopped fetching anything and yield fell to zero. 6 h keeps the memory
 * useful without starving the crawl: blocked links are retried later, and a
 * genuinely dead host just re-blocks after three attempts. Transient
 * timeouts only park the host briefly so a busy publisher can recover.
 */
const HOST_BLOCK_TTL_SECONDS = 6 * 60 * 60;
const HOST_SOFT_BLOCK_TTL_SECONDS = 10 * 60;
const MIN_ALL_TIME_CITATIONS = 10;
const MIN_RECENT_CITATIONS = 5;

export type SynthSeoEnrichResult =
  | {
      success: true;
      processed: number;
      promotedIndexable: number;
      enrichedNoindex: number;
      pdfFailed?: number;
      pdfRetried?: number;
      aiFailed?: number;
      /**
       * Why each failed paper failed, one entry per paper, so the sum matches
       * `aiFailed`. Without it the only evidence was `providersUsed: 0/0`,
       * which cannot tell an exhausted quota from an empty model response.
       */
      aiFailedReasons?: Partial<Record<AiFailureReason, number>>;
      skippedUnverified?: number;
      alreadyEnriched?: number;
      mode?: "all_time" | "recent_2020";
      providersUsed?: Record<ExtractionAiProvider, number>;
      /**
       * Verbatim-quote count each provider produced. `providersUsed` says who
       * ran, this says who extracted well, which is the only way to settle
       * "is Gemini better" with data.
       */
      providerVerifiedQuotes?: Record<ExtractionAiProvider, number>;
      skippedReason?: string;
    }
  | { success: false; reason: "locked" | "redis_unavailable" };

interface RetryEntry {
  candidate: PaperCandidate;
  attempts: number;
  permanentUrls?: string[];
}

/**
 * Which of the two very different failures hit a paper: the provider refused
 * the request (quota/rate limit/restriction) or it answered with nothing
 * usable (empty payload, unparsable JSON).
 */
export type AiFailureReason =
  | "rate_limited"
  | "empty_payload"
  | "invalid_json"
  | "timeout"
  | "other"
  /** `http_<status>`: the provider answered with a non-429 error. */
  | `http_${number}`;

export function classifyAiError(error: unknown): AiFailureReason {
  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  if (message.includes("429") || message.includes("rate limit") || message.includes("quota")) {
    return "rate_limited";
  }
  if (message.includes("empty extraction payload")) return "empty_payload";
  if (message.includes("invalid json")) return "invalid_json";
  if (/timeout|timed out|aborted|terminated/.test(message)) return "timeout";
  // Keep the status: 400 (restricted organization), 403 and 500 need
  // completely different fixes, and the message is the only place it appears.
  const status = message.match(/(?:request failed|http)\D*(\d{3})/)?.[1];
  if (status) return `http_${Number(status)}`;
  return "other";
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** Hosts whose recent refusals make another attempt a waste of the budget. */
async function blockedHosts(redis: SynthStore, urls: string[]): Promise<Set<string>> {
  const hosts = Array.from(
    new Set(urls.map(hostOf).filter((host): host is string => host !== null)),
  );
  const blocked = new Set<string>();
  await Promise.all(
    hosts.map(async (host) => {
      const [hard, soft] = await Promise.all([
        redis.get<number>(`${HOST_FAILURE_KEY_PREFIX}${host}`).catch(() => 0),
        redis.get<number>(`${HOST_SOFT_FAILURE_KEY_PREFIX}${host}`).catch(() => 0),
      ]);
      const hardFailures = Number(hard);
      const softFailures = Number(soft);
      if (
        (Number.isFinite(hardFailures) && hardFailures >= HOST_BLOCK_THRESHOLD) ||
        (Number.isFinite(softFailures) && softFailures >= HOST_SOFT_BLOCK_THRESHOLD)
      ) {
        blocked.add(host);
      }
    }),
  );
  return blocked;
}

/**
 * One more refusal. The TTL is set with the first one so it never grows.
 * Permanent refusals (403, HTML landing page) block the host for 6 h; transient
 * failures only count toward a short 10 min pause after repeated timeouts.
 */
async function noteHostFailure(
  redis: SynthStore,
  host: string,
  permanent: boolean,
): Promise<void> {
  const key = `${permanent ? HOST_FAILURE_KEY_PREFIX : HOST_SOFT_FAILURE_KEY_PREFIX}${host}`;
  const ttlSeconds = permanent
    ? HOST_BLOCK_TTL_SECONDS
    : HOST_SOFT_BLOCK_TTL_SECONDS;
  try {
    const failures = await redis.incr(key);
    if (failures === 1) await redis.expire(key, ttlSeconds);
  } catch {
    // Host memory is an optimisation: losing it only costs a retried fetch.
  }
}

/** A working host forgets its past refusals immediately. */
async function noteHostSuccess(redis: SynthStore, host: string): Promise<void> {
  await redis
    .del(
      `${HOST_FAILURE_KEY_PREFIX}${host}`,
      `${HOST_SOFT_FAILURE_KEY_PREFIX}${host}`,
    )
    .catch(() => {});
}

/**
 * Which provider to try first, then the other as fallback.
 *
 * The providers differ in one hard way: Gemini reads 65k characters, Groq 24k.
 * A paper that fits Groq's cap is read in full by either, so it goes to Groq and
 * leaves the scarcer Gemini quota for the papers only Gemini can read in full.
 * Both stay in the list: a wrong guess costs one request, never the paper.
 */
interface AiGate {
  active: number;
  queue: Array<() => void>;
}

const globalForAiGate = globalThis as unknown as { synthAiGate?: AiGate };

/** Runs `task` once a global AI slot is free; slots are handed over in FIFO order. */
async function withAiSlot<T>(task: () => Promise<T>): Promise<T> {
  const gate = (globalForAiGate.synthAiGate ??= { active: 0, queue: [] });
  if (gate.active >= MAX_AI_CONCURRENCY) {
    await new Promise<void>((resolve) => gate.queue.push(resolve));
  } else {
    gate.active += 1;
  }
  try {
    return await task();
  } finally {
    const next = gate.queue.shift();
    if (next) next();
    else gate.active -= 1;
  }
}

function providerOrder(
  providers: ExtractionAiProvider[],
  textLength: number,
): ExtractionAiProvider[] {
  if (providers.length <= 1) return providers;
  const preferred: ExtractionAiProvider =
    textLength <= MAX_GROQ_PAPER_TEXT ? "groq" : "gemini";
  const rest = providers.filter((provider) => provider !== preferred);
  return providers.includes(preferred) ? [preferred, ...rest] : rest;
}

/** Every OA PDF location for a paper, best first and de-duplicated. */
function pdfUrlCandidates(candidate: PaperCandidate): string[] {
  const urls = candidate.oaPdfUrls?.length
    ? candidate.oaPdfUrls
    : candidate.oaPdfUrl
      ? [candidate.oaPdfUrl]
      : [];
  return Array.from(
    new Set(urls.map((url) => url.trim()).filter(Boolean)),
  );
}

interface PoolEntry {
  mode: "all_time" | "recent_2020";
  candidate: PaperCandidate;
}

function parsePoolEntry(raw: unknown): PoolEntry | null {
  try {
    const value: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!value || typeof value !== "object") return null;
    const entry = value as { mode?: unknown; candidate?: unknown };
    const candidate = entry.candidate as PaperCandidate | undefined;
    if (!candidate || typeof candidate.title !== "string") return null;
    return {
      mode: entry.mode === "recent_2020" ? "recent_2020" : "all_time",
      candidate,
    };
  } catch {
    return null;
  }
}

/** Atomically takes up to `count` entries; concurrent shards never overlap. */
async function popPoolEntries(redis: SynthStore, count: number): Promise<PoolEntry[]> {
  const size = Number(await redis.llen(POOL_KEY).catch(() => 0));
  const take = Math.min(count, Number.isFinite(size) ? size : 0);
  if (take <= 0) return [];
  const raw = await Promise.all(
    Array.from({ length: take }, () => redis.lpop(POOL_KEY).catch(() => null)),
  );
  return raw.map(parsePoolEntry).filter((entry): entry is PoolEntry => entry !== null);
}

async function pushPoolEntries(
  redis: SynthStore,
  entries: PoolEntry[],
  position: "head" | "tail",
): Promise<void> {
  if (entries.length === 0) return;
  const payload = entries.map((entry) => JSON.stringify(entry));
  if (position === "head") {
    // LPUSH prepends one by one, so reverse first to keep the original order.
    await redis.lpush(POOL_KEY, ...payload.reverse()).catch(() => {});
  } else {
    await redis.rpush(POOL_KEY, ...payload).catch(() => {});
  }
  await redis.expire(POOL_KEY, POOL_TTL_SECONDS).catch(() => {});
}

function parseRetryEntry(raw: unknown): RetryEntry | null {
  try {
    const value: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!value || typeof value !== "object") return null;
    const entry = value as {
      candidate?: PaperCandidate;
      attempts?: unknown;
      permanentUrls?: unknown;
    };
    if (!entry.candidate || typeof entry.candidate.title !== "string") {
      return null;
    }
    const attempts =
      typeof entry.attempts === "number" && Number.isFinite(entry.attempts)
        ? entry.attempts
        : 0;
    return {
      candidate: entry.candidate,
      attempts,
      permanentUrls: Array.isArray(entry.permanentUrls)
        ? entry.permanentUrls.filter((url): url is string => typeof url === "string")
        : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Persist a failed attempt so the rotating journal cursor stops re-walking the
 * same dead links. The Redis retry queue is intentionally short-lived and
 * bounded (200 entries, 30 days); a work whose locations all failed needs a
 * durable record, otherwise every wrap of the cursor costs the same failures
 * again and the crawl never gets past one quality pool per journal.
 */
async function recordEnrichFailure(
  candidate: PaperCandidate,
  reason: string,
  attemptsToAdd = 1,
): Promise<void> {
  if (!candidate.openAlexId) return;

  const lastEnrichError = reason.slice(0, ENRICH_ERROR_MAX_CHARS);
  const lastEnrichAt = new Date();
  const data = {
    enrichAttempts: { increment: attemptsToAdd },
    lastEnrichError,
    lastEnrichAt,
  };

  try {
    const updated = await prisma.literatureWork.updateMany({
      where: { openAlexId: candidate.openAlexId },
      data,
    });
    if (updated.count > 0) return;

    // No row yet: create a stub so the ledger exists. `doi` is unique, so never
    // claim one that another row already owns.
    if (candidate.doi) {
      const doiOwner = await prisma.literatureWork.findUnique({
        where: { doi: candidate.doi },
        select: { id: true },
      });
      if (doiOwner) {
        await prisma.literatureWork.update({ where: { id: doiOwner.id }, data });
        return;
      }
    }

    await prisma.literatureWork.create({
      data: {
        openAlexId: candidate.openAlexId,
        doi: candidate.doi,
        title: candidate.title,
        authorsJson: candidate.authors,
        publicationYear: candidate.publicationYear,
        abstract: candidate.abstract,
        journalName: candidate.journalName,
        journalIssn: candidate.journalIssn,
        journalId: candidate.journalTier?.journalId ?? null,
        oaPdfUrl: candidate.oaPdfUrl,
        landingUrl: candidate.landingUrl,
        citationCount: candidate.citationCount,
        referencedCount: candidate.referencedCount,
        referencedWorks: candidate.referencedWorks,
        enrichAttempts: attemptsToAdd,
        lastEnrichError,
        lastEnrichAt,
      },
    });
  } catch (err) {
    // Never fail a run because bookkeeping failed (for example a concurrent
    // insert winning the unique constraint).
    console.warn("[synth/seo-enrichment] could not record enrich attempt", {
      openAlexId: candidate.openAlexId,
      reason: err instanceof Error ? err.message : "unknown error",
    });
  }
}

export function clampSeoEnrichLimit(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(raw)));
}

function clampPdfWalkConcurrency(raw: number | undefined): number {
  const fromEnv = process.env.SYNTH_PDF_WALK_CONCURRENCY?.trim();
  const requested = raw ?? (fromEnv ? Number(fromEnv) : Number.NaN);
  if (!Number.isFinite(requested)) return PDF_WALK_CONCURRENCY;
  return Math.min(
    PDF_WALK_MAX_CONCURRENCY,
    Math.max(1, Math.floor(requested)),
  );
}

/**
 * Minimum deterministically verified verbatim quotes for an indexable page.
 * Two keeps the page grounded in the source while letting papers that report
 * only part of the empirical preset through; it was three, which rejected
 * roughly three quarters of otherwise readable extracts.
 */
const MIN_VERIFIED_QUOTES = 2;

/**
 * Pure gate deciding whether a background-enriched paper is strong enough to
 * expose to Google search (`/synth/papers/[slug]`). Requires a top journal
 * quality tier badge AND at least MIN_VERIFIED_QUOTES verified verbatim quotes.
 */
export function shouldPromoteWorkIndexable(
  candidate: PaperCandidate,
  cells: ExtractedCellPayload[],
): boolean {
  if (!hasRankedJournalQuality(candidate.journalTier)) return false;
  const verifiedCount = cells.filter((c) => c.isQuoteVerified).length;
  return verifiedCount >= MIN_VERIFIED_QUOTES;
}

/**
 * Pure high-search-probability candidate filter: keeps only top-ranked journal
 * OA papers with substantive titles, abstracts, and real citation traction.
 */
export function isHighSearchQualityCandidate(
  candidate: PaperCandidate,
  minCitations: number,
): boolean {
  if (!candidate.openAlexId || !candidate.oaPdfUrl) return false;
  if (!hasRankedJournalQuality(candidate.journalTier)) return false;
  if (candidate.title.trim().length < 18) return false;
  if (!candidate.abstract || candidate.abstract.trim().length < 80) return false;
  return candidate.citationCount >= minCitations;
}

export async function runSynthSeoEnrichment(options?: {
  limit?: number;
  /** OA PDF fetches in flight; defaults to 3 and is clamped to 1..8. */
  pdfWalkConcurrency?: number;
  /**
   * Concurrent worker slot (0..MAX_SHARDS-1). Each slot has its own lease, so
   * several runs can walk different papers at the same time; the pool itself
   * is consumed atomically.
   */
  shard?: number;
}): Promise<SynthSeoEnrichResult> {
  // Availability, not a chosen key: the key is picked per attempt below so
  // concurrent papers spread over the pool instead of bursting on one key.
  // Scheduled work draws from the numbered pool only: the primary key is
  // reserved for user-facing requests.
  const hasGeminiKey = aiApiKeys("gemini", "background").length > 0;
  const hasGroqKey = aiApiKeys("groq", "background").length > 0;

  if (!hasGeminiKey && !hasGroqKey) {
    return {
      success: true,
      processed: 0,
      promotedIndexable: 0,
      enrichedNoindex: 0,
      skippedReason: "missing_ai_keys",
    };
  }

  // Every key of both providers is in a quota cooldown: walking PDFs now would
  // only burn the pool on extractions that are guaranteed to fail.
  const aiAvailable =
    (hasGeminiKey && hasAvailableAiKey("gemini", "background")) ||
    (hasGroqKey && hasAvailableAiKey("groq", "background"));
  if (!aiAvailable) {
    return {
      success: true,
      processed: 0,
      promotedIndexable: 0,
      enrichedNoindex: 0,
      skippedReason: "ai_quota_cooldown",
    };
  }

  const redis = getEnrichmentStore();
  if (!redis) {
    return { success: false, reason: "redis_unavailable" };
  }

  const activeProviders: ExtractionAiProvider[] = [];
  if (hasGeminiKey) activeProviders.push("gemini");
  if (hasGroqKey) activeProviders.push("groq");

  const shardRaw = Number(options?.shard);
  const shard = Number.isFinite(shardRaw)
    ? Math.abs(Math.trunc(shardRaw)) % MAX_SHARDS
    : 0;
  const lease = await acquireLease(
    redis,
    shard === 0 ? LOCK_KEY : `${LOCK_KEY}:${shard}`,
    LEASE_TTL_MS,
  );
  if (!lease) {
    return { success: false, reason: "locked" };
  }

  const limit = clampSeoEnrichLimit(options?.limit);
  let processed = 0;
  let promotedIndexable = 0;
  let pdfFailed = 0;
  let aiFailed = 0;
  const aiFailedReasons: Partial<Record<AiFailureReason, number>> = {};
  let skippedUnverified = 0;
  const providersUsed: Record<ExtractionAiProvider, number> = { gemini: 0, groq: 0 };
  const providerVerifiedQuotes: Record<ExtractionAiProvider, number> = {
    gemini: 0,
    groq: 0,
  };

  try {
    // Papers whose PDF links all failed are parked here (bounded, 30-day TTL)
    // so a later run can retry them instead of losing them forever. LPOP, not
    // LRANGE+LTRIM: shards run concurrently and must not read the same entries.
    const retryEntries: RetryEntry[] = [];
    for (let retryIndex = 0; retryIndex < RETRY_BATCH; retryIndex++) {
      const raw = await redis.lpop(RETRY_KEY).catch(() => null);
      if (raw === null || raw === undefined) break;
      const entry = parseRetryEntry(raw);
      if (entry) retryEntries.push(entry);
    }

    // Consume the persisted OpenAlex batch first; only fetch (and advance the
    // journal cursor) when it is drained.
    let mode: "all_time" | "recent_2020" = "all_time";
    let consumedEntries = await popPoolEntries(redis, limit);
    if (consumedEntries.length === 0) {
      for (
        let fillAttempt = 0;
        fillAttempt < POOL_FILL_ATTEMPTS;
        fillAttempt++
      ) {
        const cursorRaw = await redis.get<number>(CURSOR_KEY).catch(() => 0);
        const offset =
          Number.isFinite(cursorRaw) && (cursorRaw ?? 0) >= 0
            ? Number(cursorRaw)
            : 0;
        mode = Math.floor(offset / 10) % 2 === 0 ? "all_time" : "recent_2020";
        const minCitations =
          mode === "all_time" ? MIN_ALL_TIME_CITATIONS : MIN_RECENT_CITATIONS;

        // Select top-ranked journals with OpenAlex IDs (ABDC A*/A, SJR Q1, JCR Q1, Scopus Q1).
        const topJournals = await prisma.journal.findMany({
          where: {
            isDeleted: false,
            openAlexId: { not: null },
            OR: [
              { abdcRanking: { in: ["A_STAR", "A"] } },
              { sjrQuartile: "Q1" },
              { jcrQuartile: "Q1" },
              { scopusQuartile: "Q1" },
            ],
          },
          select: { id: true },
          orderBy: [
            { openAlexCitedByCount: "desc" },
            { trendingScore: "desc" },
            { id: "asc" },
          ],
          skip: offset,
          take: 10,
        });
        if (topJournals.length === 0) {
          // End of the journal list: wrap around and let the next attempt
          // start from the top.
          await redis.set(CURSOR_KEY, 0).catch(() => {});
          continue;
        }

        let search;
        try {
          search = await searchOpenAlexPapers("", {
            journalIds: topJournals.map((j) => j.id),
            openAccessOnly: true,
            // An OA landing page without indexed full text is a guaranteed
            // 403/HTML fetch failure, which is what most of the walk was spending
            // its budget on.
            hasFulltext: true,
            ...(mode === "recent_2020" ? { yearFrom: 2020 } : {}),
            perPage: OPENALEX_POOL_SIZE,
          }, {
            // The anonymous OpenAlex pool is a shared per-IP budget reserved
            // for front-end users; this background script must use the API key.
            allowAnonymousFallback: false,
          });
        } catch (err) {
          // OpenAlex is rate-limited, out of budget, or otherwise unreachable.
          // Skip this run gracefully instead of failing the whole cron with 500;
          // the next scheduled tick retries when OpenAlex recovers.
          console.warn(
            "[synth/seo-enrichment] OpenAlex search unavailable, skipping run",
            {
              openAlexId: undefined,
              reason:
                err instanceof Error ? err.message : "unknown OpenAlex error",
            },
          );
          return {
            success: true,
            processed: 0,
            promotedIndexable: 0,
            enrichedNoindex: 0,
            mode,
            skippedReason: "openalex_unavailable",
          };
        }

        // Advance only after a successful search: a failed OpenAlex call must
        // not skip this journal batch forever.
        const nextOffset = topJournals.length < 10 ? 0 : offset + 10;
        await redis.set(CURSOR_KEY, nextOffset).catch(() => {});

        const qualityPool = search.results.filter((c) =>
          isHighSearchQualityCandidate(c, minCitations),
        );
        if (qualityPool.length > 0) {
          await pushPoolEntries(
            redis,
            qualityPool.map((candidate) => ({ mode, candidate })),
            "tail",
          );
          break;
        }
      }
      consumedEntries = await popPoolEntries(redis, limit);
    }

    if (consumedEntries.length === 0 && retryEntries.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        mode,
        skippedReason: "no_quality_oa_candidates",
      };
    }

    mode = consumedEntries[0]?.mode ?? mode;
    const consumedCandidates = consumedEntries.map((entry) => entry.candidate);

    const poolIds = [
      ...consumedCandidates.map((c) => c.openAlexId),
      ...retryEntries.map((entry) => entry.candidate.openAlexId),
    ].filter((id): id is string => Boolean(id));

    const existing =
      poolIds.length > 0
        ? await prisma.literatureWork.findMany({
            where: { openAlexId: { in: poolIds } },
            select: {
              openAlexId: true,
              isEnriched: true,
              enrichAttempts: true,
              lastEnrichAt: true,
            },
          })
        : [];
    const alreadyEnrichedSet = new Set(
      existing
        .filter((e) => e.isEnriched && e.openAlexId)
        .map((e) => e.openAlexId as string),
    );
    // Forward-only crawl: a work whose every OA location already failed
    // RETRY_MAX_ATTEMPTS times stays out until RETRY_AFTER_FAILURE_MS passes,
    // so the cursor advances over new papers instead of re-proving dead links.
    const exhaustedBefore = Date.now() - RETRY_AFTER_FAILURE_MS;
    const exhaustedSet = new Set(
      existing
        .filter(
          (e) =>
            e.openAlexId &&
            !e.isEnriched &&
            e.enrichAttempts >= RETRY_MAX_ATTEMPTS &&
            (e.lastEnrichAt?.getTime() ?? 0) > exhaustedBefore,
        )
        .map((e) => e.openAlexId as string),
    );
    const unenriched = consumedCandidates.filter(
      (c) =>
        c.openAlexId &&
        !alreadyEnrichedSet.has(c.openAlexId) &&
        !exhaustedSet.has(c.openAlexId),
    );

    // Fresh candidates lead the walk; retries follow. A retry has already
    // failed on these same URLs, so it has a lower expected yield than a paper
    // the cursor just surfaced, and letting it lead spent the whole attempt
    // budget on known-bad links.
    const queue: PaperCandidate[] = [];
    const seenKeys = new Set<string>();
    const attemptsById = new Map<string, number>();
    const permanentUrlsById = new Map<string, Set<string>>();
    for (const candidate of unenriched) {
      const key = candidate.openAlexId ?? candidate.tempId;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      queue.push(candidate);
    }
    for (const entry of retryEntries) {
      const key = entry.candidate.openAlexId ?? entry.candidate.tempId;
      attemptsById.set(key, entry.attempts);
      permanentUrlsById.set(key, new Set(entry.permanentUrls ?? []));
      if (
        alreadyEnrichedSet.has(key) ||
        exhaustedSet.has(key) ||
        seenKeys.has(key)
      ) {
        continue;
      }
      seenKeys.add(key);
      queue.push(entry.candidate);
    }

    if (queue.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        alreadyEnriched: alreadyEnrichedSet.size,
        mode,
        skippedReason:
          unenriched.length === 0 && exhaustedSet.size > 0
            ? "batch_exhausted"
            : "batch_already_enriched",
      };
    }

    // Walk un-enriched candidates until `limit` candidate papers have been
    // attempted or readable OA PDFs are extracted in memory (so blocked
    // 403/HTML links don't abort the run at 0). Each candidate may expose
    // several OA locations; try them in order before declaring the paper lost.
    // Bounded by the attempt count, the wall-clock budget and a small fetch
    // pool: this is the only place the cron does CPU-bound work in the shared
    // web process.
    const readyPapers: Array<{ candidate: PaperCandidate; cleanedText: string }> = [];
    const failedCandidates: PaperCandidate[] = [];
    const failureReasons = new Map<string, string>();
    const attemptedKeys = new Set<string>();
    const exhaustedKeys = new Set<string>();
    const walkStartedAt = Date.now();
    const walkDeadlineAt = walkStartedAt + PDF_WALK_BUDGET_MS;
    const walkConcurrency = clampPdfWalkConcurrency(options?.pdfWalkConcurrency);
    let budgetHit = false;

    const walkCandidate = async (candidate: PaperCandidate): Promise<void> => {
      const pdfUrls = pdfUrlCandidates(candidate);
      const candidateKey = candidate.openAlexId ?? candidate.tempId;
      const permanentUrls = permanentUrlsById.get(candidateKey) ?? new Set<string>();
      const availableUrls = pdfUrls.filter((url) => !permanentUrls.has(url));
      if (availableUrls.length === 0) {
        if (pdfUrls.length > 0) {
          pdfFailed++;
          failedCandidates.push(candidate);
          exhaustedKeys.add(candidateKey);
          permanentUrlsById.set(candidateKey, permanentUrls);
        }
        return;
      }
      // Skip hosts that just refused us: the attempt would spend a timeout and
      // could not succeed. The paper is deferred, not exhausted, so it comes
      // back when the block lapses.
      const blocked = await blockedHosts(redis, availableUrls);
      const fetchableUrls = availableUrls.filter((url) => {
        const host = hostOf(url);
        return host === null || !blocked.has(host);
      });
      if (fetchableUrls.length === 0) {
        failedCandidates.push(candidate);
        permanentUrlsById.set(candidateKey, permanentUrls);
        return;
      }

      let extracted = false;
      let urlsTried = 0;

      for (const pdfUrl of fetchableUrls) {
        if (budgetHit || Date.now() > walkDeadlineAt) {
          if (!budgetHit) {
            budgetHit = true;
            console.warn(
              "[synth/seo-enrichment] PDF walk time budget reached; deferring the rest to the next run",
              { attempts: attemptedKeys.size, pdfFailed },
            );
          }
          return;
        }
        const host = hostOf(pdfUrl) ?? "invalid";
        attemptedKeys.add(candidateKey);
        urlsTried++;
        try {
          const textResult = await extractOaPdfInMemory(pdfUrl, {
            deadlineAt: walkDeadlineAt,
          });
          readyPapers.push({ candidate, cleanedText: textResult.cleanedText });
          extracted = true;
          await noteHostSuccess(redis, host);
          break;
        } catch (err) {
          // Most `oaPdfUrl`s are publisher links, not direct PDFs: keep the
          // reason so a run that fails 9/10 can be diagnosed, not guessed at.
          const reason = err instanceof Error ? err.message : "unknown error";
          failureReasons.set(candidateKey, `${host}: ${reason}`);
          const permanent = isPermanentOaFailure(err);
          const hostRefusal = isHostRefusalOaFailure(err);
          // Per-paper rejections (oversized, too long, unreadable scan) do not
          // say the host refuses us, so they only retire the URL.
          if (hostRefusal || !permanent) {
            await noteHostFailure(redis, host, hostRefusal);
          }
          if (permanent) permanentUrls.add(pdfUrl);
          console.warn("[synth/seo-enrichment] OA PDF skipped", { host, reason });
        }
      }

      if (!extracted && urlsTried > 0) {
        pdfFailed++;
        failedCandidates.push(candidate);
        permanentUrlsById.set(candidateKey, permanentUrls);
        // A permanent URL is never retried. A transient failure remains
        // retryable, while exhausting all currently available URLs consumes
        // one paper-level retry attempt. Counted against `availableUrls`, not
        // the fetchable subset, so a host-blocked location keeps the paper
        // alive until the block lapses.
        if (urlsTried === availableUrls.length) {
          exhaustedKeys.add(candidateKey);
        }
      }
    };

    const candidatesToWalk = queue.slice(0, limit);
    let nextCandidateIndex = 0;
    const walkWorker = async (): Promise<void> => {
      while (!budgetHit && readyPapers.length < limit) {
        const index = nextCandidateIndex++;
        if (index >= candidatesToWalk.length) return;
        await walkCandidate(candidatesToWalk[index]);
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(walkConcurrency, candidatesToWalk.length) },
        () => walkWorker(),
      ),
    );

    // Candidates the budget never reached were consumed from the pool but not
    // attempted: put them back at its head so the next run starts with them.
    const consumedKeys = new Set(
      consumedCandidates.map((c) => c.openAlexId ?? c.tempId),
    );
    const handledKeys = new Set<string>([
      ...attemptedKeys,
      ...failedCandidates.map((c) => c.openAlexId ?? c.tempId),
      ...readyPapers.map((p) => p.candidate.openAlexId ?? p.candidate.tempId),
    ]);
    // Retry-queue entries are requeued by the block below, so only pool-owned
    // candidates come back here. A candidate with no OA location is dropped:
    // re-adding it would surface it on every run forever.
    const unwalkedCandidates = candidatesToWalk.filter((candidate) => {
      const key = candidate.openAlexId ?? candidate.tempId;
      return (
        consumedKeys.has(key) &&
        !handledKeys.has(key) &&
        pdfUrlCandidates(candidate).length > 0
      );
    });
    if (unwalkedCandidates.length > 0) {
      await pushPoolEntries(
        redis,
        unwalkedCandidates.map((candidate) => ({ mode, candidate })),
        "head",
      );
    }

    // Re-queue everything that did not yield text so the next run tries the
    // remaining locations again; entries that exhausted their attempts drop.
    const succeededKeys = new Set(
      readyPapers.map((p) => p.candidate.openAlexId ?? p.candidate.tempId),
    );
    const requeue: RetryEntry[] = [];
    const requeuedKeys = new Set<string>();
    const permanentlyExhausted = (key: string, candidate: PaperCandidate) => {
      const urls = pdfUrlCandidates(candidate);
      return urls.length > 0 &&
        urls.every((url) => (permanentUrlsById.get(key) ?? new Set()).has(url));
    };
    for (const entry of retryEntries) {
      const key = entry.candidate.openAlexId ?? entry.candidate.tempId;
      if (
        succeededKeys.has(key) ||
        exhaustedSet.has(key) ||
        permanentlyExhausted(key, entry.candidate) ||
        requeuedKeys.has(key)
      ) {
        continue;
      }
      const attempts = exhaustedKeys.has(key) ? entry.attempts + 1 : entry.attempts;
      if (attempts > RETRY_MAX_ATTEMPTS) continue;
      requeuedKeys.add(key);
      requeue.push({
        candidate: entry.candidate,
        attempts,
        permanentUrls: Array.from(permanentUrlsById.get(key) ?? []),
      });
    }
    for (const candidate of failedCandidates) {
      const key = candidate.openAlexId ?? candidate.tempId;
      if (
        succeededKeys.has(key) ||
        exhaustedSet.has(key) ||
        permanentlyExhausted(key, candidate) ||
        requeuedKeys.has(key)
      ) {
        continue;
      }
      const attempts = exhaustedKeys.has(key)
        ? (attemptsById.get(key) ?? 0) + 1
        : (attemptsById.get(key) ?? 0);
      if (attempts > RETRY_MAX_ATTEMPTS) continue;
      requeuedKeys.add(key);
      requeue.push({
        candidate,
        attempts,
        permanentUrls: Array.from(permanentUrlsById.get(key) ?? []),
      });
    }
    if (requeue.length > 0) {
      await redis
        .rpush(RETRY_KEY, ...requeue.map((entry) => JSON.stringify(entry)))
        .catch(() => {});
      await redis.ltrim(RETRY_KEY, -RETRY_MAX_ENTRIES, -1).catch(() => {});
      await redis.expire(RETRY_KEY, RETRY_TTL_SECONDS).catch(() => {});
    }

    // Durable failure ledger. The Redis queue above is bounded and short-lived,
    // so without this the cursor wrap re-walks the same dead links forever.
    const exhaustedFailures = failedCandidates.filter((candidate) =>
      exhaustedKeys.has(candidate.openAlexId ?? candidate.tempId),
    );
    if (exhaustedFailures.length > 0) {
      await Promise.all(
        exhaustedFailures.map((candidate) =>
          recordEnrichFailure(
            candidate,
            failureReasons.get(candidate.openAlexId ?? candidate.tempId) ??
              "all_oa_pdfs_failed",
            Array.from(
              permanentUrlsById.get(candidate.openAlexId ?? candidate.tempId) ?? [],
            ).length === pdfUrlCandidates(candidate).length
              ? RETRY_MAX_ATTEMPTS
              : 1,
          ),
        ),
      );
    }

    if (readyPapers.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        pdfFailed,
        ...(retryEntries.length > 0 ? { pdfRetried: retryEntries.length } : {}),
        alreadyEnriched: alreadyEnrichedSet.size,
        mode,
        skippedReason: "all_oa_pdfs_failed",
      };
    }

    const columns = EXTRACTION_PRESETS.empirical_quant.columns;

    // Papers whose PDF was readable but whose extraction failed on every
    // provider are put back in the retry queue: the failure is usually a
    // quota window, not the paper, and dropping them wastes the PDF fetch.
    const aiFailedCandidates: PaperCandidate[] = [];

    // Distribute papers across active AI providers (Gemini & Groq) in parallel,
    // with automatic cross-provider fallback if one fails or hits 429.
    const extractionResults = await Promise.all(
      readyPapers.map(async ({ candidate, cleanedText }) => {
        const ordered = providerOrder(activeProviders, cleanedText.length);

        let lastError: unknown;
        for (const provider of ordered) {
          // Pick inside the attempt (synchronously, before awaiting) so the
          // round-robin cursor advances for each concurrent paper and the
          // pool's per-key quotas are actually used in parallel.
          if (!hasAvailableAiKey(provider, "background")) {
            // Every key of this provider is cooling down: skip instead of
            // spending a guaranteed 429 and extending the cooldown churn.
            lastError = new Error(
              "AI rate limit reached (429): all keys cooling down.",
            );
            continue;
          }
          const apiKey = pickAiApiKey(provider, "background");
          if (!apiKey) continue;
          try {
            const cells = await withAiSlot(() =>
              extractGroundedMatrixCells({
                title: candidate.title,
                sourceText: cleanedText,
                sourceBasis: "OA_URL",
                columns,
                apiKey,
                provider,
                keyScope: "background",
              }),
            );
            return { candidate, cells, provider };
          } catch (error) {
            // Quota handling lives in callWithAiKeyRotation (per-key, 60 s).
            // Try the other provider for this paper, then move on.
            lastError = error;
          }
        }

        aiFailed++;
        const reason = classifyAiError(lastError);
        aiFailedReasons[reason] = (aiFailedReasons[reason] ?? 0) + 1;
        aiFailedCandidates.push(candidate);
        return null;
      }),
    );

    if (aiFailedCandidates.length > 0) {
      const aiRequeue: RetryEntry[] = [];
      for (const candidate of aiFailedCandidates) {
        const key = candidate.openAlexId ?? candidate.tempId;
        const attempts = (attemptsById.get(key) ?? 0) + 1;
        if (attempts > RETRY_MAX_ATTEMPTS) continue;
        requeuedKeys.add(key);
        aiRequeue.push({
          candidate,
          attempts,
          permanentUrls: Array.from(permanentUrlsById.get(key) ?? []),
        });
      }
      if (aiRequeue.length > 0) {
        await redis
          .rpush(RETRY_KEY, ...aiRequeue.map((entry) => JSON.stringify(entry)))
          .catch(() => {});
        await redis.ltrim(RETRY_KEY, -RETRY_MAX_ENTRIES, -1).catch(() => {});
        await redis.expire(RETRY_KEY, RETRY_TTL_SECONDS).catch(() => {});
      }
    }

    const candidateOpenAlexIds = extractionResults
      .map((item) => item?.candidate.openAlexId)
      .filter((id): id is string => Boolean(id));
    const existingWorks =
      candidateOpenAlexIds.length > 0
        ? await prisma.literatureWork.findMany({
            where: { openAlexId: { in: candidateOpenAlexIds } },
            select: { openAlexId: true, structuredSummary: true, slug: true },
          })
        : [];
    const existingWorkByOpenAlexId = new Map(
      existingWorks.map((w) => [w.openAlexId, w]),
    );

    for (const item of extractionResults) {
      if (!item) continue;
      const { candidate, cells, provider } = item;
      if (!candidate.openAlexId) continue;

      providersUsed[provider]++;
      providerVerifiedQuotes[provider] += cells.filter(
        (cell) => cell.isQuoteVerified,
      ).length;

      // Only persist papers that pass both top-tier journal quality and the
      // verified-quote minimum so the database holds high-value indexable pages.
      if (!shouldPromoteWorkIndexable(candidate, cells)) {
        skippedUnverified++;
        continue;
      }

      const summarySnapshot = cells.reduce<
        Record<string, { value: string; verbatimQuote: string | null; isQuoteVerified: boolean }>
      >((acc, cell) => {
        acc[cell.columnKey] = {
          value: cell.value,
          verbatimQuote: cell.verbatimQuote,
          isQuoteVerified: cell.isQuoteVerified,
        };
        return acc;
      }, {});

      const existingWork = existingWorkByOpenAlexId.get(candidate.openAlexId);
      const mergedSummary = mergeStructuredSummaries(
        existingWork?.structuredSummary,
        summarySnapshot,
      );

      await prisma.literatureWork.upsert({
        where: { openAlexId: candidate.openAlexId },
        create: {
          openAlexId: candidate.openAlexId,
          doi: candidate.doi,
          slug: createSynthSlug(candidate.title),
          title: candidate.title,
          authorsJson: candidate.authors,
          publicationYear: candidate.publicationYear,
          abstract: candidate.abstract,
          journalName: candidate.journalName,
          journalIssn: candidate.journalIssn,
          journalId: candidate.journalTier?.journalId ?? null,
          abdcSnapshot: candidate.journalTier?.abdcRanking ?? null,
          scopusSnapshot: candidate.journalTier?.scopusQuartile ?? null,
          wosSnapshot: candidate.journalTier?.wosIndex ?? null,
          jcrIfSnapshot: candidate.journalTier?.jcrImpactFactor ?? null,
          oaPdfUrl: candidate.oaPdfUrl,
          landingUrl: candidate.landingUrl,
          citationCount: candidate.citationCount,
          referencedCount: candidate.referencedCount,
          referencedWorks: candidate.referencedWorks,
          isEnriched: true,
          isIndexable: true,
          structuredSummary: mergedSummary,
          enrichedAt: new Date(),
          enrichAttempts: 0,
          lastEnrichError: null,
        },
        update: {
          isEnriched: true,
          isIndexable: true,
          slug: existingWork?.slug ?? createSynthSlug(candidate.title),
          structuredSummary: mergedSummary,
          enrichedAt: new Date(),
          enrichAttempts: 0,
          lastEnrichError: null,
        },
      });

      processed++;
      promotedIndexable++;
    }

    return {
      success: true,
      processed,
      promotedIndexable,
      enrichedNoindex: 0,
      pdfFailed,
      aiFailed,
      ...(Object.keys(aiFailedReasons).length > 0 ? { aiFailedReasons } : {}),
      skippedUnverified,
      ...(retryEntries.length > 0 ? { pdfRetried: retryEntries.length } : {}),
      alreadyEnriched: alreadyEnrichedSet.size,
      mode,
      providersUsed,
      providerVerifiedQuotes,
    };
  } finally {
    await lease.release();
  }
}
