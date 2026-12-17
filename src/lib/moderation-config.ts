/**
 * Canonical moderation registry.
 *
 * Lives outside the `"use server"` action modules on purpose: a `use server`
 * file may only export async functions, and these maps also need to be
 * importable from tests so their key sets can be cross-checked.
 *
 * Every moderatable content type MUST appear in both `MODEL_MAP` and
 * `AUTHOR_COUNT_FIELD`, because the admin DELETE/RECOVER branches move the
 * author's reputation and materialized counter from these tables. A missing
 * key used to silently skip both (courses and research grants until
 * 2026-09-30); `test/security/admin-moderation-maps` now enforces the key
 * sets stay in lockstep.
 *
 * `SECTION_CONTENT_TYPES` (src/lib/adminConfig.ts) — what the admin UI
 * actually sends — must be a subset of these keys, or `moderateContent`
 * throws "Invalid content type" at click time.
 */

import type { ContentListKey } from "@/lib/tri-split/modules/registry";

/** contentType -> Prisma model name (resolved against the transaction client). */
export const MODEL_MAP: Record<string, { model: string }> = {
  feed: { model: "socialPost" },
  blog: { model: "article" },
  journal: { model: "journal" },
  researchTool: { model: "researchTool" },
  researchGrant: { model: "researchGrant" },
  course: { model: "course" },
  admission: { model: "admission" },
  callForPaper: { model: "callForPaper" },
  academicPosition: { model: "academicPosition" },
  help: { model: "helpPost" },
  exam: { model: "exam" },
  examQuestion: { model: "examQuestion" },
  examQuestionAnswer: { model: "examQuestionAnswer" },
  contribution: { model: "contribution" },
  supervisor: { model: "supervisor" },
  recommendation: { model: "recommendation" },
  survey: { model: "researchSurvey" },
  journalReview: { model: "journalReview" },
  SCHOLAR_PROFILE: { model: "user" },
};

/** Comment contentType -> Prisma comment model name. */
export const COMMENT_MODEL_MAP: Record<string, { model: string }> = {
  socialComment: { model: "socialComment" },
  articleComment: { model: "articleComment" },
  helpComment: { model: "helpPostComment" },
  contributionComment: { model: "contributionComment" },
  researchToolComment: { model: "researchToolComment" },
  researchGrantComment: { model: "researchGrantComment" },
  courseComment: { model: "courseComment" },
  journalComment: { model: "journalComment" },
  journalReviewComment: { model: "journalReviewComment" },
  examComment: { model: "examComment" },
  examQuestionComment: { model: "examQuestionComment" },
  surveyComment: { model: "surveyComment" },
  callForPaperComment: { model: "callForPaperComment" },
  admissionComment: { model: "admissionComment" },
  academicPositionComment: { model: "academicPositionComment" },
  supervisorComment: { model: "supervisorComment" },
  recommendationComment: { model: "recommendationComment" },
};

/**
 * Content types moderated through a dedicated FREEZE-ONLY branch.
 *
 * A group conversation has no `authorId`, no `isDeleted` column and no cached
 * public list, so it cannot use the generic DELETE/RECOVER/counter machinery.
 * It is still a moderation target: reports on a group freeze it read-only and
 * notify its creator. Living in its own registry keeps the generic maps honest
 * (`test/security/admin-moderation-maps` checks the separation) while still
 * letting `SECTION_CONTENT_TYPES` point the admin UI at a real handler.
 */
export const FREEZE_ONLY_CONTENT_TYPES = new Set(["MESSAGES"]);

/**
 * Columns the comment DELETE / RECOVER branches read. Comment tables only carry
 * vote counters (`totalVotes`) — unlike top-level content they have no bookmark
 * counter — so selecting `totalBookmarks` here makes Prisma reject the whole
 * transaction and the admin action 500s. `test/security/admin-moderation-maps`
 * checks every field against `prisma/schema.prisma` to keep this honest.
 */
export const COMMENT_MODERATION_SELECT = {
  id: true,
  isFrozen: true,
  isDeleted: true,
  totalVotes: true,
  authorId: true,
  parentId: true,
} as const;

/**
 * Comment contentType -> the top-level content table + FK linking the comment
 * to it. Used to restore materialized `totalComments` / `totalReplies` counters
 * when a soft-deleted comment is recovered, and to resolve where a comment's
 * moderation notification should link.
 */
export const COMMENT_TOP_LEVEL: Record<string, { model: string; fk: string }> = {
  socialComment: { model: "socialPost", fk: "socialPostId" },
  articleComment: { model: "article", fk: "articleId" },
  helpComment: { model: "helpPost", fk: "helpPostId" },
  contributionComment: { model: "contribution", fk: "contributionId" },
  researchToolComment: { model: "researchTool", fk: "researchToolId" },
  researchGrantComment: { model: "researchGrant", fk: "researchGrantId" },
  courseComment: { model: "course", fk: "courseId" },
  journalComment: { model: "journal", fk: "journalId" },
  journalReviewComment: { model: "journalReview", fk: "journalReviewId" },
  examComment: { model: "exam", fk: "examId" },
  examQuestionComment: { model: "examQuestion", fk: "questionId" },
  surveyComment: { model: "researchSurvey", fk: "surveyId" },
  callForPaperComment: { model: "callForPaper", fk: "callForPaperId" },
  admissionComment: { model: "admission", fk: "admissionId" },
  academicPositionComment: { model: "academicPosition", fk: "academicPositionId" },
  supervisorComment: { model: "supervisor", fk: "supervisorId" },
  recommendationComment: { model: "recommendation", fk: "recommendationId" },
};

