import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import prisma from "@/lib/db";
import { SITE_URL } from "@/constants/seo";
import {
  capSitemap,
  contentEntries,
  staticEntries,
} from "@/lib/sitemap";
import { examHref } from "@/lib/exams/routes";

// `next build` runs without runtime secrets and the database is unreachable
// there, so the route must never be prerendered. It stays cheap at runtime
// because the queries below are wrapped in a 24-hour `unstable_cache`: a
// crawler gets a freshly serialised XML file, but the database sees at most one
// round of queries per day. (`export const revalidate` would be dead here —
// `force-dynamic` disables route-level caching, so the cache lives on the data.)
export const dynamic = "force-dynamic";

/**
 * One query per content table, all in parallel.
 *
 * `createdAt` + `editedAt` rather than `updatedAt`: the latter moves on counter
 * updates, so it would make every post's `lastmod` change each time someone
 * voted. See `lastModifiedOf` in `@/lib/sitemap`.
 *
 * Soft-deleted rows are excluded everywhere. Contributions additionally require
 * `status: "APPROVED"` — the module's own list applies the same rule, and a
 * pending contribution is not a public page yet.
 */
const getSitemapData = unstable_cache(
  async () =>
    Promise.all([
      prisma.article.findMany({
        where: { published: true, isDeleted: false },
        select: { slug: true, createdAt: true, editedAt: true },
      }),
      prisma.researchTool.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.researchGrant.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.course.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.publication.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.researchSurvey.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.admission.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.academicPosition.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.callForPaper.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.exam.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.helpPost.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.socialPost.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.supervisor.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.contribution.findMany({
        where: { status: "APPROVED", isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      prisma.user.findMany({
        where: { isDeleted: false },
        select: { id: true, createdAt: true, editedAt: true },
      }),
      // Demo venues are seeded for testing the publishing flow and must never
      // be crawled; an unpublished venue has no public pages at all.
      prisma.venue.findMany({
        where: { isPublished: true, isDemo: false },
        select: { slug: true, type: true, createdAt: true, updatedAt: true },
      }),
      prisma.manuscript.findMany({
        where: {
          status: "PUBLISHED",
          venue: { isPublished: true, isDemo: false },
        },
        select: {
          id: true,
          publishedAt: true,
          venue: { select: { slug: true, type: true } },
        },
      }),
      // Exam questions are sharded separately: the question bank alone can
      // outgrow this file's 50k budget. See app/learn/questions/sitemap.ts.
      prisma.examPaper.findMany({
        where: { isPublished: true },
        select: { slug: true, createdAt: true, updatedAt: true },
      }),
    ]),
  ["sitemap-content"],
  { revalidate: 86400 },
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [
    articles,
    researchTools,
    researchGrants,
    courses,
    publications,
    surveys,
    admissions,
    academicPositions,
    events,
    results,
    helpPosts,
    socialPosts,
    supervisors,
    contributions,
    users,
    venues,
    publishedPapers,
    examPapers,
  ] = await getSitemapData();

  const venuePath = (type: "JOURNAL" | "CONFERENCE") =>
    type === "JOURNAL" ? "/sbj" : "/sbc";

  const dynamicRoutes: MetadataRoute.Sitemap = [
    ...contentEntries(articles, (item) => `/blogs/${item.slug}`),
    ...contentEntries(researchTools, (item) => `/research-tools/${item.id}`),
    ...contentEntries(researchGrants, (item) => `/grants/${item.id}`),
    ...contentEntries(courses, (item) => `/courses/${item.id}`),
    ...contentEntries(publications, (item) => `/publications/${item.id}`),
    ...contentEntries(surveys, (item) => `/surveys/${item.id}`),
    ...contentEntries(admissions, (item) => `/admissions/${item.id}`),
    ...contentEntries(
      academicPositions,
      (item) => `/academic-positions/${item.id}`,
    ),
    ...contentEntries(events, (item) => `/call-for-papers/${item.id}`),
    ...contentEntries(results, (item) => examHref(item.id)),
    ...contentEntries(helpPosts, (item) => `/help/${item.id}`),
    ...contentEntries(socialPosts, (item) => `/feed/${item.id}`),
    ...contentEntries(supervisors, (item) => `/supervisor/${item.id}`),
    ...contentEntries(contributions, (item) => `/contributions/${item.id}`),
    ...contentEntries(users, (item) => `/scholars/${item.id}`),
    ...contentEntries(venues, (item) => `${venuePath(item.type)}/${item.slug}`),
    ...examPapers.map((paper) => ({
      url: `${SITE_URL}/learn/papers/${paper.slug}`,
      lastModified: paper.updatedAt,
    })),
    // `publishedAt` is the meaningful `lastmod` for a paper; `updatedAt` would
    // move on every unrelated counter write, which is exactly what
    // `lastModifiedOf` exists to avoid. Mapped by hand for that reason.
    ...publishedPapers.map((paper) => ({
      url: `${SITE_URL}${venuePath(paper.venue.type)}/${paper.venue.slug}/article/${paper.id}`,
      lastModified: paper.publishedAt ?? undefined,
    })),
  ];

  return capSitemap([...staticEntries(), ...dynamicRoutes]);
}
