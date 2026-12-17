import {
  Article,
  Contribution,
  HelpPost,
  AcademicPosition,
  Journal,
  Admission,
  Publication,
  Recommendation,
  CallForPaper,
  ResearchGrant,
  ResearchSurvey,
  ResearchTool,
  Exam,
  ExamQuestion,
  SocialPost,
  Supervisor,
  Course,
  User,
  ArticleComment,
  SocialComment,
  HelpPostComment,
  ContributionComment,
  ResearchToolComment,
  ResearchGrantComment,
  CourseComment,
  JournalComment,
  ExamComment,
  ExamQuestionComment,
  SurveyComment,
  CallForPaperComment,
  AdmissionComment,
  AcademicPositionComment,
  SupervisorComment,
  RecommendationComment,
  JournalReview,
  JournalReviewComment,
} from '@prisma/client'

export interface FreezableContentModel {
  findUnique: (args: {
    where: { id: string }
    // `authorId` is read so moderation can name the profile whose cached
    // Content tab just changed — the author, never the acting admin.
    // Both values are select *flags*; the return type is the column types.
    select: { isFrozen: true; authorId: true }
  }) => Promise<{ isFrozen: boolean; authorId: string | null } | null>
  update: (args: {
    where: { id: string }
    data: { isFrozen: boolean }
  }) => Promise<unknown>
}

/**
 * Union of all comment models. Comments are soft-deleted (isDeleted toggle,
 * RULE 4) with a REQUIRED authorId — the author relation is always intact.
 */
export type CommentItem =
  | SocialComment
  | ArticleComment
  | HelpPostComment
  | ContributionComment
  | ResearchToolComment
  | ResearchGrantComment
  | CourseComment
  | JournalComment
  | ExamComment
  | ExamQuestionComment
  | SurveyComment
  | CallForPaperComment
  | AdmissionComment
  | AcademicPositionComment
  | SupervisorComment
  | RecommendationComment
  | JournalReviewComment

export type ContentItem =
  | (Article & { author: User })
  | (Recommendation & { author: User })
  | (SocialPost & { author: User })
  | (Publication & { author: User })
  | (Journal & { author: User })
  | (JournalReview & { author: User })
  | (ResearchTool & { author: User })
  | (Admission & { author: User })
  | (CallForPaper & { author: User })
  | (ResearchGrant & { author: User })
  | (Course & { author: User })
  | (AcademicPosition & { author: User })
  | (HelpPost & { author: User })
  | (Exam & { author: User })
  | (ExamQuestion & { author: User })
  | (Contribution & { author: User })
  | (Supervisor & { author: User })
  | (ResearchSurvey & { author: User })
  | (CommentItem & { author: User })

/**
 * Loosely-typed delegate for the comment tables used by the admin
 * "Comments" view. Each comment model is a separate Prisma table, so the
 * delegates are cast to this common shape.
 */
export interface AdminCommentModel {
  findMany: (args: {
    include: { author: true }
    orderBy: { createdAt: 'desc' | 'asc' } | { reportCount: 'desc' | 'asc' }
    take?: number
    skip?: number
    where?: Record<string, unknown>
  }) => Promise<ContentItem[]>
}

/** Paginated envelope returned by admin list actions (10 rows per page). */
export interface AdminPage<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export type AdminContentItem = {
  id: string;
  title?: string | null;
  name?: string | null;
  email?: string | null;
  content?: string | null;
  detailHref?: string;
  isFrozen?: boolean;
  /** Soft-delete flag (RULE 4) — true means the content is tombstoned. */
  isDeleted?: boolean;
  status?: string;
  /** Materialized report counter (RULE 2) used to surface highly reported items. */
  reportCount?: number;
  /** For comment rows: the Prisma model key used to route moderation actions. */
  modelKey?: string;
  /** Pending appeal reason from the owner — null when no active appeal. */
  appealReason?: string | null;
  author?: {
    id: string;
    name: string | null;
    handle?: string | null;
    email: string | null;
  } | null;
  /** Appeals-specific: the underlying content entity ID (not the appeal row ID). */
  entityId?: string;
  /** Appeals-specific: POST or COMMENT. */
  entityType?: string;
  /** Appeals-specific: ReportModule value stored on the appeal row. */
  module?: string;
  /** Appeals-specific: resolved contentType key for moderateContent. */
  contentType?: string;
  /** Appeals-specific: the owner who submitted the appeal. */
  owner?: {
    id: string;
    name: string | null;
    handle?: string | null;
    email: string | null;
  } | null;
  [key: string]: unknown;
}

