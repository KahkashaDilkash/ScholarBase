import { NextResponse } from "next/server";

import { SITE_URL } from "@/constants/seo";
import {
  EXAM_QUESTION_SITEMAP_SHARDS,
  JOURNAL_SITEMAP_SHARDS,
  PAPER_SITEMAP_SHARDS,
  examQuestionSitemapUrls,
  journalSitemapUrls,
  paperSitemapUrls,
  sitemapIndexXml,
} from "@/lib/sitemap";

export const dynamic = "force-dynamic";

/**
 * One index for every sitemap file: the root `/sitemap.xml` plus the journal
 * and analyzed-papers shards. Next does not emit an index automatically for
 * `generateSitemaps`, so `robots.ts` points crawlers here instead of at a single shard.
 */
export async function GET() {
  const xml = sitemapIndexXml([
    `${SITE_URL}/sitemap.xml`,
    ...journalSitemapUrls(JOURNAL_SITEMAP_SHARDS),
    ...paperSitemapUrls(PAPER_SITEMAP_SHARDS),
    ...examQuestionSitemapUrls(EXAM_QUESTION_SITEMAP_SHARDS),
  ]);

  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "public, max-age=0, s-maxage=86400",
    },
  });
}
