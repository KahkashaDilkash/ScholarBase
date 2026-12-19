import { reportError } from "@/lib/report-error";

/**
 * Same-type "related" lookups for detail pages.
 *
 * One HNSW query per page returns the nearest embedded rows of the same entity
 * type, then one primary-key query hydrates them for rendering. Search never
 * calls this module; the list search bars stay on trigram + tsvector indexes.
 *
 * The source vector is a scalar subquery for the same reason as `matching.ts`:
 * pgvector only uses the partial HNSW index when the distance operand is an
 * InitPlan. Keep the repeated subquery when editing.
 */
import { Prisma } from "@prisma/client";

import prisma from "@/lib/db";
import { stripHtmlTags } from "@/lib/html";
import { examHref } from "@/lib/exams/routes";
import { createCachedValue } from "@/lib/tri-split/cache";

import { clampMatchLimit, type SemanticMatch } from "./matching";
import { EMBEDDING_TABLES, type EmbeddingEntityType } from "./text";

export const DEFAULT_RELATED_LIMIT = 5;

export type RelatedContentItem = {
  id: string;
  href: string;
  title: string;
  subtitle?: string;
  avatarUrl?: string | null;
  imageUrl?: string | null;
  authorName?: string;
  authorHandle?: string;
  /**
   * Scholar-only summary shown on the right of the row. Read from the same
   * hydration query (materialized user counters), never a second query.
   */
  stats?: {
    followers: number;
    following: number;
    reputation: number;
  };
  similarity: number;
  /**
   * `title` carries inline markdown/LaTeX and must be rendered as rich text
   * (exam question stems) rather than as a literal string.
   */
  richTitle?: boolean;
};

type HydratedItem = Omit<RelatedContentItem, "id" | "similarity">;

function tableReference(entityType: EmbeddingEntityType) {
  return Prisma.raw(`"${EMBEDDING_TABLES[entityType]}"`);
}

/**
 * Extra public-visibility predicates that are not shared by every table.
 * Contribution is the only module whose list is gated on a moderation status;
 * everything else is public once `isDeleted` is false.
 */
const RELATED_FILTERS: Partial<Record<EmbeddingEntityType, Prisma.Sql>> = {
  CONTRIBUTION: Prisma.raw(`AND candidate."status" = 'APPROVED'`),
};

