import { randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import { pickAiApiKey } from "@/lib/ai-keys";
import prisma from "@/lib/db";
import { createSynthSlug } from "./access";
import { EXTRACTION_PRESETS } from "./constants";
import { extractGroundedMatrixCells, type ExtractionAiProvider } from "./extractor";
import { extractOaPdfInMemory } from "./oa-resolver";
import { searchOpenAlexPapers } from "./openalex";
import { hasRankedJournalQuality, mergeStructuredSummaries } from "./paper-seo";
import type { ExtractedCellPayload, PaperCandidate } from "./types";

const LOCK_KEY = "synth:seo-enrich:lock";
const CURSOR_KEY = "synth:seo-enrich:cursor";
const COOLDOWN_PREFIX = "synth:seo-enrich:cooldown";
const LOCK_TTL_MS = 10 * 60 * 1000;
/**
 * Provider-wide backoff in Redis, set only when EVERY key for that provider
 * failed with a quota error in one run (`callWithAiKeyRotation` retries across
 * the pool first). Per-key 429s are already handled in-process for 60 s, so
 * this is the last resort, and it must be short: free-tier limits mostly reset
 * per minute, and a long block stops all enrichment work even after the quota
 * comes back. It used to be 6 hours, sized for one key per provider.
 */
const COOLDOWN_TTL_SEC = 8 * 60;
const DEFAULT_LIMIT = 2;
const MAX_LIMIT = 10;
const OPENALEX_POOL_SIZE = 50;
/**
 * Floor for how many PDF candidates a run may attempt, even if it has not
 * filled `limit` yet. Each attempt is a 20 s download plus a CPU-bound PDF.js
 * parse inside the shared web process, so a long walk (this used to be 15)
 * holds the box for minutes and starves page requests. 4 keeps 2x headroom
 * over the default `limit` of 2. Above that, the caller's `limit` raises the
 * attempt allowance (up to MAX_LIMIT) so the cron parameter stays meaningful;
 * PDF_WALK_BUDGET_MS remains the hard wall-clock guard either way.
 */
const MAX_PDF_FETCH_ATTEMPTS = 4;
/**
 * Wall-clock ceiling for the PDF walk, checked before each attempt. Publisher
 * links can each burn the full 20 s fetch timeout, so attempt count alone is
 * not a time bound.
 */
const PDF_WALK_BUDGET_MS = 45_000;
const MIN_ALL_TIME_CITATIONS = 10;
const MIN_RECENT_CITATIONS = 5;

export type SynthSeoEnrichResult =
  | {
      success: true;
      processed: number;
      promotedIndexable: number;
      enrichedNoindex: number;
      pdfFailed?: number;
      aiFailed?: number;
      skippedUnverified?: number;
      alreadyEnriched?: number;
      mode?: "all_time" | "recent_2020";
      providersUsed?: Record<ExtractionAiProvider, number>;
      skippedReason?: string;
    }
  | { success: false; reason: "locked" | "redis_unavailable" | "cooldown" };

export function clampSeoEnrichLimit(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(raw)));
}

/**
 * Pure gate deciding whether a background-enriched paper is strong enough to
 * expose to Google search (`/synth/papers/[slug]`). Requires a top journal
 * quality tier badge AND at least 3 deterministically verified verbatim quotes.
 */
export function shouldPromoteWorkIndexable(
  candidate: PaperCandidate,
  cells: ExtractedCellPayload[],
): boolean {
  if (!hasRankedJournalQuality(candidate.journalTier)) return false;
  const verifiedCount = cells.filter((c) => c.isQuoteVerified).length;
  return verifiedCount >= 3;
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

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("429") || msg.includes("rate limit");
}

function cooldownKey(provider: ExtractionAiProvider): string {
  return `${COOLDOWN_PREFIX}:${provider}`;
}

