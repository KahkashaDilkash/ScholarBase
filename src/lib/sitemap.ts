/**
 * Sitemap composition, kept out of the route so it can be tested without a
 * database or Next's cache runtime.
 *
 * Two protocol limits drive everything here: 50,000 URLs and 50 MB per file
 * (sitemaps.org). Google does not raise an error past either — it stops
 * reading, and the rest of the file is silently ignored. So the array is
 * capped here instead of being left to grow until discovery quietly tails off.
 *
 * Every URL is built from `SITE_URL`. It is deliberately NOT built from
 * `NEXT_PUBLIC_SITE_URL`: a missing env var in a container would emit
 * `http://localhost:3000` locs while the canonical tags still said
 * `scholarbase.app`, which is worse than a missing sitemap.
 */
import type { MetadataRoute } from "next";

import { SITE_URL } from "@/constants/seo";

/** sitemaps.org ceiling for a single file. */
export const SITEMAP_MAX_URLS = 50_000;

/**
 * Rows per cached shard.
 *
 * The protocol limit (50k URLs) is NOT the binding constraint: Next's data
 * cache (`unstable_cache`) refuses entries over 2 MiB and silently skips them
 * —
 *   Failed to set Next.js data cache for /journal-finder/sitemap/0.xml …,
 *   items over 2MB can not be cached (5000090 bytes)
 * — so a 50k-row journal shard is never cached and every crawler hit queries
 * Postgres for all 50k rows again. A row's JSON is ~100 bytes (UUID `id` +
 * two ISO dates), so 15k rows stay near 1.5 MB with headroom, and the shard
 * counts below are sized in these rows rather than in URL-protocol capacity.
 */
export const SITEMAP_CACHE_SHARD_SIZE = 15_000;

/**
 * Warn before the ceiling, not at it.
 *
 * Sharding is a planned change with a 30-minute diff, not an emergency. Giving
 * 5,000 URLs of headroom means the log line arrives while there is still time
 * to act on it.
 */
export const SITEMAP_WARN_THRESHOLD = 45_000;

/**
 * Journal sitemap shards.
 *
 * `generateSitemaps()` runs during `next build`, where the database is not
 * available (Docker builds intentionally have no runtime secrets), so the shard
 * count cannot be a live query. Fourteen shards of `SITEMAP_CACHE_SHARD_SIZE`
 * cover 210k journals; bump this when the catalogue outgrows it. The
 * sitemap-index route uses the same constant, so it can never advertise a
 * shard that does not exist.
 */
export const JOURNAL_SITEMAP_SHARDS = 14;

/**
 * Shards for `/synth/papers/sitemap/[id].xml` — covers up to 105k indexed
 * methodology breakdowns outside the root sitemap budget.
 */
export const PAPER_SITEMAP_SHARDS = 7;

/**
 * Shards for `/learn/questions/sitemap/[id].xml` — covers up to 105k
 * indexable exam questions outside the root sitemap budget. The question bank
 * is expected to grow into the thousands and beyond as PYQs are imported, so
 * it gets its own sharded file like journals and analyzed papers. Bump this
 * when the corpus outgrows it; the index route reads the same constant.
 */
export const EXAM_QUESTION_SITEMAP_SHARDS = 7;

/**
 * Number of cached shard files needed for `total` URLs.
 *
 * Kept here so the sitemap route and the sitemap-index route agree on shard
 * boundaries without a second calculation drifting from the first.
 */
export function sitemapShardCount(total: number): number {
  return Math.max(1, Math.ceil(total / SITEMAP_CACHE_SHARD_SIZE));
}

