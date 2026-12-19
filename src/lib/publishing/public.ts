import "server-only";

import { cache } from "react";

import type { Prisma, ReviewModel } from "@prisma/client";

import prisma from "@/lib/db";
import { getCurrentUser, isUserAdmin } from "@/lib/auth";
import { createCachedValue } from "@/lib/tri-split/cache";
import {
  buildAuthorList,
  formatPageRange,
  type CitationArticle,
  type CitationAuthor,
  type CitationVenue,
} from "@/lib/publishing/citations";
import {
  countIssues,
  groupIssueArticles,
  type IssueGroupOf,
} from "@/lib/publishing/issues";
import {
  computeVenueEditorialMetrics,
  type VenueEditorialMetrics,
} from "@/lib/publishing/review-metrics";
import { editionTermLabel } from "@/lib/publishing/editions";

/**
 * Public, read-only projections for a venue and its published papers.
 *
 * Every query here is viewer-agnostic except `getVenuePage`, which only falls
 * back to a viewer check when the venue is *unpublished* — that is the editor
 * preview path, and it is the one place a caller's identity affects the result.
 *
 * Only `PUBLISHED` manuscripts are ever exposed. A row that merely passed
 * review has no public page, so status is part of the query, not a filter
 * applied later in a component.
 */

export type VenueType = "JOURNAL" | "CONFERENCE";

const VENUE_SELECT = {
  id: true,
  slug: true,
  name: true,
  type: true,
  coverImageUrl: true,
  publisherName: true,
  publisherLocation: true,
  country: true,
  language: true,
  subjectArea: true,
  medium: true,
  startYear: true,
  issn: true,
  eissn: true,
  frequency: true,
  contactEmail: true,
  launchedAt: true,
  isPublished: true,
  isDemo: true,
  aimsAndScope: true,
  authorGuidelines: true,
  peerReviewPolicy: true,
  ethicsPolicy: true,
  editorName: true,
  editorAffiliation: true,
  editorOrcid: true,
  reviewModel: true,
  licenseUrl: true,
  emailSignature: true,
  createdAt: true,
  board: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      name: true,
      roleTitle: true,
      affiliation: true,
      country: true,
      orcid: true,
    },
  },
} satisfies Prisma.VenueSelect;

export type PublicVenue = {
  id: string;
  slug: string;
  name: string;
  type: VenueType;
  coverImageUrl: string | null;
  publisherName: string;
  publisherLocation: string | null;
  country: string | null;
  language: string | null;
  subjectArea: string | null;
  medium: string | null;
  startYear: number | null;
  issn: string | null;
  eissn: string | null;
  frequency: string | null;
  contactEmail: string | null;
  launchedAt: Date | null;
  isPublished: boolean;
  isDemo: boolean;
  aimsAndScope: string | null;
  authorGuidelines: string | null;
  peerReviewPolicy: string | null;
  ethicsPolicy: string | null;
  editorName: string | null;
  editorAffiliation: string | null;
  editorOrcid: string | null;
  reviewModel: ReviewModel;
  licenseUrl: string | null;
  emailSignature?: string | null;
  createdAt: Date;
  board: Array<{
    name: string;
    roleTitle: string;
    affiliation: string | null;
    country: string | null;
    orcid: string | null;
  }>;
};

export type VenuePageResult = {
  venue: PublicVenue;
  /** True when this is an editor/admin preview of an unpublished venue. */
  preview: boolean;
  /** Published and not a demo venue — the only state a crawler may index. */
  indexable: boolean;
};

export type ArticleSummary = {
  id: string;
  title: string;
  abstract: string | null;
  keywords: string | null;
  jelCodes: string | null;
  fundingStatement: string | null;
  dataAvailabilityStatement: string | null;
  ethicsStatement: string | null;
  competingInterests: string | null;
  aiUseStatement: string | null;
  doi: string | null;
  isbn: string | null;
  volume: number | null;
  issue: number | null;
  firstPage: string | null;
  lastPage: string | null;
  pageRange: string | null;
  submittedAt: Date;
  publishedAt: Date | null;
  authors: CitationAuthor[];
  /** File name of the version of record, when one exists. */
  fileName: string | null;
  sizeBytes: number | null;
  viewCount?: number;
  downloadCount?: number;
  publicationNotices: Array<{
    id: string;
    type: string;
    title: string;
    body: string;
    effectiveAt: Date;
  }>;
};

