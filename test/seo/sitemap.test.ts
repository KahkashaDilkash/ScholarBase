/**
 * Sitemap composition.
 *
 * These pin the three things that used to fail silently:
 *
 *  - the host, which came from `NEXT_PUBLIC_SITE_URL` and fell back to
 *    `http://localhost:3000` while the canonical tags still said
 *    `scholarbase.app`;
 *  - the 50,000 URL protocol ceiling, past which Google ignores the tail;
 *  - `lastmod`, which used to be `new Date()` for static pages and `updatedAt`
 *    for content — a timestamp that moves whenever someone votes.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EXAM_QUESTION_SITEMAP_SHARDS,
  JOURNAL_SITEMAP_SHARDS,
  SITEMAP_CACHE_SHARD_SIZE,
  SITEMAP_MAX_URLS,
  SITEMAP_WARN_THRESHOLD,
  STATIC_PATHS,
  capSitemap,
  contentEntries,
  ensureSitemapEntries,
  examQuestionSitemapUrls,
  journalSitemapUrls,
  lastModifiedOf,
  sitemapIndexXml,
  sitemapShardCount,
  staticEntries,
} from "@/lib/sitemap";
import { SITE_URL } from "@/constants/seo";

describe("staticEntries", () => {
  it("builds absolute URLs on the canonical host", () => {
    for (const entry of staticEntries()) {
      expect(entry.url.startsWith(SITE_URL)).toBe(true);
      expect(entry.url).not.toContain("localhost");
    }
  });

  it("includes the homepage and every indexable module", () => {
    const urls = staticEntries().map((entry) => entry.url);
    expect(urls).toContain(SITE_URL);
    expect(urls).toContain(`${SITE_URL}/feed`);
    expect(urls).toContain(`${SITE_URL}/scholars`);
  });

  it("omits lastModified instead of claiming every page changed now", () => {
    expect(staticEntries().every((entry) => entry.lastModified === undefined)).toBe(
      true,
    );
  });

  it("never lists a private or auth route", () => {
    expect(STATIC_PATHS).not.toContain("/admin");
    expect(STATIC_PATHS).not.toContain("/login");
    expect(STATIC_PATHS).not.toContain("/messages");
  });
});

describe("contentEntries", () => {
  it("prefixes each row's path with the canonical host", () => {
    const entries = contentEntries([{ id: "abc" }], (row) => `/feed/${row.id}`);
    expect(entries).toEqual([{ url: `${SITE_URL}/feed/abc`, lastModified: undefined }]);
  });

  it("passes the real row to the href builder", () => {
    const entries = contentEntries(
      [{ id: "r1", supervisorId: "s1" }],
      (row) => `/supervisor/${row.supervisorId}#recommendations`,
    );
    expect(entries[0].url).toBe(`${SITE_URL}/supervisor/s1#recommendations`);
  });
});

describe("lastModifiedOf", () => {
  const edited = new Date("2026-05-01T00:00:00.000Z");
  const created = new Date("2026-01-01T00:00:00.000Z");
  const bumped = new Date("2026-06-01T00:00:00.000Z");

  it("prefers editedAt over a counter-bumped updatedAt", () => {
    // The regression this guards: `updatedAt` moves on every vote, so a vote
    // would claim the post's content changed and teach Google to ignore
    // `lastmod` for the whole site.
    expect(lastModifiedOf({ editedAt: edited, createdAt: created, updatedAt: bumped })).toBe(edited);
  });

  it("falls back to createdAt when the author never edited", () => {
    expect(lastModifiedOf({ editedAt: null, createdAt: created, updatedAt: bumped })).toBe(created);
  });

  it("only reaches for updatedAt when nothing better exists", () => {
    expect(lastModifiedOf({ updatedAt: bumped })).toBe(bumped);
  });

  it("returns undefined when the row has no dates at all", () => {
    expect(lastModifiedOf({})).toBeUndefined();
  });
});

describe("capSitemap", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const entries = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      url: `${SITE_URL}/item/${index}`,
    }));

  it("passes a normal sitemap through untouched and silently", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const input = entries(100);

    expect(capSitemap(input)).toHaveLength(100);
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns past the threshold without truncating", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const input = entries(SITEMAP_WARN_THRESHOLD);

    expect(capSitemap(input)).toHaveLength(SITEMAP_WARN_THRESHOLD);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("truncates at the protocol ceiling so the file stays valid", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const input = entries(SITEMAP_MAX_URLS + 25);

    expect(capSitemap(input)).toHaveLength(SITEMAP_MAX_URLS);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("ensureSitemapEntries", () => {
  it("keeps a non-empty sitemap untouched", () => {
    const entries = [{ url: `${SITE_URL}/journal-finder/1` }];
    expect(ensureSitemapEntries(entries, "/journal-finder")).toBe(entries);
  });

  it("replaces an empty sitemap with the listing page", () => {
    expect(ensureSitemapEntries([], "/journal-finder")).toEqual([
      { url: `${SITE_URL}/journal-finder` },
    ]);
  });
});

describe("sitemapShardCount", () => {
  it("always produces at least one shard", () => {
    expect(sitemapShardCount(0)).toBe(1);
  });

  it("fits an exact shard batch in one shard", () => {
    expect(sitemapShardCount(SITEMAP_CACHE_SHARD_SIZE)).toBe(1);
  });

  it("adds a shard past the batch limit", () => {
    expect(sitemapShardCount(SITEMAP_CACHE_SHARD_SIZE + 1)).toBe(2);
  });

  it("splits 180k journals into twelve cache-safe shards", () => {
    expect(sitemapShardCount(180_000)).toBe(12);
  });
});

describe("journalSitemapUrls", () => {
  it("covers the current 180k journal catalogue", () => {
    expect(
      JOURNAL_SITEMAP_SHARDS * SITEMAP_CACHE_SHARD_SIZE,
    ).toBeGreaterThanOrEqual(180_000);
  });

  it("lists every shard on the canonical host", () => {
    expect(journalSitemapUrls(4)).toEqual([
      `${SITE_URL}/journal-finder/sitemap/0.xml`,
      `${SITE_URL}/journal-finder/sitemap/1.xml`,
      `${SITE_URL}/journal-finder/sitemap/2.xml`,
      `${SITE_URL}/journal-finder/sitemap/3.xml`,
    ]);
  });
});

describe("examQuestionSitemapUrls", () => {
  it("covers a 100k question bank", () => {
    expect(
      EXAM_QUESTION_SITEMAP_SHARDS * SITEMAP_CACHE_SHARD_SIZE,
    ).toBeGreaterThanOrEqual(100_000);
  });

  it("lists every shard on the canonical host", () => {
    expect(examQuestionSitemapUrls(2)).toEqual([
      `${SITE_URL}/learn/questions/sitemap/0.xml`,
      `${SITE_URL}/learn/questions/sitemap/1.xml`,
    ]);
  });
});

describe("sitemapIndexXml", () => {
  it("wraps each sitemap URL in a sitemapindex", () => {
    const xml = sitemapIndexXml([
      `${SITE_URL}/sitemap.xml`,
      `${SITE_URL}/journal-finder/sitemap/0.xml`,
    ]);

    expect(xml).toContain(
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    );
    expect(xml).toContain(`<loc>${SITE_URL}/sitemap.xml</loc>`);
    expect(xml).toContain(
      `<loc>${SITE_URL}/journal-finder/sitemap/0.xml</loc>`,
    );
  });
});