/** The sitemap index wraps every shard and the root sitemap in one document. */
export function sitemapIndexXml(urls: readonly string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <sitemap><loc>${url}</loc></sitemap>`),
    "</sitemapindex>",
  ].join("\n");
}

/** Shard URLs for the journal sitemap (`generateSitemaps` output). */
export function journalSitemapUrls(shardCount: number): string[] {
  return Array.from(
    { length: shardCount },
    (_, id) => `${SITE_URL}/journal-finder/sitemap/${id}.xml`,
  );
}

/** Shard URLs for the Scholar Synth analyzed papers sitemap. */
export function paperSitemapUrls(shardCount: number): string[] {
  return Array.from(
    { length: shardCount },
    (_, id) => `${SITE_URL}/synth/papers/sitemap/${id}.xml`,
  );
}

/** Shard URLs for the exam question sitemap. */
export function examQuestionSitemapUrls(shardCount: number): string[] {
  return Array.from(
    { length: shardCount },
    (_, id) => `${SITE_URL}/learn/questions/sitemap/${id}.xml`,
  );
}

/** Indexable marketing and listing pages; the homepage is the empty string. */
export const STATIC_PATHS = [
  "",
  "/feed",
  "/scholars",
  "/supervisor",
  "/surveys",
  "/admissions",
  "/academic-positions",
  "/call-for-papers",
  "/exams",
  "/blogs",
  "/research-tools",
  "/research-tools/netnography-exporter",
  "/grants",
  "/courses",
  "/learn",
  "/journal-finder",
  "/sbj",
  "/sbc",
  "/contributions",
  "/help",
  "/shield",
  "/synth",
  "/synth/papers",
  "/contact",
  "/about",
  "/careers",
  "/privacy",
  "/terms",
] as const;

/** The columns a sitemap entry needs from any content row. */
export type SitemapRow = {
  createdAt?: Date | null;
  updatedAt?: Date | null;
  editedAt?: Date | null;
};

/**
 * A row's real last-edit time.
 *
 * `updatedAt` is the last resort on purpose. Counter updates (votes, comments,
 * bookmarks) bump it, so preferring it would claim every post changed each time
 * someone voted — and Google learns to distrust a `lastmod` that moves without
 * the content changing. `editedAt` is the only column that means "the author
 * actually edited this". Falling back to `createdAt` under-reports rather than
 * over-reports, which is the safe direction.
 */
export function lastModifiedOf(row: SitemapRow): Date | undefined {
  return row.editedAt ?? row.createdAt ?? row.updatedAt ?? undefined;
}

/**
 * Builds one sitemap entry per row.
 *
 * Generic over the row type so call sites keep their Prisma projection: `href`
 * sees the real row, not the three date columns, and a null slug cannot slip
 * into a URL unnoticed. The constraint is `object` rather than `SitemapRow`
 * because a generic constrained to an all-optional shape makes TypeScript
 * contextually type inline row literals as that shape and then reject their
 * extra keys. `lastModifiedOf` only reads three optional columns, so the view
 * below is total.
 */
export function contentEntries<T extends object>(
  rows: readonly T[],
  href: (row: T) => string,
): MetadataRoute.Sitemap {
  return rows.map((row) => ({
    url: `${SITE_URL}${href(row)}`,
    lastModified: lastModifiedOf(row as SitemapRow),
  }));
}

/**
 * A sitemap file must contain at least one URL.
 *
 * The sitemap XSD requires a `<url>` child inside `<urlset>`, so an empty
 * `<urlset>` is schema-invalid: Google reports "Missing XML tag: url" instead
 * of treating the file as an empty sitemap. Shards are sliced by fixed offset,
 * so every shard past the catalogue's row count is empty while the sitemap
 * index still advertises it. Falling back to the module's listing page keeps
 * each advertised file valid without hiding that the shard has no content.
 */
export function ensureSitemapEntries(
  entries: MetadataRoute.Sitemap,
  fallbackPath: string,
): MetadataRoute.Sitemap {
  return entries.length > 0 ? entries : [{ url: `${SITE_URL}${fallbackPath}` }];
}

/**
 * Static pages deliberately carry NO `lastModified`.
 *
 * The previous version stamped `new Date()` on all of them, which tells a
 * crawler every marketing page changed at the moment it was crawled. A `lastmod`
 * that is always "now" is noise; omitting it is more accurate than fabricating
 * it, and the field is optional.
 */
export function staticEntries(): MetadataRoute.Sitemap {
  return STATIC_PATHS.map((path) => ({ url: `${SITE_URL}${path}` }));
}

/**
 * Enforces the per-file URL limit and surfaces the approach to it.
 *
 * Truncating keeps the file valid: an over-limit sitemap is rejected wholesale
 * by some consumers and silently tail-cut by Google, so a 50,000-URL file is
 * strictly better than a 50,001-URL one. The warning is the signal to shard by
 * route segment, which is the only sharding shape that works here — Next 16
 * does not emit a sitemap index for `generateSitemaps`, so `/sitemap.xml` would
 * 404 if the root file were replaced by it.
 */
export function capSitemap(
  entries: MetadataRoute.Sitemap,
): MetadataRoute.Sitemap {
  if (entries.length > SITEMAP_MAX_URLS) {
    console.warn(
      `[sitemap] ${entries.length} URLs exceeds the ${SITEMAP_MAX_URLS} limit; truncating. ` +
        "Shard by route segment (e.g. app/scholars/sitemap.ts) and list each file in robots.ts.",
    );
    return entries.slice(0, SITEMAP_MAX_URLS);
  }

  if (entries.length >= SITEMAP_WARN_THRESHOLD) {
    console.warn(
      `[sitemap] ${entries.length} URLs is past the ${SITEMAP_WARN_THRESHOLD} warning threshold ` +
        `(limit ${SITEMAP_MAX_URLS}). Plan a shard before this becomes a truncation.`,
    );
  }

  return entries;
}