/**
 * Content types whose author counter is intentionally NOT incremented while
 * the row is anonymous — and therefore must not be decremented on delete /
 * restored on recover either. Reputation is still reversed for these: it is
 * vote-derived, and anonymous authors still earn votes.
 */
export const ANONYMOUS_CONTENT_TYPES = new Set([
  "recommendation",
  "journalReview",
  "supervisor",
  "journal",
]);

/**
 * Materialized author counter per content type. `null` means the row IS the
 * user, so there is no counter to move.
 */
export const AUTHOR_COUNT_FIELD: Record<string, string | null> = {
  feed: "socialPostCount",
  blog: "articleCount",
  journal: "journalCount",
  researchTool: "researchToolCount",
  researchGrant: "researchGrantCount",
  course: "courseCount",
  admission: "admissionCount",
  callForPaper: "callForPaperCount",
  academicPosition: "academicPositionCount",
  help: "helpPostCount",
  exam: "examCount",
  examQuestion: "examQuestionCount",
  examQuestionAnswer: "examQuestionAnswerCount",
  contribution: "contributionCount",
  supervisor: "supervisorCount",
  recommendation: "recommendationCount",
  survey: "surveyCount",
  journalReview: "journalReviewCount",
  SCHOLAR_PROFILE: null,
};

/**
 * contentType -> the cached list that must be purged after moderation.
 *
 * Moderation writes change `isDeleted` / `isFrozen`, both of which are part of
 * every cached list payload, so leaving the tag alone leaves the change
 * invisible for the full `LIST_REVALIDATE_SECONDS` TTL. Recommendation and
 * journal-review rows live on their parent's detail page, so they purge the
 * parent list (whose `revalidateContent` also purges the author's profile
 * tabs). `SCHOLAR_PROFILE` is the user row itself: pass `contentId`, not the
 * (absent) `authorId`.
 */
export const MODERATION_LIST_KEY: Record<string, ContentListKey> = {
  feed: "FEED",
  blog: "ARTICLE",
  journal: "JOURNAL",
  researchTool: "RESEARCH_TOOL",
  researchGrant: "RESEARCH_GRANT",
  course: "COURSE",
  admission: "ADMISSION",
  callForPaper: "CALL_FOR_PAPER",
  academicPosition: "ACADEMIC_POSITION",
  help: "HELP_POST",
  exam: "EXAM",
  examQuestion: "EXAM_QUESTION",
  examQuestionAnswer: "EXAM_QUESTION",
  contribution: "CONTRIBUTION",
  supervisor: "SUPERVISOR",
  recommendation: "SUPERVISOR",
  survey: "RESEARCH_SURVEY",
  journalReview: "JOURNAL",
  SCHOLAR_PROFILE: "SCHOLAR_DIRECTORY",
};

/**
 * contentType -> `targetType` key consumed by `getNotificationLink`
 * (src/lib/notification-links.ts). Must be a registered target there or the
 * moderation notification renders as a dead link.
 */
export const CONTENT_TARGET_TYPE: Record<string, string> = {
  // Top-level content
  feed: "post",
  blog: "article",
  journal: "journal",
  researchTool: "researchTool",
  researchGrant: "researchGrant",
  course: "course",
  admission: "admission",
  callForPaper: "callForPaper",
  academicPosition: "academicPosition",
  help: "help",
  exam: "exam",
  examQuestion: "examQuestion",
  examQuestionAnswer: "examQuestionAnswer",
  contribution: "contribution",
  supervisor: "supervisor",
  recommendation: "recommendation",
  survey: "survey",
  journalReview: "journalReview",
  SCHOLAR_PROFILE: "profile",
  // Freeze-only group conversations (`FREEZE_ONLY_CONTENT_TYPES`).
  MESSAGES: "conversation",
  // Nested comments -> resource they belong to
  socialComment: "post",
  articleComment: "article",
  helpComment: "help",
  contributionComment: "contribution",
  researchToolComment: "researchTool",
  researchGrantComment: "researchGrant",
  courseComment: "course",
  journalComment: "journal",
  journalReviewComment: "journalReview",
  examComment: "exam",
  examQuestionComment: "examQuestion",
  surveyComment: "survey",
  callForPaperComment: "callForPaper",
  admissionComment: "admission",
  academicPositionComment: "academicPosition",
  supervisorComment: "supervisor",
  recommendationComment: "recommendation",
};