function excerpt(value: string, max = 96): string {
  const text = stripHtmlTags(value).replace(/\s+/g, " ").trim();

  if (text.length <= max) {
    return text;
  }

  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Readable one-line summary of an exam question stem.
 *
 * Table rows are dropped (a truncated table renders as broken markdown),
 * links lose their URL because the whole related row is already an anchor, and
 * emphasis/math delimiters are kept for `InlineMarkdown`. The cut never lands
 * inside `$...$`.
 */
export function questionSummary(stem: string, max = 110): string {
  const text = stripHtmlTags(stem)
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !trimmed.startsWith("|") && !trimmed.startsWith("```");
    })
    .map((line) =>
      line.replace(/^\s{0,3}(?:#{1,6}|[-*+]|\d+[.)]|>)\s+/, ""),
    )
    .join(" ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();

  if (text.length <= max) return text;

  let cut = text.slice(0, max - 1).trimEnd();
  // Do not truncate in the middle of an inline math span.
  if ((cut.match(/\$/g) ?? []).length % 2 === 1) {
    cut = cut.slice(0, cut.lastIndexOf("$")).trimEnd();
  }
  return `${cut}…`;
}

async function findRelatedMatches(
  entityType: EmbeddingEntityType,
  entityId: string,
  limit: number,
): Promise<SemanticMatch[]> {
  const table = tableReference(entityType);
  const extraFilter = RELATED_FILTERS[entityType] ?? Prisma.empty;

  const rows = await prisma.$queryRaw<
    Array<{ id: string; similarity: number | string }>
  >(Prisma.sql`
    SELECT
      candidate."id",
      (
        1 - (
          candidate."embedding" <=> (
            SELECT "embedding"
            FROM ${table}
            WHERE "id" = ${entityId}
              AND "isDeleted" = false
              AND "embedding" IS NOT NULL
          )
        )
      )::float8 AS "similarity"
    FROM ${table} AS candidate
    WHERE candidate."isDeleted" = false
      AND candidate."embedding" IS NOT NULL
      AND candidate."id" <> ${entityId}
      ${extraFilter}
    ORDER BY candidate."embedding" <=> (
      SELECT "embedding"
      FROM ${table}
      WHERE "id" = ${entityId}
        AND "isDeleted" = false
        AND "embedding" IS NOT NULL
    )
    LIMIT ${limit}
  `);

  return rows.map((row) => ({
    id: row.id,
    similarity: Number(row.similarity),
  }));
}

/**
 * Author fields for a related row. Anonymous content must not leak its author
 * through the sidebar, mirroring the card and detail-page contract; every
 * other module renders the real author.
 */
function relatedAuthor(row: {
  isAnonymous?: boolean;
  author?: {
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
  } | null;
}): Pick<HydratedItem, "avatarUrl" | "authorName" | "authorHandle"> {
  if (row.isAnonymous === true) {
    return {
      avatarUrl: null,
      authorName: "Anonymous Scholar",
      authorHandle: undefined,
    };
  }

  return {
    avatarUrl: row.author?.avatarUrl ?? null,
    authorName: row.author?.name ?? undefined,
    authorHandle: row.author?.handle ?? undefined,
  };
}

function setItem(
  items: Map<string, HydratedItem>,
  id: string,
  href: string,
  title: string,
  opts: {
    subtitle?: string;
    avatarUrl?: string | null;
    imageUrl?: string | null;
    authorName?: string;
    authorHandle?: string;
    stats?: RelatedContentItem["stats"];
    richTitle?: boolean;
  } = {},
) {
  items.set(id, {
    href,
    title,
    subtitle: opts.subtitle,
    avatarUrl: opts.avatarUrl ?? null,
    imageUrl: opts.imageUrl ?? null,
    authorName: opts.authorName,
    authorHandle: opts.authorHandle,
    stats: opts.stats,
    richTitle: opts.richTitle,
  });
}

async function hydrateItems(
  entityType: EmbeddingEntityType,
  ids: string[],
): Promise<Map<string, HydratedItem>> {
  const where = { id: { in: ids } };
  const items = new Map<string, HydratedItem>();

  switch (entityType) {
    case "SCHOLAR": {
      const rows = await prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          handle: true,
          avatarUrl: true,
          followersCount: true,
          followingCount: true,
          reputation: true,
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/scholars/${row.id}`, row.name ?? "Scholar", {
          subtitle: row.handle ? `@${row.handle}` : undefined,
          avatarUrl: row.avatarUrl ?? null,
          authorName: row.name ?? undefined,
          authorHandle: row.handle ?? undefined,
          stats: {
            followers: row.followersCount,
            following: row.followingCount,
            reputation: row.reputation,
          },
        });
      }
      break;
    }

    case "SOCIAL_POST": {
      const rows = await prisma.socialPost.findMany({
        where,
        select: {
          id: true,
          content: true,
          imageUrl: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/feed/${row.id}`, excerpt(row.content) || "Post", {
          subtitle: undefined,
          avatarUrl: row.author?.avatarUrl ?? null,
          imageUrl: row.imageUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "PUBLICATION": {
      const rows = await prisma.publication.findMany({
        where,
        select: {
          id: true,
          title: true,
          authors: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/publications/${row.id}`, row.title, {
          subtitle: excerpt(row.authors, 80),
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "ARTICLE": {
      const rows = await prisma.article.findMany({
        where,
        select: {
          id: true,
          slug: true,
          title: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/blogs/${row.slug}`, row.title, {
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "HELP_POST": {
      const rows = await prisma.helpPost.findMany({
        where,
        select: {
          id: true,
          title: true,
          category: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/help/${row.id}`, row.title, {
          subtitle: row.category,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "CONTRIBUTION": {
      const rows = await prisma.contribution.findMany({
        where,
        select: {
          id: true,
          title: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/contributions/${row.id}`, row.title, {
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "RESEARCH_TOOL": {
      const rows = await prisma.researchTool.findMany({
        where,
        select: {
          id: true,
          name: true,
          use: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/research-tools/${row.id}`, row.name, {
          subtitle: excerpt(row.use, 80),
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "RESEARCH_GRANT": {
      const rows = await prisma.researchGrant.findMany({
        where,
        select: {
          id: true,
          title: true,
          amount: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/grants/${row.id}`, row.title, {
          subtitle: row.amount ?? undefined,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "COURSE": {
      const rows = await prisma.course.findMany({
        where,
        select: {
          id: true,
          title: true,
          provider: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/learn/${row.id}`, row.title, {
          subtitle: row.provider ?? undefined,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "JOURNAL": {
      const rows = await prisma.journal.findMany({
        where,
        select: {
          id: true,
          title: true,
          publisher: true,
          isAnonymous: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/journal-finder/${row.id}`, row.title, {
          subtitle: row.publisher ?? undefined,
          ...relatedAuthor(row),
        });
      }
      break;
    }

    case "EXAM": {
      const rows = await prisma.exam.findMany({
        where,
        select: {
          id: true,
          title: true,
          conductingBody: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, examHref(row.id), row.title, {
          subtitle: row.conductingBody ?? undefined,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "EXAM_QUESTION": {
      const rows = await prisma.examQuestion.findMany({
        where,
        select: {
          id: true,
          slug: true,
          stem: true,
          topic: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
          paper: { select: { title: true } },
        },
      });

      for (const row of rows) {
        setItem(
          items,
          row.id,
          `/learn/questions/${row.slug}`,
          questionSummary(row.stem),
          {
            subtitle: row.topic ?? row.paper?.title ?? undefined,
            avatarUrl: row.author?.avatarUrl ?? null,
            authorName: row.author?.name ?? undefined,
            authorHandle: row.author?.handle ?? undefined,
            richTitle: true,
          },
        );
      }
      break;
    }

    case "RESEARCH_SURVEY": {
      const rows = await prisma.researchSurvey.findMany({
        where,
        select: {
          id: true,
          title: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/surveys/${row.id}`, row.title, {
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "CALL_FOR_PAPER": {
      const rows = await prisma.callForPaper.findMany({
        where,
        select: {
          id: true,
          title: true,
          location: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/call-for-papers/${row.id}`, row.title, {
          subtitle: row.location ?? undefined,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "ADMISSION": {
      const rows = await prisma.admission.findMany({
        where,
        select: {
          id: true,
          university: true,
          department: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/admissions/${row.id}`, row.university, {
          subtitle: row.department ?? undefined,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "ACADEMIC_POSITION": {
      const rows = await prisma.academicPosition.findMany({
        where,
        select: {
          id: true,
          title: true,
          institution: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/academic-positions/${row.id}`, row.title, {
          subtitle: row.institution,
          avatarUrl: row.author?.avatarUrl ?? null,
          authorName: row.author?.name ?? undefined,
          authorHandle: row.author?.handle ?? undefined,
        });
      }
      break;
    }

    case "SUPERVISOR": {
      const rows = await prisma.supervisor.findMany({
        where,
        select: {
          id: true,
          name: true,
          university: true,
          department: true,
          isAnonymous: true,
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(items, row.id, `/supervisor/${row.id}`, row.name, {
          subtitle: `${row.university} · ${row.department}`,
          ...relatedAuthor(row),
        });
      }
      break;
    }

    case "RECOMMENDATION": {
      const rows = await prisma.recommendation.findMany({
        where,
        select: {
          id: true,
          feedback: true,
          supervisorId: true,
          isAnonymous: true,
          supervisor: { select: { name: true } },
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(
          items,
          row.id,
          `/supervisor/${row.supervisorId}`,
          excerpt(row.feedback) || "Recommendation",
          {
            subtitle: row.supervisor.name,
            ...relatedAuthor(row),
          },
        );
      }
      break;
    }

    case "JOURNAL_REVIEW": {
      const rows = await prisma.journalReview.findMany({
        where,
        select: {
          id: true,
          feedback: true,
          journalId: true,
          isAnonymous: true,
          journal: { select: { title: true } },
          author: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        },
      });

      for (const row of rows) {
        setItem(
          items,
          row.id,
          `/journal-finder/${row.journalId}`,
          excerpt(row.feedback) || "Journal review",
          {
            subtitle: row.journal.title,
            ...relatedAuthor(row),
          },
        );
      }
      break;
    }
  }

  return items;
}

const loadRelatedContentCached = createCachedValue(
  "related-content",
  async (
    entityType: EmbeddingEntityType,
    entityId: string,
    limit: number,
  ): Promise<RelatedContentItem[]> => {
    const matches = await findRelatedMatches(entityType, entityId, limit);

    if (matches.length === 0) {
      return [];
    }

    const hydrated = await hydrateItems(
      entityType,
      matches.map((match) => match.id),
    );

    return matches.flatMap((match) => {
      const item = hydrated.get(match.id);

      if (!item) {
        return [];
      }

      return [{ ...item, id: match.id, similarity: match.similarity }];
    });
  },
);

/**
 * Nearest same-type content for a detail page. Returns `[]` when the source
 * has no vector yet (fresh row, worker not run) or nothing is close enough to
 * hydrate. Callers render nothing for an empty list.
 */
export async function getRelatedContent(
  entityType: EmbeddingEntityType,
  entityId: string,
  limit?: number,
): Promise<RelatedContentItem[]> {
  try {
    return await loadRelatedContentCached(
      entityType,
      entityId,
      clampMatchLimit(limit ?? DEFAULT_RELATED_LIMIT),
    );
  } catch (error) {
    // Recommendations are additive: a missing pgvector extension, an
    // unmigrated table, or a transient query failure must not take down the
    // detail page. Errors throw out of `loadRelatedContentCached` so empty
    // fallbacks are never cached; the next request retries.
    reportError(
      `[related-content] ${entityType}:${entityId} lookup failed`,
      error,
    );
    return [];
  }
}
