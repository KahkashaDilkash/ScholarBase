import { reportError } from "@/lib/report-error";

/**
 * "Similar questions" for a question detail page.
 *
 * The semantic lookup is the primary source, but a question created before the
 * embedding worker/backfill reached it has no vector, so the HNSW query returns
 * nothing. In that case fall back to the same indexed exam list the Question
 * Bank uses (paper first, then unit, then subject) so the section is populated
 * instead of silently disappearing. Fallback rows carry `similarity: 0` because
 * they are not vector matches.
 */
import {
  DEFAULT_RELATED_LIMIT,
  getRelatedContent,
  questionSummary,
  type RelatedContentItem,
} from "@/lib/semantic/related";
import { loadContentPage } from "@/lib/tri-split/modules/registry";

type RelatedQuestionSource = {
  id: string;
  subject: { slug: string };
  unit?: { slug: string } | null;
  paper?: { slug: string } | null;
};

type ExamQuestionRow = {
  id: string;
  slug: string;
  stem: string;
  topic?: string | null;
  author?: {
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
  } | null;
  paper?: { title: string } | null;
};

export async function getRelatedExamQuestions(
  source: RelatedQuestionSource,
  limit = DEFAULT_RELATED_LIMIT,
): Promise<RelatedContentItem[]> {
  const semantic = await getRelatedContent("EXAM_QUESTION", source.id, limit);
  if (semantic.length > 0) return semantic;

  const scope = source.paper?.slug
    ? { paperSlug: source.paper.slug }
    : source.unit?.slug
      ? { unitSlug: source.unit.slug }
      : { subjectSlug: source.subject.slug };

  try {
    // One extra row so filtering the current question out still fills `limit`.
    const rows = (await loadContentPage("EXAM_QUESTION", {
      ...scope,
      pageSize: limit + 1,
    })) as unknown as ExamQuestionRow[];

    return rows
      .filter((row) => row.id !== source.id)
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        href: `/learn/questions/${row.slug}`,
        title: questionSummary(row.stem) || "Practice question",
        subtitle: row.topic ?? row.paper?.title ?? undefined,
        avatarUrl: row.author?.avatarUrl ?? null,
        authorName: row.author?.name ?? undefined,
        authorHandle: row.author?.handle ?? undefined,
        richTitle: true,
        similarity: 0,
      }));
  } catch (error) {
    // Recommendations are additive: never take down the detail page.
    reportError("[related-exam-questions] fallback lookup failed", error);
    return [];
  }
}