export type PublicConferenceEdition = {
  id: string;
  slug: string;
  year: number;
  term: string | null;
  label: string;
  coverImageUrl: string | null;
  status: string;
  isPublished: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  location: string | null;
  timezone: string | null;
  websiteUrl: string | null;
  submissionDeadline: Date | null;
  cameraReadyAt: Date | null;
  volume: number | null;
  isbn: string | null;
  proceedingsDoi: string | null;
  programItems: Array<{
    id: string;
    type: string;
    title: string;
    description: string | null;
    speakers: string | null;
    track: string | null;
    room: string | null;
    startsAt: Date | null;
    endsAt: Date | null;
    externalUrl: string | null;
  }>;
};

export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
};

export type PublicJournalIssue = {
  id: string;
  volume: number;
  number: number;
  title: string | null;
  description: string | null;
  status: string;
  isPublished: boolean;
  publicationDate: Date | null;
  coverImageUrl: string | null;
  doi: string | null;
  editorialHtml: string | null;
  guestEditors?: string | null;
  cfpOpenAt?: Date | null;
  submissionDeadline?: Date | null;
};

const EDITION_SELECT = {
  id: true,
  slug: true,
  year: true,
  term: true,
  label: true,
  coverImageUrl: true,
  status: true,
  isPublished: true,
  startsAt: true,
  endsAt: true,
  location: true,
  timezone: true,
  websiteUrl: true,
  submissionDeadline: true,
  cameraReadyAt: true,
  volume: true,
  isbn: true,
  proceedingsDoi: true,
  programItems: {
    orderBy: [{ startsAt: "asc" }, { sortOrder: "asc" }],
    select: { id: true, type: true, title: true, description: true, speakers: true, track: true, room: true, startsAt: true, endsAt: true, externalUrl: true },
  },
} satisfies Prisma.ConferenceEditionSelect;

const JOURNAL_ISSUE_SELECT = {
  id: true,
  volume: true,
  number: true,
  title: true,
  description: true,
  status: true,
  isPublished: true,
  publicationDate: true,
  coverImageUrl: true,
  doi: true,
  editorialHtml: true,
  guestEditors: true,
  cfpOpenAt: true,
  submissionDeadline: true,
} satisfies Prisma.JournalIssueSelect;

const ARTICLE_SELECT = {
  id: true,
  title: true,
  abstract: true,
  keywords: true,
  jelCodes: true,
  fundingStatement: true,
  dataAvailabilityStatement: true,
  ethicsStatement: true,
  competingInterests: true,
  aiUseStatement: true,
  doi: true,
  isbn: true,
  volume: true,
  issue: true,
  firstPage: true,
  lastPage: true,
  createdAt: true,
  publishedAt: true,
  viewCount: true,
  downloadCount: true,
  coAuthors: true,
  author: { select: { name: true, orcidUrl: true } },
  files: {
    where: { kind: { in: ["MANUSCRIPT", "CAMERA_READY"] } },
    orderBy: [{ round: "desc" }, { createdAt: "desc" }],
    take: 1,
    select: { fileName: true, sizeBytes: true },
  },
  publicationNotices: {
    orderBy: { effectiveAt: "desc" },
    select: { id: true, type: true, title: true, body: true, effectiveAt: true },
  },
} satisfies Prisma.ManuscriptSelect;

type ArticleRow = {
  id: string;
  title: string;
  abstract: string | null;
  keywords: string | null;
  jelCodes: string | null;
  fundingStatement: string | null;
  dataAvailabilityStatement: string | null;
  ethicsStatement: string | null;
  competingInterests: string | null;
  aiUseStatement: string | null;
  doi: string | null;
  isbn: string | null;
  volume: number | null;
  issue: number | null;
  firstPage: string | null;
  lastPage: string | null;
  createdAt: Date;
  publishedAt: Date | null;
  viewCount: number;
  downloadCount: number;
  coAuthors: unknown;
  author: { name: string | null; orcidUrl: string | null };
  files: Array<{ fileName: string; sizeBytes: number }>;
  publicationNotices: Array<{ id: string; type: string; title: string; body: string; effectiveAt: Date }>;
};

