import { createHash } from "node:crypto";
import { Redis } from "@upstash/redis";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { countActiveFilters, parseFilterValues } from "@/lib/list-filters/parse";
import {
  getNarrowOpenAlexSourceIds,
  matchJournalTiersForBatch,
  matchesJournalTierFilters,
  normalizeOpenAlexSourceId,
  resolveJournalTierBadge,
  type JournalTierLookup,
} from "./journal-tiers";
import { normalizeDoi } from "./parsers";
import type { PaperCandidate, SynthSearchFilters } from "./types";

const OPENALEX_BASE = "https://api.openalex.org";
const SEARCH_CACHE_TTL_SEC = 60 * 60 * 24; // 24 hours
const REQUEST_TIMEOUT_MS = 20_000;

interface OpenAlexWorkRaw {
  id?: string;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  cited_by_count?: number | null;
  referenced_works_count?: number | null;
  referenced_works?: string[] | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  authorships?: Array<{
    author?: { display_name?: string | null } | null;
  }> | null;
  primary_location?: {
    landing_page_url?: string | null;
    pdf_url?: string | null;
    source?: {
      id?: string | null;
      display_name?: string | null;
      issn_l?: string | null;
      issn?: string[] | null;
    } | null;
  } | null;
  best_oa_location?: {
    landing_page_url?: string | null;
    pdf_url?: string | null;
  } | null;
  locations?: Array<{
    pdf_url?: string | null;
    landing_page_url?: string | null;
    is_oa?: boolean | null;
  }> | null;
}

interface OpenAlexWorksResponse {
  meta?: { count?: number; page?: number; per_page?: number };
  results?: OpenAlexWorkRaw[];
}

function getRedis(): Redis | null {
  try {
    return Redis.fromEnv();
  } catch {
    return null;
  }
}

function openAlexHeaders(): Headers {
  const headers = new Headers({
    Accept: "application/json",
    "User-Agent": "ScholarBase/1.0 (Scholar Synth; https://scholarbase.app)",
  });
  const apiKey = process.env.OPENALEX_API_KEY?.trim();
  if (apiKey) {
    headers.set("Authorization", `Bearer ${apiKey}`);
  }
  return headers;
}

export function normalizeOpenAlexWorkId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.trim().match(/(?:openalex\.org\/)?(W\d+)$/i);
  return match ? match[1].toUpperCase() : null;
}

export function reconstructAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string | null {
  if (!invertedIndex || typeof invertedIndex !== "object") return null;
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === "number" && Number.isFinite(pos)) {
        pairs.push([pos, word]);
      }
    }
  }
  if (pairs.length === 0) return null;
  pairs.sort((a, b) => a[0] - b[0]);
  return pairs.map(([, word]) => word).join(" ").trim() || null;
}

export function mapOpenAlexWorkToCandidate(
  work: OpenAlexWorkRaw,
  lookup: JournalTierLookup,
): PaperCandidate | null {
  const title = (work.title || work.display_name || "").trim();
  if (!title) return null;

  const openAlexId = normalizeOpenAlexWorkId(work.id);
  const doi = normalizeDoi(work.doi);
  const source = work.primary_location?.source;
  const openAlexSourceId = normalizeOpenAlexSourceId(source?.id);
  const issnCandidates = [source?.issn_l, ...(source?.issn ?? [])];
  const journalTier = resolveJournalTierBadge(lookup, {
    openAlexSourceId,
    issns: issnCandidates,
  });

  const authors = (work.authorships ?? [])
    .map((a) => a.author?.display_name?.trim())
    .filter((name): name is string => Boolean(name));

  const oaPdfUrls = Array.from(
    new Set(
      [
        work.best_oa_location?.pdf_url?.trim(),
        work.primary_location?.pdf_url?.trim(),
        ...(work.locations ?? []).map((location) => location.pdf_url?.trim()),
      ].filter((url): url is string => Boolean(url)),
    ),
  );
  const oaPdfUrl = oaPdfUrls[0] ?? null;

  const landingUrl =
    work.best_oa_location?.landing_page_url?.trim() ||
    work.primary_location?.landing_page_url?.trim() ||
    (doi ? `https://doi.org/${doi}` : null);

  const referencedWorks = (work.referenced_works ?? [])
    .map(normalizeOpenAlexWorkId)
    .filter((id): id is string => Boolean(id))
    .slice(0, 100);

  return {
    tempId: openAlexId || doi || title.slice(0, 64),
    openAlexId,
    doi,
    title,
    authors,
    publicationYear: work.publication_year ?? null,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    journalName: source?.display_name?.trim() || journalTier?.journalTitle || null,
    journalIssn: issnCandidates.find(Boolean) ?? null,
    openAlexSourceId,
    oaPdfUrl,
    oaPdfUrls,
    landingUrl,
    citationCount: work.cited_by_count ?? 0,
    referencedCount: work.referenced_works_count ?? referencedWorks.length,
    referencedWorks,
    journalTier,
    sourceDb: "OPENALEX",
  };
}

