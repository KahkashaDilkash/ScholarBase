import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";

import { SITE_URL } from "@/constants/seo";
import prisma from "@/lib/db";
import {
  PAPER_SITEMAP_SHARDS,
  SITEMAP_CACHE_SHARD_SIZE,
  ensureSitemapEntries,
} from "@/lib/sitemap";

export const dynamic = "force-dynamic";

/**
 * Dedicated sharded sitemap for indexable Scholar Synth paper breakdowns
 * (`/synth/papers/sitemap/[id].xml`). Keeps analyzed research pages out of
 * the root `/sitemap.xml` cap as the catalogue scales.
 */
const getAnalyzedPaperShard = unstable_cache(
  async (shard: number) =>
    prisma.literatureWork.findMany({
      where: { isIndexable: true, slug: { not: null } },
      select: { slug: true, enrichedAt: true, createdAt: true },
      orderBy: [{ enrichedAt: "desc" }, { id: "asc" }],
      skip: shard * SITEMAP_CACHE_SHARD_SIZE,
      take: SITEMAP_CACHE_SHARD_SIZE,
    }),
  ["synth-papers-sitemap-shard"],
  { revalidate: 86400 },
);

export async function generateSitemaps() {
  return Array.from({ length: PAPER_SITEMAP_SHARDS }, (_, id) => ({ id }));
}

export default async function sitemap({
  id,
}: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const shard = Number(await id);
  if (!Number.isInteger(shard) || shard < 0) return [];

  const works = await getAnalyzedPaperShard(shard);
  return ensureSitemapEntries(
    works
      .filter((w): w is typeof w & { slug: string } => Boolean(w.slug))
      .map((work) => ({
        url: `${SITE_URL}/synth/papers/${work.slug}`,
        lastModified: work.enrichedAt ?? work.createdAt,
      })),
    "/synth/papers",
  );
}
