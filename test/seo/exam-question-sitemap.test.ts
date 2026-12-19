/**
 * The question bank is sharded out of the root sitemap so thousands of
 * imported questions cannot exhaust its 50k budget.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  default: { examQuestion: { findMany: mocks.findMany } },
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
}));

import sitemap, { generateSitemaps } from "@/app/learn/questions/sitemap";
import { SITE_URL } from "@/constants/seo";
import {
  EXAM_QUESTION_SITEMAP_SHARDS,
  SITEMAP_CACHE_SHARD_SIZE,
} from "@/lib/sitemap";

describe("exam question sitemap shards", () => {
  beforeEach(() => {
    mocks.findMany.mockReset();
  });

  it("enumerates every shard without touching the database", async () => {
    const shards = await generateSitemaps();

    expect(shards).toHaveLength(EXAM_QUESTION_SITEMAP_SHARDS);
    expect(shards[0]).toEqual({ id: 0 });
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("reads only the requested shard of indexable questions", async () => {
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    mocks.findMany.mockResolvedValue([
      { slug: "exam-q-1", createdAt, editedAt: null },
    ]);

    await expect(sitemap({ id: Promise.resolve("1") })).resolves.toEqual([
      {
        url: `${SITE_URL}/learn/questions/exam-q-1`,
        lastModified: createdAt,
      },
    ]);
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isDeleted: false, isIndexable: true },
        select: { slug: true, createdAt: true, editedAt: true },
        orderBy: { id: "asc" },
        skip: SITEMAP_CACHE_SHARD_SIZE,
        take: SITEMAP_CACHE_SHARD_SIZE,
      }),
    );
  });

  it("keeps an empty tail shard valid with the listing page", async () => {
    mocks.findMany.mockResolvedValue([]);

    await expect(sitemap({ id: Promise.resolve("6") })).resolves.toEqual([
      { url: `${SITE_URL}/learn` },
    ]);
  });

  it("returns nothing for a malformed shard id", async () => {
    await expect(sitemap({ id: Promise.resolve("nope") })).resolves.toEqual([]);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