/** Appeal row shown in the admin Appeals section. */
export type AdminAppealItem = {
  id: string;
  entityId: string;
  entityType: string;
  module: string;
  /** Resolved contentType key for moderateContent (e.g. feed, socialComment). */
  contentType?: string;
  /** Link to the appealed entity's detail page (empty for comments). */
  detailHref?: string;
  status: "PENDING" | "ACTIONED" | "DISMISSED";
  /** Structured appeal category (AppealReason enum). */
  category?: string;
  /** Free-text details (backfilled from the legacy `reason` column). */
  details: string | null;
  ownerId: string;
  owner: { id: string; name: string | null; email: string | null } | null;
  reviewedBy: { id: string; name: string | null } | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  hasActiveAppeal: boolean;
  /** Pending appeal reason (mirrors content rows) — null when reviewed. */
  appealReason?: string | null;
  /** Materialized report count on the appealed entity. */
  reportCount?: number;
  /** Live moderation state of the appealed entity. */
  entityStatus?: "ACTIVE" | "FROZEN" | "DELETED";
};

export type InstitutionDomainRequestItem = {
  id: string;
  domain: string;
  institutionName: string;
  requesterEmail: string;
  confirmationEmail: string;
  website: string | null;
  details: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNote: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type InstitutionDomainItem = {
  id: string;
  domain: string;
  name: string;
  isActive: boolean;
  approvedById: string;
  approvedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

/** A single Report row joined with the reporter's profile, surfaced in the
 *  admin inspection drawer so moderators see WHO reported what and WHY. */
export type ReportWithReporter = {
  id: string;
  entityId: string;
  entityType: string;
  module: string;
  category: string;
  details: string | null;
  status: "PENDING" | "DISMISSED" | "RESOLVED";
  createdAt: Date;
  reporter: {
    id: string;
    name: string | null;
    email: string | null;
  } | null;
  /** MESSAGES only: the reported group's current moderation state, so the
   *  reports panel can render freeze/unfreeze without a per-row query. */
  entityTitle?: string | null;
  entityIsFrozen?: boolean;
  entityHasActiveAppeal?: boolean;
};

/** One page of reports for the admin inspection drawer (cursor pagination). */
export type ReportsPage = {
  reports: ReportWithReporter[];
  /** Cursor for the next page — `null` when no more pages exist. */
  nextCursor: string | null;
};

/** Scholar Shield surfaces shown as the two admin tabs. */
export type AdminShieldTool = "DETECTOR" | "REWRITER";

/** One Scholar Shield use row: the cuid doubles as the PDF report ID. */
export type AdminShieldUsageItem = {
  id: string;
  tool: AdminShieldTool;
  /** Engine that produced the result, e.g. `on-device/tmr-raid` or `groq/...`. */
  model: string;
  overallScore: number | null;
  neuralScore: number | null;
  cadenceScore: number | null;
  createdAt: Date;
  user: {
    id: string;
    name: string | null;
    handle: string | null;
    email: string | null;
  } | null;
};

/** Shared total + trailing-7-day shape for admin usage summaries. */
export type AdminUsageSummary = {
  total: number;
  last7Days: number;
};

/** Per-tool usage totals for the summary cards. */
export type AdminShieldToolSummary = AdminUsageSummary;

export type AdminShieldSummary = {
  detector: AdminShieldToolSummary;
  rewriter: AdminShieldToolSummary;
  total: number;
};

/** Scholar Synth usage totals for one window (today or trailing 7 days). */
export type AdminSynthWindowSummary = {
  extractions: number;
  syntheses: number;
  scholars: number;
};

export type AdminSynthSummary = {
  today: AdminSynthWindowSummary;
  last7Days: AdminSynthWindowSummary;
};

/** One scholar's daily Synth quota row. */
export type AdminSynthUsageItem = {
  id: string;
  dateKey: string;
  extractionsCount: number;
  synthesesCount: number;
  updatedAt: Date;
  user: {
    id: string;
    name: string | null;
    handle: string | null;
    email: string | null;
  } | null;
};

/** NetnoKit runs shown as the two admin tabs. */
export type AdminNetnoKitKind = "COLLECT" | "EXPORT";

/** One NetnoKit collect/export run. */
export type AdminNetnoKitUsageItem = {
  id: string;
  kind: AdminNetnoKitKind;
  platform: string | null;
  provider: string | null;
  commentCount: number;
  createdAt: Date;
  user: {
    id: string;
    name: string | null;
    handle: string | null;
    email: string | null;
  } | null;
};

/** Per-kind NetnoKit usage totals for the summary cards. */
export type AdminNetnoKitSummary = {
  collect: AdminUsageSummary;
  export: AdminUsageSummary;
  total: number;
};

export interface ContentModel {
  findMany: (args: {
    include: { author: true }
    orderBy: { createdAt: "desc" | "asc" } | { reportCount: "desc" | "asc" }
    take?: number
    skip?: number
    where?: Record<string, unknown>
  }) => Promise<ContentItem[]>
}

export interface ContentMap {
  [key: string]: {
    model: ContentModel
    detailHref: (item: ContentItem) => string
  }
}