function toArticleSummary(row: ArticleRow): ArticleSummary {
  return {
    id: row.id,
    title: row.title,
    abstract: row.abstract,
    keywords: row.keywords,
    jelCodes: row.jelCodes,
    fundingStatement: row.fundingStatement,
    dataAvailabilityStatement: row.dataAvailabilityStatement,
    ethicsStatement: row.ethicsStatement,
    competingInterests: row.competingInterests,
    aiUseStatement: row.aiUseStatement,
    doi: row.doi,
    isbn: row.isbn,
    volume: row.volume,
    issue: row.issue,
    firstPage: row.firstPage,
    lastPage: row.lastPage,
    pageRange: formatPageRange(row.firstPage, row.lastPage),
    submittedAt: row.createdAt,
    publishedAt: row.publishedAt,
    authors: buildAuthorList(row.author, row.coAuthors),
    fileName: row.files[0]?.fileName ?? null,
    sizeBytes: row.files[0]?.sizeBytes ?? null,
    viewCount: row.viewCount,
    downloadCount: row.downloadCount,
    publicationNotices: row.publicationNotices,
  };
}

/**
 * Resolves a venue for a public page.
 *
 * Published venues are returned without touching auth, so a crawler costs one
 * query. Unpublished and demo venues are the exception: an unpublished venue is
 * visible only to a platform admin or someone holding a seat at that venue, and
 * a demo venue is visible but never indexable. Returning `null` here is the
 * caller's cue to `notFound()`.
 */
export const getVenuePage = cache(async function getVenuePage(
  slug: string,
  type: VenueType,
): Promise<VenuePageResult | null> {
  const venue = await prisma.venue.findFirst({
    where: { slug, type },
    select: VENUE_SELECT,
  });

  if (!venue) return null;

  if (venue.isPublished) {
    return { venue, preview: false, indexable: !venue.isDemo };
  }

  const user = await getCurrentUser();
  if (!user) return null;

  const [admin, role] = await Promise.all([
    isUserAdmin(user.id),
    prisma.editorialRole.findFirst({
      where: { userId: user.id, venueId: venue.id },
      select: { id: true },
    }),
  ]);

  if (!admin && !role) return null;

  return { venue, preview: true, indexable: false };
});