export interface SynthSearchResponse {
  results: PaperCandidate[];
  totalOpenAlexHits: number;
  filteredCount: number;
  page: number;
  perPage: number;
  cached: boolean;
  usedBroadTierFilter: boolean;
  compiledOpenAlexUrl: string;
}

const SELECT_FIELDS =
  "id,doi,title,display_name,publication_year,cited_by_count,referenced_works_count,referenced_works,abstract_inverted_index,authorships,primary_location,best_oa_location,locations";

export async function searchOpenAlexPapers(
  query: string,
  filters: SynthSearchFilters = {},
): Promise<SynthSearchResponse> {
  const cleanQuery = query.trim();
  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(100, Math.max(10, filters.perPage ?? 25));

  const activeSpecFilters = filters.journalFilters
    ? countActiveFilters(parseFilterValues(JOURNAL_FILTER_SPEC, filters.journalFilters))
    : 0;
  const hasJournalFilters =
    activeSpecFilters > 0 || Boolean(filters.journalIds?.length);

  const narrowSourceIds = hasJournalFilters
    ? await getNarrowOpenAlexSourceIds(filters)
    : null;
  const usedBroadTierFilter = hasJournalFilters && narrowSourceIds === null;

  const filterClauses: string[] = ["type:article|review"];
  if (filters.yearFrom && filters.yearTo) {
    filterClauses.push(`publication_year:${filters.yearFrom}-${filters.yearTo}`);
  } else if (filters.yearFrom) {
    filterClauses.push(`from_publication_date:${filters.yearFrom}-01-01`);
  } else if (filters.yearTo) {
    filterClauses.push(`to_publication_date:${filters.yearTo}-12-31`);
  }
  if (filters.openAccessOnly) {
    // The UI label means an OA work that OpenAlex reports with retrievable
    // full text, not merely an OA journal or an OA landing page.
    filterClauses.push("is_oa:true", "has_fulltext:true");
  }
  if (filters.hasFulltext) {
    filterClauses.push("has_fulltext:true");
  }
  if (narrowSourceIds && narrowSourceIds.length > 0) {
    filterClauses.push(`primary_location.source.id:${narrowSourceIds.join("|")}`);
  }

  // When broad tier filtering runs in-memory, pull 100 works per OpenAlex page so
  // enough quality-matched papers surface on the first view.
  const openAlexPerPage = usedBroadTierFilter ? 100 : perPage;
  const url = new URL(`${OPENALEX_BASE}/works`);
  if (cleanQuery) {
    url.searchParams.set("search", cleanQuery);
  }
  url.searchParams.set("filter", filterClauses.join(","));
  url.searchParams.set("sort", cleanQuery ? "relevance_score:desc" : "cited_by_count:desc");
  url.searchParams.set("page", String(page));
  url.searchParams.set("per-page", String(openAlexPerPage));
  url.searchParams.set("select", SELECT_FIELDS);

  const compiledOpenAlexUrl = url.toString();
  const cacheKey = `synth:search:v1:${createHash("sha256")
    .update(compiledOpenAlexUrl)
    .digest("hex")}`;

  const redis = getRedis();
  let rawData: OpenAlexWorksResponse | null = null;
  let cached = false;

  if (redis) {
    try {
      const hit = await redis.get<OpenAlexWorksResponse>(cacheKey);
      if (hit && Array.isArray(hit.results)) {
        rawData = hit;
        cached = true;
      }
    } catch {
      // Redis fallback
    }
  }

  if (!rawData) {
    const res = await fetch(compiledOpenAlexUrl, {
      headers: openAlexHeaders(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OpenAlex search failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    rawData = (await res.json()) as OpenAlexWorksResponse;
    if (redis && Array.isArray(rawData.results)) {
      try {
        await redis.set(cacheKey, rawData, { ex: SEARCH_CACHE_TTL_SEC });
      } catch {
        // Non-fatal
      }
    }
  }

  const rawWorks = rawData.results ?? [];
  const lookup = await matchJournalTiersForBatch({
    openAlexSourceIds: rawWorks.map((w) => w.primary_location?.source?.id),
    issns: rawWorks.flatMap((w) => [
      w.primary_location?.source?.issn_l,
      ...(w.primary_location?.source?.issn ?? []),
    ]),
  });
  const mapped = rawWorks
    .map((w) => mapOpenAlexWorkToCandidate(w, lookup))
    .filter((item): item is PaperCandidate => Boolean(item));

  const results = hasJournalFilters
    ? mapped.filter((item) => matchesJournalTierFilters(item.journalTier, filters))
    : mapped;

  return {
    results: results.slice(0, perPage),
    totalOpenAlexHits: rawData.meta?.count ?? mapped.length,
    filteredCount: results.length,
    page,
    perPage,
    cached,
    usedBroadTierFilter,
    compiledOpenAlexUrl,
  };
}

export async function fetchSnowballPapers(params: {
  openAlexId: string;
  direction: "backward" | "forward";
  limit?: number;
}): Promise<PaperCandidate[]> {
  const workId = normalizeOpenAlexWorkId(params.openAlexId);
  if (!workId) return [];

  const limit = Math.min(50, Math.max(5, params.limit ?? 30));
  const cacheKey = `synth:snowball:v1:${params.direction}:${workId}:${limit}`;
  const redis = getRedis();

  let rawWorks: OpenAlexWorkRaw[] | null = null;
  if (redis) {
    try {
      const hit = await redis.get<OpenAlexWorkRaw[]>(cacheKey);
      if (Array.isArray(hit)) {
        rawWorks = hit;
      }
    } catch {
      // ignore
    }
  }

  if (!rawWorks) {
    if (params.direction === "forward") {
      const url = new URL(`${OPENALEX_BASE}/works`);
      url.searchParams.set("filter", `cites:${workId}`);
      url.searchParams.set("sort", "cited_by_count:desc");
      url.searchParams.set("per-page", String(limit));
      url.searchParams.set("select", SELECT_FIELDS);

      const res = await fetch(url.toString(), {
        headers: openAlexHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new Error(`OpenAlex forward snowball failed (${res.status})`);
      }
      const data = (await res.json()) as OpenAlexWorksResponse;
      rawWorks = data.results ?? [];
    } else {
      // First fetch seed work's referenced_works
      const seedRes = await fetch(`${OPENALEX_BASE}/works/${workId}?select=id,referenced_works`, {
        headers: openAlexHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!seedRes.ok) {
        throw new Error(`OpenAlex seed lookup failed (${seedRes.status})`);
      }
      const seed = (await seedRes.json()) as { referenced_works?: string[] };
      const refIds = (seed.referenced_works ?? [])
        .map(normalizeOpenAlexWorkId)
        .filter((id): id is string => Boolean(id))
        .slice(0, limit);

      if (refIds.length === 0) {
        rawWorks = [];
      } else {
        const batchUrl = new URL(`${OPENALEX_BASE}/works`);
        batchUrl.searchParams.set("filter", `ids.openalex:${refIds.join("|")}`);
        batchUrl.searchParams.set("per-page", String(refIds.length));
        batchUrl.searchParams.set("select", SELECT_FIELDS);
        const batchRes = await fetch(batchUrl.toString(), {
          headers: openAlexHeaders(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!batchRes.ok) {
          throw new Error(`OpenAlex backward snowball failed (${batchRes.status})`);
        }
        const batchData = (await batchRes.json()) as OpenAlexWorksResponse;
        rawWorks = batchData.results ?? [];
      }
    }

    if (redis && rawWorks) {
      try {
        await redis.set(cacheKey, rawWorks, { ex: SEARCH_CACHE_TTL_SEC });
      } catch {
        // Non-fatal
      }
    }
  }

  const worksList = rawWorks ?? [];
  const lookup = await matchJournalTiersForBatch({
    openAlexSourceIds: worksList.map((w) => w.primary_location?.source?.id),
    issns: worksList.flatMap((w) => [
      w.primary_location?.source?.issn_l,
      ...(w.primary_location?.source?.issn ?? []),
    ]),
  });
  return worksList
    .map((w) => mapOpenAlexWorkToCandidate(w, lookup))
    .filter((item): item is PaperCandidate => Boolean(item));
}

/**
 * Batch-enrich RIS/BibTeX/CSV records by DOI via OpenAlex (`filter=doi:...`,
 * up to 50 DOIs per API call, cached 24h in Redis). Backfills `openAlexId`,
 * `oaPdfUrl`, `abstract`, `citationCount`, and `referencedWorks` so Scopus/WoS
 * imports unlock Snowballing and Legal OA PDF parsing automatically.
 */
export async function enrichCandidatesByDoi(
  rawDois: Array<string | null | undefined>,
): Promise<Map<string, PaperCandidate>> {
  const uniqueDois = Array.from(
    new Set(
      rawDois
        .map((d) => normalizeDoi(d))
        .filter((d): d is string => Boolean(d)),
    ),
  ).slice(0, 200);

  const enriched = new Map<string, PaperCandidate>();
  if (uniqueDois.length === 0) return enriched;

  const redis = getRedis();
  const batches: string[][] = [];
  for (let i = 0; i < uniqueDois.length; i += 50) {
    batches.push(uniqueDois.slice(i, i + 50));
  }

  const allWorks: OpenAlexWorkRaw[] = [];
  await Promise.all(
    batches.map(async (batch) => {
      const doiFilter = batch.map((d) => `https://doi.org/${d}`).join("|");
      const url = new URL(`${OPENALEX_BASE}/works`);
      url.searchParams.set("filter", `doi:${doiFilter}`);
      url.searchParams.set("per-page", String(batch.length));
      url.searchParams.set("select", SELECT_FIELDS);

      const cacheKey = `synth:doi-backfill:v1:${createHash("sha256")
        .update(url.toString())
        .digest("hex")}`;

      if (redis) {
        try {
          const cached = await redis.get<OpenAlexWorkRaw[]>(cacheKey);
          if (Array.isArray(cached)) {
            allWorks.push(...cached);
            return;
          }
        } catch {
          // fall through
        }
      }

      try {
        const res = await fetch(url.toString(), {
          headers: openAlexHeaders(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) return;
        const data = (await res.json()) as OpenAlexWorksResponse;
        const list = data.results ?? [];
        allWorks.push(...list);
        if (redis && list.length > 0) {
          await redis.set(cacheKey, list, { ex: SEARCH_CACHE_TTL_SEC }).catch(() => {});
        }
      } catch {
        // Non-fatal: partial enrichment still improves imported records
      }
    }),
  );

  if (allWorks.length === 0) return enriched;

  const lookup = await matchJournalTiersForBatch({
    openAlexSourceIds: allWorks.map((w) => w.primary_location?.source?.id),
    issns: allWorks.flatMap((w) => [
      w.primary_location?.source?.issn_l,
      ...(w.primary_location?.source?.issn ?? []),
    ]),
  });

  for (const raw of allWorks) {
    const mapped = mapOpenAlexWorkToCandidate(raw, lookup);
    if (mapped?.doi) {
      enriched.set(mapped.doi, mapped);
    }
  }

  return enriched;
}
