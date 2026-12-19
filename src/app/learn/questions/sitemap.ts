import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";

import prisma from "@/lib/db";
import {
  EXAM_QUESTION_SITEMAP_SHARDS,
  SITEMAP_CACHE_SHARD_SIZE,
  contentEntries,
  ensureSitemapEntries,
} from "@/lib/sitemap";

export const dynamic = "force-dynamic";

/**
 * Dedicated sharded sitemap for indexable exam questions
 * (`/learn/questions/sitemap/[id].xml`).
 *
 * The root `/sitemap.xml` shares its 50k budget with every other module, and
 * the question bank is expected to grow into the thousands and beyond. Only
 * rows that pass the same `isIndexable` gate as the detail page's robots tag
 * are listed, so thin MCQs never enter a sitemap.
 *
 * `tags: ["sitemap-content"]` is what the exam create/update/delete actions
 * revalidate, so a new question does not wait out the 24-hour TTL.
 */
const getQuestionShard = unstable_cache(
  async (shard: number) =>
    prisma.examQuestion.findMany({
      where: { isDeleted: false, isIndexable: true },
      select: { slug: true, createdAt: true, editedAt: true },
      orderBy: { id: "asc" },
      skip: shard * SITEMAP_CACHE_SHARD_SIZE,
      take: SITEMAP_CACHE_SHARD_SIZE,
    }),
  ["exam-question-sitemap-shard"],
  { revalidate: 86400, tags: ["sitemap-content"] },
);

export async function generateSitemaps() {
  return Array.from({ length: EXAM_QUESTION_SITEMAP_SHARDS }, (_, id) => ({
    id,
  }));
}

export default async function sitemap({
  id,
}: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const shard = Number(await id);
  if (!Number.isInteger(shard) || shard < 0) return [];

  const questions = await getQuestionShard(shard);
  return ensureSitemapEntries(
    contentEntries(
      questions,
      (question) => `/learn/questions/${question.slug}`,
    ),
    "/learn",
  );
}
