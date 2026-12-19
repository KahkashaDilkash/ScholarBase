import type { Prisma } from "@prisma/client";
import prisma from "@/lib/db";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import type { FilterValues } from "@/lib/list-filters/types";
import { andWhereClauses, buildFilterWhere } from "@/lib/list-filters/where";
import { createCachedValue } from "@/lib/tri-split/cache";
import { searchOpenAlexPapers } from "./openalex";
import type { PaperCandidate } from "./types";

export const JOURNAL_CONTEXT_SELECT = {
  id: true,
  title: true,
  issn: true,
  publisher: true,
  openAlexId: true,
  abdcRanking: true,
  scopusQuartile: true,
  scopusIndexStatus: true,
  sjrQuartile: true,
  wosIndex: true,
  jcrImpactFactor: true,
  jcrQuartile: true,
  openAccess: true,
  openAlexDoajListed: true,
} as const satisfies Prisma.JournalSelect;

export type JournalHubContext = Prisma.JournalGetPayload<{
  select: typeof JOURNAL_CONTEXT_SELECT;
}>;

export const ANALYZED_PAPER_CARD_SELECT = {
  id: true,
  openAlexId: true,
  slug: true,
  title: true,
  authorsJson: true,
  publicationYear: true,
  journalName: true,
  journalId: true,
  doi: true,
  oaPdfUrl: true,
  citationCount: true,
  enrichedAt: true,
  abdcSnapshot: true,
  scopusSnapshot: true,
  wosSnapshot: true,
  jcrIfSnapshot: true,
  structuredSummary: true,
  journal: {
    select: JOURNAL_CONTEXT_SELECT,
  },
} as const satisfies Prisma.LiteratureWorkSelect;

export type AnalyzedPaperCard = Prisma.LiteratureWorkGetPayload<{
  select: typeof ANALYZED_PAPER_CARD_SELECT;
}>;

export function buildIndexablePapersWhere({
  query,
  filters,
  journalId,
}: {
  query?: string;
  filters?: FilterValues;
  journalId?: string;
}): Prisma.LiteratureWorkWhereInput {
  const cleanQuery = query?.trim().slice(0, 120) ?? "";
  const journalSpecWhere = filters
    ? buildFilterWhere(JOURNAL_FILTER_SPEC, filters)
    : {};

  return andWhereClauses(
    { isIndexable: true, slug: { not: null } },
    journalId ? { journalId } : {},
    Object.keys(journalSpecWhere).length > 0 ? { journal: journalSpecWhere } : {},
    cleanQuery
      ? {
          OR: [
            { title: { contains: cleanQuery, mode: "insensitive" } },
            { journalName: { contains: cleanQuery, mode: "insensitive" } },
            { abstract: { contains: cleanQuery, mode: "insensitive" } },
          ],
        }
      : {},
  ) as Prisma.LiteratureWorkWhereInput;
}

export async function listIndexablePapers({
  query,
  filters,
  journalId,
  sort = "recent",
  page = 1,
  pageSize = 20,
}: {
  query?: string;
  filters?: FilterValues;
  journalId?: string;
  sort?: "recent" | "cited";
  page?: number;
  pageSize?: number;
}) {
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(40, Math.max(1, Math.floor(pageSize)));
  const where = buildIndexablePapersWhere({ query, filters, journalId });

  const orderBy: Prisma.LiteratureWorkOrderByWithRelationInput[] =
    sort === "cited"
      ? [{ citationCount: "desc" }, { enrichedAt: "desc" }]
      : [{ enrichedAt: "desc" }, { citationCount: "desc" }];

  const [papers, totalCount] = await Promise.all([
    prisma.literatureWork.findMany({
      where,
      select: ANALYZED_PAPER_CARD_SELECT,
      orderBy,
      skip: (safePage - 1) * safePageSize,
      take: safePageSize,
    }),
    prisma.literatureWork.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));

  return {
    papers,
    totalCount,
    page: Math.min(safePage, totalPages),
    totalPages,
    pageSize: safePageSize,
  };
}

export async function getTopAnalyzedPapersForJournal(
  journalId: string,
  take = 8,
): Promise<AnalyzedPaperCard[]> {
  if (!journalId) return [];
  return prisma.literatureWork.findMany({
    where: {
      isIndexable: true,
      slug: { not: null },
      journalId,
    },
    select: ANALYZED_PAPER_CARD_SELECT,
    orderBy: [{ citationCount: "desc" }, { enrichedAt: "desc" }],
    take,
  });
}

const loadRelatedAnalyzedPapersCached = createCachedValue(
  "synth-related-papers",
  async (
    workId: string,
    journalId: string | null,
    publicationYear: number | null,
    take: number,
  ): Promise<AnalyzedPaperCard[]> => {
    const rows = await prisma.literatureWork.findMany({
      where: {
        id: { not: workId },
        isIndexable: true,
        slug: { not: null },
        ...(journalId || publicationYear
          ? {
              OR: [
                ...(journalId ? [{ journalId }] : []),
                ...(publicationYear
                  ? [{ publicationYear: { gte: publicationYear - 2 } }]
                  : []),
              ],
            }
          : {}),
      },
      select: ANALYZED_PAPER_CARD_SELECT,
      orderBy: [{ citationCount: "desc" }, { enrichedAt: "desc" }],
      take: take * 2,
    });

    // Prefer same-journal papers first for topical clustering, then highest impact.
    const sameJournal = rows.filter((r) => journalId && r.journalId === journalId);
    const others = rows.filter((r) => !journalId || r.journalId !== journalId);
    return [...sameJournal, ...others].slice(0, take);
  },
);

export async function getRelatedAnalyzedPapers({
  workId,
  journalId,
  publicationYear,
  take = 6,
}: {
  workId: string;
  journalId?: string | null;
  publicationYear?: number | null;
  take?: number;
}): Promise<AnalyzedPaperCard[]> {
  const rows = await loadRelatedAnalyzedPapersCached(
    workId,
    journalId ?? null,
    publicationYear ?? null,
    take,
  );
  // `unstable_cache` persists via JSON.stringify, so revive Date fields on hit.
  return rows.map((row) => ({
    ...row,
    enrichedAt: row.enrichedAt ? new Date(row.enrichedAt) : null,
  }));
}

export async function getJournalHubContext(
  journalId: string,
): Promise<JournalHubContext | null> {
  if (!journalId) return null;
  return prisma.journal.findFirst({
    where: { id: journalId, isDeleted: false },
    select: JOURNAL_CONTEXT_SELECT,
  });
}

/**
 * Fetches live OpenAlex works scoped specifically to a journal's OpenAlex
 * source ID when ScholarBase has fewer than 5 analyzed breakdowns stored yet,
 * avoiding an empty-state dead end while keeping crawler indexation unchanged.
 */
export async function getJournalOpenAlexFallbackPapers({
  journal,
  query,
  filters,
  excludeOpenAlexIds = [],
  perPage = 10,
}: {
  journal: JournalHubContext;
  query?: string;
  filters?: FilterValues;
  excludeOpenAlexIds?: readonly (string | null | undefined)[];
  perPage?: number;
}): Promise<PaperCandidate[]> {
  if (!journal.openAlexId) return [];
  const excluded = new Set(
    excludeOpenAlexIds.filter((id): id is string => Boolean(id)),
  );

  try {
    const res = await searchOpenAlexPapers(query ?? "", {
      journalIds: [journal.id],
      journalFilters: filters,
      page: 1,
      perPage,
    });
    return res.results.filter(
      (item) => !item.openAlexId || !excluded.has(item.openAlexId),
    );
  } catch {
    return [];
  }
}