/** Published papers, newest first. Bounded — a venue page is not an export. */
export async function getPublishedArticles(
  venueId: string,
  take = 100,
): Promise<ArticleSummary[]> {
  const rows = await prisma.manuscript.findMany({
    where: { venueId, status: "PUBLISHED" },
    orderBy: [
      { publishedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
      { id: "desc" },
    ],
    take,
    select: ARTICLE_SELECT,
  });

  return rows.map(toArticleSummary);
}

const ARCHIVE_PAGE_SIZE = 50;

export async function getPublishedArticlesPage(
  venueId: string,
  cursor?: string,
): Promise<CursorPage<ArticleSummary>> {
  const rows = await prisma.manuscript.findMany({
    where: { venueId, status: "PUBLISHED" },
    orderBy: [
      { publishedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
      { id: "desc" },
    ],
    take: ARCHIVE_PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: ARTICLE_SELECT,
  });

  const page = rows.slice(0, ARCHIVE_PAGE_SIZE);
  return {
    items: page.map(toArticleSummary),
    nextCursor: rows.length > ARCHIVE_PAGE_SIZE
      ? page[page.length - 1]?.id ?? null
      : null,
  };
}

const EDITION_PAGE_SIZE = 24;

export async function getConferenceEditionsPage(
  venueId: string,
  includeUnpublished = false,
  cursor?: string,
): Promise<CursorPage<PublicConferenceEdition>> {
  const rows = await prisma.conferenceEdition.findMany({
    where: { venueId, ...(includeUnpublished ? {} : { isPublished: true }) },
    orderBy: [{ year: "desc" }, { term: "desc" }, { id: "desc" }],
    take: EDITION_PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: EDITION_SELECT,
  });
  const page = rows.slice(0, EDITION_PAGE_SIZE);
  return {
    items: page,
    nextCursor: rows.length > EDITION_PAGE_SIZE
      ? page[page.length - 1]?.id ?? null
      : null,
  };
}

export const getConferenceEditionPage = cache(async function getConferenceEditionPage(
  slug: string,
  editionSlug: string,
): Promise<{ result: VenuePageResult; edition: PublicConferenceEdition; articles: ArticleSummary[] } | null> {
  const result = await getVenuePage(slug, "CONFERENCE");
  if (!result) return null;

  const edition = await prisma.conferenceEdition.findFirst({
    where: {
      slug: editionSlug,
      venueId: result.venue.id,
      ...(result.preview ? {} : { isPublished: true }),
    },
    select: EDITION_SELECT,
  });
  if (!edition) return null;

  const rows = await prisma.manuscript.findMany({
    where: { editionId: edition.id, status: "PUBLISHED" },
    orderBy: [{ firstPage: "asc" }, { publishedAt: "asc" }],
    take: 500,
    select: ARTICLE_SELECT,
  });
  return { result, edition, articles: rows.map(toArticleSummary) };
});

export function conferenceEditionLabel(edition: Pick<PublicConferenceEdition, "label" | "year" | "term">): string {
  return edition.label || `${edition.year} ${editionTermLabel(edition.term)}`;
}

export const getJournalIssuePage = cache(async function getJournalIssuePage(
  slug: string,
  volume: number,
  number: number,
): Promise<{ result: VenuePageResult; issue: PublicJournalIssue; articles: ArticleSummary[] } | null> {
  const result = await getVenuePage(slug, "JOURNAL");
  if (!result) return null;
  const issue = await prisma.journalIssue.findFirst({
    where: { venueId: result.venue.id, volume, number, ...(result.preview ? {} : { isPublished: true }) },
    select: JOURNAL_ISSUE_SELECT,
  });
  if (!issue) return null;
  const rows = await prisma.manuscript.findMany({
    where: { journalIssueId: issue.id, status: "PUBLISHED" },
    orderBy: [{ firstPage: "asc" }, { publishedAt: "asc" }],
    take: 500,
    select: ARTICLE_SELECT,
  });
  return { result, issue, articles: rows.map(toArticleSummary) };
});

/** One published paper, scoped to the venue in the URL. */
export const getPublishedArticle = cache(async function getPublishedArticle(
  venueId: string,
  id: string,
): Promise<ArticleSummary | null> {
  const row = await prisma.manuscript.findFirst({
    where: { id, venueId, status: "PUBLISHED" },
    select: ARTICLE_SELECT,
  });

  return row ? toArticleSummary(row) : null;
});

export type IssueGroup = IssueGroupOf<ArticleSummary>;

/** Volume/issue grouping. The rules live in `issues.ts` so they are testable. */
export function groupIntoIssues(
  articles: readonly ArticleSummary[],
): IssueGroup[] {
  return groupIssueArticles(articles);
}

export const issueStats = countIssues<ArticleSummary>;

type VenueCursor = {
  launchedAt: string | null;
  name: string;
  slug: string;
};

function decodeVenueCursor(value: string | undefined): VenueCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<VenueCursor>;
    if (
      typeof parsed.name !== "string" ||
      typeof parsed.slug !== "string" ||
      (parsed.launchedAt !== null && typeof parsed.launchedAt !== "string")
    ) return null;
    return { launchedAt: parsed.launchedAt ?? null, name: parsed.name, slug: parsed.slug };
  } catch {
    return null;
  }
}

function encodeVenueCursor(venue: { launchedAt: Date | null; name: string; slug: string }): string {
  return Buffer.from(JSON.stringify({
    launchedAt: venue.launchedAt?.toISOString() ?? null,
    name: venue.name,
    slug: venue.slug,
  })).toString("base64url");
}