export async function runSynthSeoEnrichment(options?: {
  limit?: number;
}): Promise<SynthSeoEnrichResult> {
  const geminiKey = pickAiApiKey("gemini");
  const groqKey = pickAiApiKey("groq");

  if (!geminiKey && !groqKey) {
    return {
      success: true,
      processed: 0,
      promotedIndexable: 0,
      enrichedNoindex: 0,
      skippedReason: "missing_ai_keys",
    };
  }

  let redis: Redis;
  try {
    redis = Redis.fromEnv();
  } catch {
    return { success: false, reason: "redis_unavailable" };
  }

  const [geminiCooldown, groqCooldown] = await Promise.all([
    geminiKey ? redis.get<string>(cooldownKey("gemini")).catch(() => null) : null,
    groqKey ? redis.get<string>(cooldownKey("groq")).catch(() => null) : null,
  ]);

  const activeProviders: Array<{ provider: ExtractionAiProvider; apiKey: string }> = [];
  if (geminiKey && !geminiCooldown) {
    activeProviders.push({ provider: "gemini", apiKey: geminiKey });
  }
  if (groqKey && !groqCooldown) {
    activeProviders.push({ provider: "groq", apiKey: groqKey });
  }

  if (activeProviders.length === 0) {
    return { success: false, reason: "cooldown" };
  }

  const token = randomBytes(16).toString("hex");
  const acquired = await redis.set(LOCK_KEY, token, {
    nx: true,
    px: LOCK_TTL_MS,
  });
  if (acquired !== "OK") {
    return { success: false, reason: "locked" };
  }

  const limit = clampSeoEnrichLimit(options?.limit);
  let processed = 0;
  let promotedIndexable = 0;
  let pdfFailed = 0;
  let aiFailed = 0;
  let skippedUnverified = 0;
  const providersUsed: Record<ExtractionAiProvider, number> = { gemini: 0, groq: 0 };

  try {
    const cursorRaw = await redis.get<number>(CURSOR_KEY).catch(() => 0);
    const offset = Number.isFinite(cursorRaw) && (cursorRaw ?? 0) >= 0 ? Number(cursorRaw) : 0;
    const mode: "all_time" | "recent_2020" =
      Math.floor(offset / 10) % 2 === 0 ? "all_time" : "recent_2020";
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
      orderBy: [{ openAlexCitedByCount: "desc" }, { trendingScore: "desc" }, { id: "asc" }],
      skip: offset,
      take: 10,
    });

    const nextOffset = topJournals.length < 10 ? 0 : offset + 10;
    await redis.set(CURSOR_KEY, nextOffset).catch(() => {});

    if (topJournals.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        mode,
        skippedReason: "no_top_journals",
      };
    }

    const search = await searchOpenAlexPapers("", {
      journalIds: topJournals.map((j) => j.id),
      openAccessOnly: true,
      ...(mode === "recent_2020" ? { yearFrom: 2020 } : {}),
      perPage: OPENALEX_POOL_SIZE,
    });

    const qualityPool = search.results.filter((c) =>
      isHighSearchQualityCandidate(c, minCitations),
    );
    if (qualityPool.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        mode,
        skippedReason: "no_quality_oa_candidates",
      };
    }

    const existing = await prisma.literatureWork.findMany({
      where: {
        openAlexId: {
          in: qualityPool
            .map((c) => c.openAlexId)
            .filter((id): id is string => Boolean(id)),
        },
        isEnriched: true,
      },
      select: { openAlexId: true },
    });
    const alreadyEnrichedSet = new Set(existing.map((e) => e.openAlexId));
    const unenriched = qualityPool.filter(
      (c) => c.openAlexId && !alreadyEnrichedSet.has(c.openAlexId),
    );

    if (unenriched.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        alreadyEnriched: alreadyEnrichedSet.size,
        mode,
        skippedReason: "batch_already_enriched",
      };
    }

    // Walk un-enriched candidates until `limit` readable OA PDFs are extracted
    // in memory (so blocked 403/HTML links don't abort the run at 0). Bounded by
    // both the attempt count and the wall-clock budget: this loop is the only
    // place the cron does CPU-bound work in the shared web process.
    const readyPapers: Array<{ candidate: PaperCandidate; cleanedText: string }> = [];
    const walkStartedAt = Date.now();
    for (const candidate of unenriched.slice(
      0,
      Math.max(MAX_PDF_FETCH_ATTEMPTS, limit),
    )) {
      if (!candidate.oaPdfUrl) continue;
      if (Date.now() - walkStartedAt > PDF_WALK_BUDGET_MS) {
        console.warn(
          "[synth/seo-enrichment] PDF walk time budget reached; deferring the rest to the next run",
          { attempts: pdfFailed + readyPapers.length, pdfFailed },
        );
        break;
      }
      try {
        const textResult = await extractOaPdfInMemory(candidate.oaPdfUrl);
        readyPapers.push({ candidate, cleanedText: textResult.cleanedText });
        if (readyPapers.length >= limit) break;
      } catch {
        pdfFailed++;
      }
    }

    if (readyPapers.length === 0) {
      return {
        success: true,
        processed: 0,
        promotedIndexable: 0,
        enrichedNoindex: 0,
        pdfFailed,
        alreadyEnriched: alreadyEnrichedSet.size,
        mode,
        skippedReason: "all_oa_pdfs_failed",
      };
    }

    const columns = EXTRACTION_PRESETS.empirical_quant.columns;

    // Distribute papers across active AI providers (Gemini & Groq) in parallel,
    // with automatic cross-provider fallback if one fails or hits 429.
    const extractionResults = await Promise.all(
      readyPapers.map(async ({ candidate, cleanedText }, idx) => {
        const primary = activeProviders[idx % activeProviders.length];
        const fallback = activeProviders.length > 1
          ? activeProviders[(idx + 1) % activeProviders.length]
          : null;

        const ordered = fallback && fallback.provider !== primary.provider
          ? [primary, fallback]
          : [primary];

        for (const attempt of ordered) {
          try {
            const cells = await extractGroundedMatrixCells({
              title: candidate.title,
              sourceText: cleanedText,
              sourceBasis: "OA_URL",
              columns,
              apiKey: attempt.apiKey,
              provider: attempt.provider,
            });
            return { candidate, cells, provider: attempt.provider };
          } catch (err) {
            if (isRateLimitError(err)) {
              await redis
                .set(cooldownKey(attempt.provider), "1", { ex: COOLDOWN_TTL_SEC })
                .catch(() => {});
            }
          }
        }

        aiFailed++;
        return null;
      }),
    );

    for (const item of extractionResults) {
      if (!item) continue;
      const { candidate, cells, provider } = item;
      if (!candidate.openAlexId) continue;

      providersUsed[provider]++;

      // Only persist papers that pass both top-tier journal quality and >= 3
      // verbatim-quote checks so the database holds high-value indexable pages only.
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

      const existingWork = await prisma.literatureWork.findUnique({
        where: { openAlexId: candidate.openAlexId },
        select: { structuredSummary: true, slug: true },
      });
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
        },
        update: {
          isEnriched: true,
          isIndexable: true,
          slug: existingWork?.slug ?? createSynthSlug(candidate.title),
          structuredSummary: mergedSummary,
          enrichedAt: new Date(),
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
      skippedUnverified,
      alreadyEnriched: alreadyEnrichedSet.size,
      mode,
      providersUsed,
    };
  } finally {
    const current = await redis.get<string>(LOCK_KEY).catch(() => null);
    if (current === token) {
      await redis.del(LOCK_KEY).catch(() => {});
    }
  }
}
