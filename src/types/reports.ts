/**
 * Shared report-related types used across the reporting UI and server actions.
 *
 * entityType is intentionally coarse-grained ("POST" vs "COMMENT") because
 * the actual Prisma model is resolved from the `module` field on the server
 * side — see MODULE_MODEL_MAP in src/app/actions/reports.ts.
 */

/**
 * Coarse-grained category of entity being reported.
 */
export type ReportEntityType = "POST" | "COMMENT";

/**
 * The module/context from which a report originates.
 * Used for analytics routing and to resolve the correct Prisma delegate
 * inside the submitReport / moderateContent server actions.
 */
export type ReportModule =
  | "SOCIAL_FEED"
  | "SOCIAL_COMMENT"
  | "ARTICLE_PAGE"
  | "ARTICLE_COMMENT"
  | "HELP_COMMENT"
  | "CONTRIBUTION_COMMENT"
  | "RESEARCH_TOOL_COMMENT"
  | "RESEARCH_GRANT_COMMENT"
  | "COURSE_COMMENT"
  | "JOURNAL_COMMENT"
  | "EXAM_COMMENT"
  | "EXAM_QUESTION_COMMENT"
  | "SURVEY_COMMENT"
  | "CALL_FOR_PAPER_COMMENT"
  | "ADMISSION_COMMENT"
  | "ACADEMIC_POSITION_COMMENT"
  | "SUPERVISOR_COMMENT"
  | "RECOMMENDATION_COMMENT"
  | "JOURNAL_REVIEW_COMMENT"
  | "JOURNAL_REVIEW"
  | "RECOMMENDATION"
  | "SUPERVISOR"
  | "SCHOLAR_PROFILE"
  | "JOURNAL"
  | "RESEARCH_TOOL"
  | "RESEARCH_GRANT"
  | "COURSE"
  | "EXAM"
  | "EXAM_QUESTION"
  | "EXAM_QUESTION_ANSWER"
  | "CONTRIBUTION"
  | "HELP_POST"
  | "CALL_FOR_PAPER"
  | "MESSAGES"
  | "ADMISSION"
  | "ACADEMIC_POSITION"
  | "RESEARCH_SURVEY";

/**
 * Who soft-deleted a piece of content. Mirrors the `DeletedByType` Prisma enum
 * so client components can branch without importing the Prisma runtime.
 */
export type DeletedContentReason =
  | "AUTHOR"
  | "ADMIN"
  | "POST_AUTHOR"
  | "PARENT_COMMENT_AUTHOR"
  | null
  | undefined;

/**
 * Lifecycle state of a report row in the database.
 */
export type ReportStatus = "PENDING" | "DISMISSED" | "RESOLVED";

/**
 * Standardised report reasons surfaced to users in the ReportModal.
 */
export type ReportReason =
  | "SPAM"
  | "HARASSMENT"
  | "PLAGIARISM"
  | "MISINFORMATION"
  | "OFF_TOPIC"
  | "COPYRIGHT"
  | "OTHER";

/**
 * The full Report entity as returned from the server.
 */
export interface Report {
  id: string;
  entityId: string;
  entityType: ReportEntityType;
  module: ReportModule;
  /** Structured report category (named for symmetry with Appeal.category). */
  category: ReportReason;
  details: string | null;
  reporterId: string;
  status: ReportStatus;
  createdAt: Date;
}

/**
 * Action types that can be dispatched through the `moderateContent` server
 * action from the AdminActionsDropdown.
 */
export type ModerationAction =
  | "FREEZE"
  | "UNFREEZE"
  | "DELETE"
  | "RECOVER"
  | "DISMISS_REPORTS"
  | "DISMISS_APPEAL";