/** Published, non-demo venues for the directory pages. */
export async function getPublishedVenues(
  type: VenueType,
  cursor?: string,
  searchQuery?: string,
): Promise<CursorPage<{
    slug: string;
    name: string;
    coverImageUrl: string | null;
    publisherName: string;
    publisherLocation: string | null;
    country: string | null;
    language: string | null;
    subjectArea: string | null;
    medium: string | null;
    startYear: number | null;
    aimsAndScope: string | null;
    issn: string | null;
    eissn: string | null;
    frequency: string | null;
    editorName: string | null;
    launchedAt: Date | null;
    reviewModel: ReviewModel;
    _count: { manuscripts: number };
  }>> {
  const normalizedQuery = searchQuery?.trim();
  const andFilters: Prisma.VenueWhereInput[] = [];
  if (normalizedQuery) {
    andFilters.push({
      OR: [
        { name: { contains: normalizedQuery, mode: "insensitive" } },
        { subjectArea: { contains: normalizedQuery, mode: "insensitive" } },
        { aimsAndScope: { contains: normalizedQuery, mode: "insensitive" } },
        { editorName: { contains: normalizedQuery, mode: "insensitive" } },
        { issn: { contains: normalizedQuery, mode: "insensitive" } },
        { eissn: { contains: normalizedQuery, mode: "insensitive" } },
      ],
    });
  }
  const after = decodeVenueCursor(cursor);
  if (after) {
    const sameDate = after.launchedAt ? new Date(after.launchedAt) : null;
    andFilters.push({
      OR: sameDate
        ? [
            { launchedAt: { lt: sameDate } },
            { launchedAt: sameDate, name: { gt: after.name } },
            { launchedAt: sameDate, name: after.name, slug: { gt: after.slug } },
            { launchedAt: null },
          ]
        : [
            { launchedAt: null, name: { gt: after.name } },
            { launchedAt: null, name: after.name, slug: { gt: after.slug } },
          ],
    });
  }
  const where: Prisma.VenueWhereInput = {
    type,
    isPublished: true,
    isDemo: false,
    ...(andFilters.length > 0 ? { AND: andFilters } : {}),
  };

  const rows = await prisma.venue.findMany({
    where,
    orderBy: [{ launchedAt: "desc" }, { name: "asc" }, { slug: "asc" }],
    take: 25 + 1,
    select: {
      slug: true,
      name: true,
      coverImageUrl: true,
      publisherName: true,
      publisherLocation: true,
      country: true,
      language: true,
      subjectArea: true,
      medium: true,
      startYear: true,
      aimsAndScope: true,
      issn: true,
      eissn: true,
      frequency: true,
      editorName: true,
      launchedAt: true,
      reviewModel: true,
      // One indexed count per venue for a directory of a handful of rows. The
      // alternative (per-row `_count` on manuscripts) is the same query.
      _count: { select: { manuscripts: { where: { status: "PUBLISHED" } } } },
    },
  });
  const page = rows.slice(0, 25);
  return {
    items: page,
    nextCursor: rows.length > 25 && page[page.length - 1]
      ? encodeVenueCursor(page[page.length - 1])
      : null,
  };
}

/** Article summary → the shape citation builders and metadata consume. */
export function toCitationArticle(article: ArticleSummary): CitationArticle {
  return {
    id: article.id,
    title: article.title,
    abstract: article.abstract,
    keywords: article.keywords,
    jelCodes: article.jelCodes,
    doi: article.doi,
    volume: article.volume,
    issue: article.issue,
    firstPage: article.firstPage,
    lastPage: article.lastPage,
    publishedAt: article.publishedAt,
    isbn: article.isbn,
    authors: article.authors,
  };
}

export function toCitationVenue(venue: PublicVenue): CitationVenue {
  return {
    slug: venue.slug,
    name: venue.name,
    type: venue.type,
    issn: venue.issn,
    eissn: venue.eissn,
    publisherName: venue.publisherName,
  };
}

/**
 * One published paper plus its venue, for the citation and PDF endpoints.
 *
 * The venue must itself be published: an article cannot be reachable while the
 * journal that published it is hidden. `isDemo` is allowed through — a demo
 * venue is live for testing but is never indexed.
 */
export async function getPublishedArticleWithVenue(id: string): Promise<{
  venue: PublicVenue;
  article: ArticleSummary;
} | null> {
  const row = await prisma.manuscript.findFirst({
    where: { id, status: "PUBLISHED", venue: { isPublished: true } },
    select: {
      ...ARTICLE_SELECT,
      venue: { select: VENUE_SELECT },
    },
  });

  if (!row) return null;

  const { venue, ...article } = row;
  return { venue, article: toArticleSummary(article) };
}

