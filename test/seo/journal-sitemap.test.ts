/**
 * Journal detail pages are the only module big enough to overflow the 50k
 * sitemap ceiling, so they are sharded by `generateSitemaps`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  default: { journal: { findMany: mocks.findMany } },
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
}));

import sitemap, { generateSitemaps } from "@/app/journal-finder/sitemap";
import { SITE_URL } from "@/constants/seo";
import {
  JOURNAL_SITEMAP_SHARDS,
  SITEMAP_CACHE_SHARD_SIZE,
} from "@/lib/sitemap";

describe("journal sitemap shards", () => {
  beforeEach(() => {
    mocks.findMany.mockReset();
  });

  it("enumerates every shard without touching the database", async () => {
    await expect(generateSitemaps()).resolves.toEqual(
      Array.from({ length: JOURNAL_SITEMAP_SHARDS }, (_, id) => ({ id })),
    );
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("reads only the requested shard", async () => {
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    mocks.findMany.mockResolvedValue([
      { id: "journal-1", createdAt, editedAt: null },
    ]);

    await expect(sitemap({ id: Promise.resolve("1") })).resolves.toEqual([
      {
        url: `${SITE_URL}/journal-finder/journal-1`,
        lastModified: createdAt,
      },
    ]);
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: SITEMAP_CACHE_SHARD_SIZE,
        take: SITEMAP_CACHE_SHARD_SIZE,
        orderBy: { id: "asc" },
      }),
    );
  });

  it("keeps an empty tail shard valid with the listing page", async () => {
    mocks.findMany.mockResolvedValue([]);

    await expect(sitemap({ id: Promise.resolve("13") })).resolves.toEqual([
      { url: `${SITE_URL}/journal-finder` },
    ]);
  });
});
