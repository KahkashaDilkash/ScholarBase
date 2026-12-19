import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";

import prisma from "@/lib/db";
import {
  JOURNAL_SITEMAP_SHARDS,
  SITEMAP_CACHE_SHARD_SIZE,
  contentEntries,
  ensureSitemapEntries,
} from "@/lib/sitemap";

export const dynamic = "force-dynamic";

/**
 * Journals outnumber every other module (about 180k), so they cannot share the
 * root sitemap's 50k budget. This route emits `/journal-finder/sitemap/[id].xml`
 * shards; `src/app/sitemap-index.xml/route.ts` lists them for crawlers.
 *
 * Each shard is cached for a day and only reads its own slice, so a crawler
 * never loads the whole journal table into memory.
 */
const getJournalShard = unstable_cache(
  async (shard: number) =>
    prisma.journal.findMany({
      where: { isDeleted: false },
      select: { id: true, createdAt: true, editedAt: true },
      orderBy: { id: "asc" },
      skip: shard * SITEMAP_CACHE_SHARD_SIZE,
      take: SITEMAP_CACHE_SHARD_SIZE,
    }),
  ["journal-sitemap-shard"],
  { revalidate: 86400 },
);

export async function generateSitemaps() {
  return Array.from({ length: JOURNAL_SITEMAP_SHARDS }, (_, id) => ({ id }));
}

export default async function sitemap({
  id,
}: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const shard = Number(await id);
  if (!Number.isInteger(shard) || shard < 0) return [];

  const journals = await getJournalShard(shard);
  return ensureSitemapEntries(
    contentEntries(journals, (journal) => `/journal-finder/${journal.id}`),
    "/journal-finder",
  );
}