/** The stored object path for a published paper's version of record. */
export async function getPublishedPdfPath(id: string): Promise<string | null> {
  const row = await prisma.manuscript.findFirst({
    where: { id, status: "PUBLISHED", venue: { isPublished: true } },
    select: {
      files: {
        where: { kind: { in: ["MANUSCRIPT", "CAMERA_READY"] } },
        orderBy: [{ round: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { filePath: true },
      },
    },
  });

  return row?.files[0]?.filePath ?? null;
}

/**
 * Increments materialized public article view counter without bumping
 * `updatedAt`, so OAI-PMH harvesters never re-fetch unchanged articles.
 */
export async function recordArticleView(id: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Manuscript" AS m
    SET "viewCount" = m."viewCount" + 1
    FROM "Venue" AS v
    WHERE m."id" = ${id}
      AND m."status" = 'PUBLISHED'
      AND v."id" = m."venueId"
      AND v."isPublished" = true
      AND v."isDemo" = false
  `.catch(() => {});
}

/**
 * Increments materialized PDF download counter for published non-demo papers
 * without bumping `updatedAt`.
 */
export async function recordArticleDownload(id: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Manuscript" AS m
    SET "downloadCount" = m."downloadCount" + 1
    FROM "Venue" AS v
    WHERE m."id" = ${id}
      AND m."status" = 'PUBLISHED'
      AND v."id" = m."venueId"
      AND v."isPublished" = true
      AND v."isDemo" = false
  `.catch(() => {});
}

export const listOaiSets = createCachedValue(
  "oai-sets",
  async (): Promise<Array<{ id: string; slug: string; name: string; type: VenueType }>> =>
    prisma.venue.findMany({
      where: { isPublished: true, isDemo: false },
      orderBy: [{ type: "asc" }, { name: "asc" }],
      take: 500,
      select: { id: true, slug: true, name: true, type: true },
    }),
);

export async function getOaiArticleRecord(
  articleId: string,
): Promise<{ venue: PublicVenue; article: ArticleSummary; updatedAt: Date } | null> {
  const row = await prisma.manuscript.findFirst({
    where: { id: articleId, status: "PUBLISHED", venue: { isPublished: true, isDemo: false } },
    select: {
      ...ARTICLE_SELECT,
      updatedAt: true,
      venue: { select: VENUE_SELECT },
    },
  });
  if (!row) return null;
  const { venue, updatedAt, ...article } = row;
  return { venue, updatedAt, article: toArticleSummary(article) };
}

export async function listOaiArticleRecords(options: {
  venueSlug?: string;
  venueType?: VenueType;
  from?: Date;
  until?: Date;
  offset: number;
  limit: number;
}): Promise<{
  total: number;
  items: Array<{ venue: PublicVenue; article: ArticleSummary; updatedAt: Date }>;
}> {
  const where: Prisma.ManuscriptWhereInput = {
    status: "PUBLISHED",
    venue: {
      isPublished: true,
      isDemo: false,
      ...(options.venueType ? { type: options.venueType } : {}),
      ...(options.venueSlug ? { slug: options.venueSlug } : {}),
    },
    ...(options.from || options.until
      ? {
          updatedAt: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.until ? { lte: options.until } : {}),
          },
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.manuscript.count({ where }),
    prisma.manuscript.findMany({
      where,
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      skip: options.offset,
      take: options.limit,
      select: {
        ...ARTICLE_SELECT,
        updatedAt: true,
        venue: { select: VENUE_SELECT },
      },
    }),
  ]);

  return {
    total,
    items: rows.map(({ venue, updatedAt, ...article }) => ({
      venue,
      updatedAt,
      article: toArticleSummary(article),
    })),
  };
}

export const getVenueEditorialMetrics = createCachedValue(
  "venue-editorial-metrics",
  async (venueId: string): Promise<VenueEditorialMetrics> => {
    const samples = await prisma.manuscript.findMany({
      where: {
        venueId,
        status: {
          in: [
            "REVISION_REQUIRED",
            "ACCEPTED_JOURNAL",
            "ACCEPTED_PROCEDINGS",
            "PUBLISHED",
            "REJECTED",
            "DESK_REJECTED",
          ],
        },
      },
      select: {
        status: true,
        createdAt: true,
        updatedAt: true,
        publishedAt: true,
      },
    });
    return computeVenueEditorialMetrics(samples);
  },
);

export async function getOpenSpecialIssues(
  venueId: string,
  preview = false,
): Promise<PublicJournalIssue[]> {
  return prisma.journalIssue.findMany({
    where: {
      venueId,
      status: "OPEN",
      ...(preview ? {} : { isPublished: true }),
    },
    orderBy: [{ volume: "desc" }, { number: "desc" }],
    take: 24,
    select: JOURNAL_ISSUE_SELECT,
  });
}
