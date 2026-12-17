"use server";

import { reportError } from "@/lib/report-error";

import prisma from "@/lib/db";
import { requireCurrentUser, isUserAdmin } from "@/lib/auth";
import { notifyUserById } from "@/lib/notifications";
import { sendInstitutionDomainDecisionEmail } from "@/lib/email";
import { revalidateContent } from "@/lib/tri-split/modules/registry";
import { invalidateApprovedDomainsCache } from "@/lib/email-domain-allowlist";
import {
  COMMENT_TOP_LEVEL,
  MODERATION_LIST_KEY,
} from "@/lib/moderation-config";

import {
  AdminCommentModel,
  AdminContentItem,
  AdminPage,
  AdminAppealItem,
  InstitutionDomainRequestItem,
  InstitutionDomainItem,
  FreezableContentModel,
  ContentMap,
  ReportWithReporter,
  ReportsPage,
  AdminShieldSummary,
  AdminShieldTool,
  AdminShieldUsageItem,
  AdminSynthSummary,
  AdminSynthUsageItem,
  AdminNetnoKitKind,
  AdminNetnoKitSummary,
  AdminNetnoKitUsageItem,
} from "@/types/admin";
import { ADMIN_PAGE_SIZE, MODULE_TO_CONTENT_TYPE } from "@/lib/constants";
import { examHref } from "@/lib/exams/routes";
import { getUtcDateKey } from "@/lib/synth/extractor";

// Freeze/unfreeze content
export async function toggleContentFreeze(
  contentType: string,
  contentId: string,
) {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const modelMap: Record<string, FreezableContentModel> = {
    feed: prisma.socialPost,
    blog: prisma.article,
    publication: prisma.publication,
    journal: prisma.journal,
    researchTool: prisma.researchTool,
    researchGrant: prisma.researchGrant,
    course: prisma.course,
    admission: prisma.admission,
    event: prisma.callForPaper,
    academicPosition: prisma.academicPosition,
    help: prisma.helpPost,
    exam: prisma.exam,
    examQuestion: prisma.examQuestion,
    examQuestionAnswer: prisma.examQuestionAnswer,
    contribution: prisma.contribution,
    supervisor: prisma.supervisor,
    recommendation: prisma.recommendation,
    survey: prisma.researchSurvey,
    journalReview: prisma.journalReview,
  };

  const model = modelMap[contentType];
  if (!model) throw new Error("Invalid content type");

  const content = await model.findUnique({
    where: { id: contentId },
    // `authorId` names the profile whose Content tab just changed, so the
    // freeze shows up on their profile at once. The actor is the admin and must
    // not be the one purged.
    select: { isFrozen: true, authorId: true },
  });

  if (!content) throw new Error("Content not found");

  await model.update({
    where: { id: contentId },
    data: { isFrozen: !content.isFrozen },
  });

  // `isFrozen` is part of the cached public list payload and gates voting, so
  // moderation must be visible immediately rather than after the TTL. The map
  // covers every freezable type (the user/profile row is not freezable here).
  const listKey = MODERATION_LIST_KEY[contentType];
  if (listKey) revalidateContent(listKey, content.authorId);

  return { success: true, data: content };
}

// Freeze/unfreeze author
export async function toggleAuthorFreeze(authorId: string) {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const author = await prisma.user.findUnique({
    where: { id: authorId },
    select: { isFrozen: true },
  });

  if (!author) throw new Error("Author not found");

  await prisma.user.update({
    where: { id: authorId },
    data: { isFrozen: !author.isFrozen },
  });

  return { success: true, data: author };
}

// Delete any content by admin
// REMOVED 2026-09-30: `adminDeleteContent` / `adminDeleteComment` were dead
// code (zero call sites) that soft-deleted *without* reversing vote-derived
// reputation, decrementing the author's materialized counter, recording
// `deletedByType` / `deletedById`, or freezing the row — and with no recover
// counterpart. Wiring them up would have silently broken the reputation
// integrity guaranteed by `moderateContent` (src/app/actions/reports.ts).
// Moderation now has exactly one write path: `moderateContent`.


// Get admin dashboard stats (estimated rows per table + users).
// pg_class.reltuples is maintained by PostgreSQL statistics collection and
// avoids scanning application tables for dashboard-only counters (RULE 2).
export async function getAdminStats() {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  // RULE 2 Zero-Compute: dashboard badges (stats cards + sidebar share the
  // same `sections` map via `sectionCount`) read from pg_class.reltuples.
  // `InstitutionDomainRequest` is included here so its badge matches every
  // other section. A fresh/small table reads 0 until VACUUM/ANALYZE refreshes
  // reltuples — that 0 is the expected estimate, not a query bug. The request
  // table itself keeps its exact COUNT(*) for pagination.
  const pgRows = await prisma.$queryRaw<
    Array<{ tableName: string; estimate: bigint }>
  >`
    SELECT
      c.relname AS "tableName",
      GREATEST(c.reltuples, 0)::bigint AS estimate
    FROM pg_class AS c
    INNER JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = current_schema()
      AND c.relkind IN ('r', 'p')
      AND c.relname IN (
        'User',
        'Appeal',
        'SocialPost',
        'Article',
        'Journal',
        'ResearchTool',
        'ResearchGrant',
        'Course',
        'Admission',
        'CallForPaper',
        'AcademicPosition',
        'HelpPost',
        'Exam',
        'ExamQuestion',
        'ExamQuestionAnswer',
        'Contribution',
        'Supervisor',
        'Recommendation',
        'ResearchSurvey',
        'JournalReview',
        'InstitutionDomainRequest',
        'ShieldUsage',
        'SynthUsage',
        'NetnoKitUsage'
      )
  `;

  const estimates = new Map(
    pgRows.map((row) => [row.tableName, Number(row.estimate)]),
  );
  const estimate = (tableName: string) =>
    Math.max(0, estimates.get(tableName) ?? 0);

  const sections = {
    users: estimate("User"),
    appeals: estimate("Appeal"),
    feed: estimate("SocialPost"),
    blog: estimate("Article"),
    journals: estimate("Journal"),
    researchTools: estimate("ResearchTool"),
    researchGrants: estimate("ResearchGrant"),
    courses: estimate("Course"),
    admissions: estimate("Admission"),
    events: estimate("CallForPaper"),
    academicPositions: estimate("AcademicPosition"),
    help: estimate("HelpPost"),
    exams: estimate("Exam"),
    examQuestions: estimate("ExamQuestion"),
    contributions: estimate("Contribution"),
    supervisors: estimate("Supervisor"),
    recommendations: estimate("Recommendation"),
    surveys: estimate("ResearchSurvey"),
    journalReviews: estimate("JournalReview"),
    institutionDomains: estimate("InstitutionDomainRequest"),
    shield: estimate("ShieldUsage"),
    synth: estimate("SynthUsage"),
    netnokit: estimate("NetnoKitUsage"),
  };

  const totalContent =
    Object.values(sections).reduce((a, b) => a + b, 0) -
    sections.users -
    sections.institutionDomains -
    sections.shield -
    sections.synth -
    sections.netnokit;

  return {
    totalUsers: sections.users,
    totalContent,
    sections,
  };
}

// Scholar Shield usage summary for the admin Detector/Rewriter tabs.
// Counts ride the `[tool, createdAt]` index, so the per-tool totals and the
// trailing-7-day figures never scan the whole usage log.
export async function getAdminShieldSummary(): Promise<AdminShieldSummary> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [detectorTotal, rewriterTotal, detectorRecent, rewriterRecent] =
    await Promise.all([
      prisma.shieldUsage.count({ where: { tool: "DETECTOR" } }),
      prisma.shieldUsage.count({ where: { tool: "REWRITER" } }),
      prisma.shieldUsage.count({
        where: { tool: "DETECTOR", createdAt: { gte: since } },
      }),
      prisma.shieldUsage.count({
        where: { tool: "REWRITER", createdAt: { gte: since } },
      }),
    ]);

  return {
    detector: { total: detectorTotal, last7Days: detectorRecent },
    rewriter: { total: rewriterTotal, last7Days: rewriterRecent },
    total: detectorTotal + rewriterTotal,
  };
}

// One tool's newest Scholar Shield uses across all scholars. The `id` is the
// cuid printed on the PDF, so a row here can be matched to a downloaded report.
export async function getAdminShieldUsage(
  tool: AdminShieldTool = "DETECTOR",
  page = 1,
  pageSize: number = ADMIN_PAGE_SIZE,
): Promise<AdminPage<AdminShieldUsageItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  // The two tabs are the only valid views — a stray value falls back to
  // Detector instead of querying an unknown enum.
  const safeTool: AdminShieldTool = tool === "REWRITER" ? "REWRITER" : "DETECTOR";
  const safePage = Math.max(1, Math.trunc(page) || 1);
  const where = { tool: safeTool };

  const [items, total] = await Promise.all([
    prisma.shieldUsage.findMany({
      where,
      select: {
        id: true,
        tool: true,
        model: true,
        overallScore: true,
        neuralScore: true,
        cadenceScore: true,
        createdAt: true,
        user: { select: { id: true, name: true, handle: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * pageSize,
      take: pageSize,
    }),
    prisma.shieldUsage.count({ where }),
  ]);

  return {
    items,
    total,
    page: safePage,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// Only rows with at least one recorded action count as usage — a quota row
// left at zero after a released reservation is not an extraction/synthesis.
const SYNTH_USAGE_ACTIVE_WHERE = {
  OR: [
    { extractionsCount: { gt: 0 } },
    { synthesesCount: { gt: 0 } },
  ],
};

// Scholar Synth shared-key usage for the admin Synth panel. Reads only the
// trailing 7-day dateKey window (covered by the dateKey index), so the summary
// never scans the whole usage table.
export async function getAdminSynthSummary(): Promise<AdminSynthSummary> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const now = new Date();
  const todayKey = getUtcDateKey(now);
  const startKey = getUtcDateKey(
    new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000),
  );

  const rows = await prisma.synthUsage.findMany({
    where: {
      dateKey: { gte: startKey, lte: todayKey },
      ...SYNTH_USAGE_ACTIVE_WHERE,
    },
    select: {
      userId: true,
      dateKey: true,
      extractionsCount: true,
      synthesesCount: true,
    },
  });

  const todayScholars = new Set<string>();
  const weekScholars = new Set<string>();
  let todayExtractions = 0;
  let todaySyntheses = 0;
  let weekExtractions = 0;
  let weekSyntheses = 0;

  for (const row of rows) {
    weekScholars.add(row.userId);
    weekExtractions += row.extractionsCount;
    weekSyntheses += row.synthesesCount;
    if (row.dateKey === todayKey) {
      todayScholars.add(row.userId);
      todayExtractions += row.extractionsCount;
      todaySyntheses += row.synthesesCount;
    }
  }

  return {
    today: {
      extractions: todayExtractions,
      syntheses: todaySyntheses,
      scholars: todayScholars.size,
    },
    last7Days: {
      extractions: weekExtractions,
      syntheses: weekSyntheses,
      scholars: weekScholars.size,
    },
  };
}

// Per-scholar daily Scholar Synth usage rows, newest day first.
export async function getAdminSynthUsage(
  page = 1,
  pageSize: number = ADMIN_PAGE_SIZE,
): Promise<AdminPage<AdminSynthUsageItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const safePage = Math.max(1, Math.trunc(page) || 1);
  const [items, total] = await Promise.all([
    prisma.synthUsage.findMany({
      where: SYNTH_USAGE_ACTIVE_WHERE,
      select: {
        id: true,
        dateKey: true,
        extractionsCount: true,
        synthesesCount: true,
        updatedAt: true,
        user: { select: { id: true, name: true, handle: true, email: true } },
      },
      orderBy: [{ dateKey: "desc" }, { updatedAt: "desc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
    }),
    prisma.synthUsage.count({ where: SYNTH_USAGE_ACTIVE_WHERE }),
  ]);

  return {
    items,
    total,
    page: safePage,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// NetnoKit collection/export totals, mirroring the Shield summary shape.
export async function getAdminNetnoKitSummary(): Promise<AdminNetnoKitSummary> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [collectTotal, exportTotal, collectRecent, exportRecent] =
    await Promise.all([
      prisma.netnoKitUsage.count({ where: { kind: "COLLECT" } }),
      prisma.netnoKitUsage.count({ where: { kind: "EXPORT" } }),
      prisma.netnoKitUsage.count({
        where: { kind: "COLLECT", createdAt: { gte: since } },
      }),
      prisma.netnoKitUsage.count({
        where: { kind: "EXPORT", createdAt: { gte: since } },
      }),
    ]);

  return {
    collect: { total: collectTotal, last7Days: collectRecent },
    export: { total: exportTotal, last7Days: exportRecent },
    total: collectTotal + exportTotal,
  };
}

// One NetnoKit kind's newest runs across all scholars.
export async function getAdminNetnoKitUsage(
  kind: AdminNetnoKitKind = "COLLECT",
  page = 1,
  pageSize: number = ADMIN_PAGE_SIZE,
): Promise<AdminPage<AdminNetnoKitUsageItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const safeKind: AdminNetnoKitKind = kind === "EXPORT" ? "EXPORT" : "COLLECT";
  const safePage = Math.max(1, Math.trunc(page) || 1);
  const where = { kind: safeKind };

  const [items, total] = await Promise.all([
    prisma.netnoKitUsage.findMany({
      where,
      select: {
        id: true,
        kind: true,
        platform: true,
        provider: true,
        commentCount: true,
        createdAt: true,
        user: { select: { id: true, name: true, handle: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * pageSize,
      take: pageSize,
    }),
    prisma.netnoKitUsage.count({ where }),
  ]);

  return {
    items,
    total,
    page: safePage,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getAdminInstitutionDomainRequests(
  page = 1,
  status: "PENDING" | "APPROVED" | "REJECTED" | "ALL" = "PENDING",
  pageSize: number = ADMIN_PAGE_SIZE,
): Promise<AdminPage<InstitutionDomainRequestItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const safePage = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
  const safePageSize = Math.min(
    50,
    Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : ADMIN_PAGE_SIZE),
  );
  const skip = (safePage - 1) * safePageSize;
  const safeStatus =
    status === "PENDING" ||
      status === "APPROVED" ||
      status === "REJECTED" ||
      status === "ALL"
      ? status
      : "PENDING";
  const where = safeStatus === "ALL" ? undefined : { status: safeStatus };

  const [rows, total] = await Promise.all([
    prisma.institutionDomainRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safePageSize,
    }),
    prisma.institutionDomainRequest.count({ where }),
  ]);

  return {
    items: rows as InstitutionDomainRequestItem[],
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages: Math.max(1, Math.ceil(total / safePageSize)),
  };
}

export async function reviewInstitutionDomainRequest(
  requestId: string,
  status: "APPROVED" | "REJECTED",
  reviewNote?: string,
): Promise<{ success: true; data: InstitutionDomainRequestItem }> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  if (status !== "APPROVED" && status !== "REJECTED") {
    throw new Error("Invalid institution request status.");
  }

  const id = typeof requestId === "string" ? requestId.trim() : "";
  if (!id) throw new Error("Invalid institution request.");

  const safeReviewNote =
    typeof reviewNote === "string" ? reviewNote.trim().slice(0, 512) : "";

  const updated = await prisma.institutionDomainRequest.update({
    where: { id },
    data: {
      status,
      reviewNote: safeReviewNote || null,
      reviewedById: user.id,
      reviewedAt: new Date(),
    },
  });

  // When a domain is approved, add it to the InstitutionDomain table so it
  // becomes available for signup immediately (no redeploy). Rejection or
  // deactivation invalidates the domain cache so the change takes effect.
  if (status === "APPROVED") {
    await prisma.institutionDomain.upsert({
      where: { domain: updated.domain },
      create: {
        domain: updated.domain,
        name: updated.institutionName,
        approvedById: user.id,
        isActive: true,
      },
      update: {
        name: updated.institutionName,
        approvedById: user.id,
        approvedAt: new Date(),
        isActive: true,
      },
    });
  } else if (status === "REJECTED") {
    await prisma.institutionDomain.updateMany({
      where: { domain: updated.domain },
      data: { isActive: false },
    });
  }

  invalidateApprovedDomainsCache();

  void sendInstitutionDomainDecisionEmail({
    recipientEmail: updated.confirmationEmail,
    institutionName: updated.institutionName,
    status,
    reviewNote: safeReviewNote,
  }).catch((error) => reportError("Institution decision email failed:", error));

  return { success: true, data: updated as InstitutionDomainRequestItem };
}

export type InstitutionDomainStatusFilter = "ALL" | "ACTIVE" | "INACTIVE";

// List approved institution domains, paginated and optionally filtered by
// active state. Mirrors getAdminInstitutionDomainRequests so the two admin
// views share the same filter-then-paginate contract.
export async function getAdminInstitutionDomains(
  page = 1,
  status: InstitutionDomainStatusFilter = "ALL",
  pageSize: number = ADMIN_PAGE_SIZE,
): Promise<AdminPage<InstitutionDomainItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const safePage = Math.max(1, Number(page));
  const safePageSize = Math.min(100, Math.max(1, Number(pageSize)));
  const skip = (safePage - 1) * safePageSize;
  const safeStatus: InstitutionDomainStatusFilter =
    status === "ACTIVE" || status === "INACTIVE" ? status : "ALL";
  const where =
    safeStatus === "ALL" ? undefined : { isActive: safeStatus === "ACTIVE" };

  const [rows, total] = await Promise.all([
    prisma.institutionDomain.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safePageSize,
    }),
    prisma.institutionDomain.count({ where }),
  ]);

  return {
    items: rows as InstitutionDomainItem[],
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages: Math.max(1, Math.ceil(total / safePageSize)),
  };
}

// Activate or deactivate an approved institution domain.
export async function toggleInstitutionDomainActive(
  domainId: string,
  isActive: boolean,
): Promise<{ success: true; data: InstitutionDomainItem }> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const id = typeof domainId === "string" ? domainId.trim() : "";
  if (!id) throw new Error("Invalid institution domain.");

  const updated = await prisma.institutionDomain.update({
    where: { id },
    data: { isActive },
  });

  invalidateApprovedDomainsCache();

  return { success: true, data: updated as InstitutionDomainItem };
}

// Delete an approved institution domain.
export async function deleteInstitutionDomain(
  domainId: string,
): Promise<{ success: true; data: { id: string } }> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const id = typeof domainId === "string" ? domainId.trim() : "";
  if (!id) throw new Error("Invalid institution domain.");

  await prisma.institutionDomain.delete({
    where: { id },
  });

  invalidateApprovedDomainsCache();

  return { success: true, data: { id } };
}

// Get appeals for the admin Appeals section — paginated, newest first.
export async function getAdminAppeals(
  page = 1,
  pageSize: number = ADMIN_PAGE_SIZE,
  entityType?: string,
): Promise<AdminPage<AdminAppealItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const skip = (page - 1) * pageSize;

  const where: Record<string, unknown> = {};
  if (entityType) {
    where.entityType = entityType;
  }

  const [rows, total] = await Promise.all([
    prisma.appeal.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: pageSize,
      skip,
      include: {
        owner: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true } },
      },
    }),
    prisma.appeal.count({ where }),
  ]);

  // Join the appealed parent entity via the same delegate maps used by
  // moderateContent — keyed by the appeal's contentType string — so the
  // Appeals table can show the entity's live moderation state (entityStatus)
  // and the author's current (possibly remediated) content.
  const appealEntityDelegates: Record<string, { findUnique: (args: { where: { id: string }; select: Record<string, boolean> }) => Promise<unknown> }> = {
    feed: prisma.socialPost,
    blog: prisma.article,
    publication: prisma.publication,
    journal: prisma.journal,
    researchTool: prisma.researchTool,
    researchGrant: prisma.researchGrant,
    course: prisma.course,
    exam: prisma.exam,
    examQuestion: prisma.examQuestion,
    examQuestionAnswer: prisma.examQuestionAnswer,
    contribution: prisma.contribution,
    help: prisma.helpPost,
    event: prisma.callForPaper,
    admission: prisma.admission,
    academicPosition: prisma.academicPosition,
    supervisor: prisma.supervisor,
    recommendation: prisma.recommendation,
    survey: prisma.researchSurvey,
    SCHOLAR_PROFILE: prisma.user,
    socialComment: prisma.socialComment,
    articleComment: prisma.articleComment,
    helpComment: prisma.helpPostComment,
    contributionComment: prisma.contributionComment,
    researchToolComment: prisma.researchToolComment,
    researchGrantComment: prisma.researchGrantComment,
    courseComment: prisma.courseComment,
    journalComment: prisma.journalComment,
    examComment: prisma.examComment,
    examQuestionComment: prisma.examQuestionComment,
    surveyComment: prisma.surveyComment,
    callForPaperComment: prisma.callForPaperComment,
    admissionComment: prisma.admissionComment,
    academicPositionComment: prisma.academicPositionComment,
    supervisorComment: prisma.supervisorComment,
    recommendationComment: prisma.recommendationComment,
  };

  // Comment appeals have no page of their own — link to the parent post.
  // Maps a comment contentType -> { FK on the comment row, parent contentType }.
  const COMMENT_PARENT: Record<string, { fk: string; parentCt: string }> = {
    socialComment: { fk: "socialPostId", parentCt: "feed" },
    articleComment: { fk: "articleId", parentCt: "blog" },
    helpComment: { fk: "helpPostId", parentCt: "help" },
    contributionComment: { fk: "contributionId", parentCt: "contribution" },
    researchToolComment: { fk: "researchToolId", parentCt: "researchTool" },
    researchGrantComment: { fk: "researchGrantId", parentCt: "researchGrant" },
    courseComment: { fk: "courseId", parentCt: "course" },
    journalComment: { fk: "journalId", parentCt: "journal" },
    examComment: { fk: "examId", parentCt: "exam" },
    examQuestionComment: { fk: "questionId", parentCt: "examQuestion" },
    surveyComment: { fk: "surveyId", parentCt: "survey" },
    callForPaperComment: { fk: "callForPaperId", parentCt: "callForPaper" },
    admissionComment: { fk: "admissionId", parentCt: "admission" },
    academicPositionComment: { fk: "academicPositionId", parentCt: "academicPosition" },
    supervisorComment: { fk: "supervisorId", parentCt: "supervisor" },
    recommendationComment: { fk: "recommendationId", parentCt: "recommendation" },
  };

  const items = await Promise.all(
    rows.map(async (row) => {
      // Resolve the contentType key. Appeals created via the card flow store the
      // ReportModule (e.g. ARTICLE_PAGE); tolerate legacy rows that already store
      // the contentType (e.g. blog) by falling back to the raw module value.
      const contentType = MODULE_TO_CONTENT_TYPE[row.module] ?? row.module;
      const delegate = appealEntityDelegates[contentType];
      // Pull the path-identifying field for the link together with the
      // moderation flags in a single point lookup (no extra round-trips).
      const select: Record<string, boolean> = {
        isFrozen: true,
        isDeleted: true,
        reportCount: true,
      };
      if (contentType === "blog") select.slug = true;
      if (contentType === "recommendation") select.supervisorId = true;
      const entity = delegate
        ? ((await delegate.findUnique({
          where: { id: row.entityId },
          select,
        })) as {
          isFrozen: boolean;
          isDeleted: boolean;
          reportCount: number;
          slug?: string;
          supervisorId?: string;
        } | null)
        : null;

      const entityStatus = entity?.isDeleted
        ? "DELETED"
        : entity?.isFrozen
          ? "FROZEN"
          : "ACTIVE";

      // Resolve the detail-page link target. For post appeals the target is the
      // entity itself; for comment appeals it is the parent post (comments
      // have no page of their own). `linkCt`/`linkId` describe the target, and
      // `linkEntity` carries the extra fields (slug, supervisorId) needed to
      // build pretty URLs for blogs/recommendation.
      let linkCt = contentType;
      let linkId = row.entityId;
      let linkEntity: { slug?: string; supervisorId?: string } | undefined =
        entity ?? undefined;

      const commentParent = COMMENT_PARENT[contentType];
      if (commentParent && delegate) {
        // Comment appeal -> follow the FK up to the parent post, then resolve
        // that parent's slug/supervisorId (if any) for a canonical URL.
        const commentRow = (await delegate.findUnique({
          where: { id: row.entityId },
          select: { [commentParent.fk]: true },
        })) as Record<string, string | null> | null;
        const parentId = commentRow?.[commentParent.fk];
        if (parentId) {
          linkCt = commentParent.parentCt;
          linkId = parentId;
          const parentDelegate = appealEntityDelegates[commentParent.parentCt];
          const parentSelect: Record<string, boolean> = {};
          if (commentParent.parentCt === "blog") parentSelect.slug = true;
          if (commentParent.parentCt === "recommendation")
            parentSelect.supervisorId = true;
          linkEntity =
            parentDelegate && Object.keys(parentSelect).length > 0
              ? ((await parentDelegate.findUnique({
                where: { id: parentId },
                select: parentSelect,
              })) as { slug?: string; supervisorId?: string } | null) ??
              undefined
              : undefined;
        }
      }

      // Build the detail href from the resolved link target.
      let detailHref = "";
      if (linkCt === "feed") detailHref = `/feed/${linkId}`;
      else if (linkCt === "blog")
        detailHref = `/blogs/${linkEntity?.slug ?? linkId}`;
      else if (linkCt === "journal") detailHref = `/journal-finder/${linkId}`;
      else if (linkCt === "researchTool")
        detailHref = `/research-tools/${linkId}`;
      else if (linkCt === "researchGrant")
        detailHref = `/grants/${linkId}`;
      else if (linkCt === "course") detailHref = `/learn/${linkId}`;
      else if (linkCt === "callForPaper") detailHref = `/call-for-papers/${linkId}`;
      else if (linkCt === "academicPosition") detailHref = `/academic-positions/${linkId}`;
      else if (linkCt === "admission")
        detailHref = `/admissions/${linkId}`;
      else if (linkCt === "help") detailHref = `/help/${linkId}`;
      else if (linkCt === "exam" || linkCt === "result") detailHref = examHref(linkId);
      else if (linkCt === "contribution")
        detailHref = `/contributions/${linkId}`;
      else if (linkCt === "supervisor")
        detailHref = `/supervisor/${linkId}`;
      else if (linkCt === "recommendation")
        detailHref = `/supervisor/${linkEntity?.supervisorId ?? ""}`;
      else if (linkCt === "survey") detailHref = `/surveys/${linkId}`;
      else if (linkCt === "SCHOLAR_PROFILE")
        detailHref = `/scholars/${linkId}`;

      return {
        ...row,
        id: row.id,
        entityId: row.entityId,
        entityType: row.entityType,
        module: row.module,
        contentType,
        detailHref,
        status: row.status,
        category: row.category,
        details: row.details,
        ownerId: row.ownerId,
        owner: row.owner,
        reviewedBy: row.reviewedBy,
        reviewedById: row.reviewedById,
        reviewedAt: row.reviewedAt,
        createdAt: row.createdAt,
        hasActiveAppeal: row.status === "PENDING",
        // Alias the content tables use to surface the pending appeal text.
        appealReason: row.details,
        entityStatus,
        reportCount: entity?.reportCount ?? 0,
      };
    }),
  );

  return {
    items: items as unknown as AdminAppealItem[],
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// Get all users for admin panel (paginated, newest first)
export async function getAdminUsers(
  page = 1,
  pageSize: number = ADMIN_PAGE_SIZE,
  statusFilter: "all" | "active" | "frozen" | "deleted" = "all",
): Promise<AdminPage<AdminContentItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const where =
    statusFilter === "active"
      ? { isDeleted: false, isFrozen: false }
      : statusFilter === "frozen"
        ? { isFrozen: true }
        : statusFilter === "deleted"
          ? { isDeleted: true }
          : undefined;

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        isFrozen: true,
        isDeleted: true,
        reportCount: true,
      },
      where,
      orderBy: {
        createdAt: "desc",
      },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// Approve or reject a contribution
export async function updateContributionStatus(
  contentId: string,
  status: "APPROVED" | "REJECTED",
  reason?: string,
) {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  if (status === "REJECTED" && !reason) {
    throw new Error("Missing reason for rejection");
  }

  const updatedContribution = await prisma.contribution.update({
    where: { id: contentId },
    data: {
      status,
      ...(status === "REJECTED" && { rejectionReason: reason }),
    },
    include: {
      author: {
        select: {
          id: true,
        },
      },
    },
  });

  if (status === "APPROVED") {
    // This is a fire-and-forget, no need to await
    await notifyUserById({
      recipientId: updatedContribution.author.id,
      actorId: user.id,
      type: "contribution-approved",
      targetType: "contribution",
      targetId: updatedContribution.id,
      title: "Your contribution has been approved!",
      body: `Your contribution "${updatedContribution.title}" has been approved.`,
    });
  } else if (status === "REJECTED") {
    // This is a fire-and-forget, no need to await
    await notifyUserById({
      recipientId: updatedContribution.author.id,
      actorId: user.id,
      type: "contribution-rejected",
      targetType: "contribution",
      targetId: updatedContribution.id,
      title: "Your contribution has been rejected",
      body: `Your contribution "${updatedContribution.title}" has been rejected. Reason: ${reason}`,
    });
  }

  return { success: true, data: {} };
}

// Get content for admin panel — paginated (10 rows per page).
// `view` selects the section's own posts table or its comment table.
export async function getAdminContent(
  contentType?: string,
  sortBy?: "createdAt" | "reportCount",
  page = 1,
  pageSize: number = ADMIN_PAGE_SIZE,
  view: "posts" | "comments" | "recommendations" | "journalReviews" = "posts",
  statusFilter: "all" | "active" | "frozen" | "deleted" = "all",
): Promise<AdminPage<AdminContentItem>> {
  const user = await requireCurrentUser("Log in to access admin.");

  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const skip = (page - 1) * pageSize;
  const totalPages = (total: number) =>
    Math.max(1, Math.ceil(total / pageSize));

  // Prisma delegates share a common count() signature, but their generic
  // typing doesn't fit the loose delegates above — cast for indexed counts.
  const countOf = (model: unknown, where?: Record<string, unknown>) =>
    (model as { count: (args?: { where?: Record<string, unknown> }) => Promise<number> }).count({ where });

  // Status filter → Prisma where. Comments are soft-deleted/frozen with the
  // same isDeleted / isFrozen columns as every other content type (RULE 4).
  // authorId is non-nullable on every comment model — soft deletion only
  // flips isDeleted/deletedByType, so the author link (and thus appeals,
  // reputation rollbacks and audit trails) is always preserved.
  const buildStatusWhere = (): Record<string, unknown> | undefined => {
    if (view === "comments") {
      if (statusFilter === "deleted") return { isDeleted: true };
      if (statusFilter === "active") return { isDeleted: false, isFrozen: false };
      if (statusFilter === "frozen") return { isFrozen: true, isDeleted: false };
      return undefined;
    }
    if (statusFilter === "active") return { isDeleted: false, isFrozen: false };
    if (statusFilter === "frozen") return { isFrozen: true };
    if (statusFilter === "deleted") return { isDeleted: true };
    return undefined;
  };

  const where = buildStatusWhere();

  // Comments for a specific section — each section owns one comment table,
  // queried with indexed ordering + skip/take so we never scan full tables
  // (RULE 2). modelKey routes moderation actions to the correct delegate.
  if (view === "comments") {
    const sectionCommentModels: Record<string, { modelKey: string; model: AdminCommentModel }> = {
      feed: { modelKey: "socialComment", model: prisma.socialComment as unknown as AdminCommentModel },
      blog: { modelKey: "articleComment", model: prisma.articleComment as unknown as AdminCommentModel },
      journals: { modelKey: "journalComment", model: prisma.journalComment as unknown as AdminCommentModel },
      researchTools: { modelKey: "researchToolComment", model: prisma.researchToolComment as unknown as AdminCommentModel },
      researchGrants: { modelKey: "researchGrantComment", model: prisma.researchGrantComment as unknown as AdminCommentModel },
      courses: { modelKey: "courseComment", model: prisma.courseComment as unknown as AdminCommentModel },
      admissions: { modelKey: "admissionComment", model: prisma.admissionComment as unknown as AdminCommentModel },
      events: { modelKey: "callForPaperComment", model: prisma.callForPaperComment as unknown as AdminCommentModel },
      academicPositions: { modelKey: "academicPositionComment", model: prisma.academicPositionComment as unknown as AdminCommentModel },
      help: { modelKey: "helpComment", model: prisma.helpPostComment as unknown as AdminCommentModel },
      exams: { modelKey: "examComment", model: prisma.examComment as unknown as AdminCommentModel },
      examQuestions: { modelKey: "examQuestionComment", model: prisma.examQuestionComment as unknown as AdminCommentModel },
      contributions: { modelKey: "contributionComment", model: prisma.contributionComment as unknown as AdminCommentModel },
      supervisors: { modelKey: "supervisorComment", model: prisma.supervisorComment as unknown as AdminCommentModel },
      recommendations: { modelKey: "recommendationComment", model: prisma.recommendationComment as unknown as AdminCommentModel },
      surveys: { modelKey: "surveyComment", model: prisma.surveyComment as unknown as AdminCommentModel },
      journalReviews: { modelKey: "journalReviewComment", model: prisma.journalReviewComment as unknown as AdminCommentModel },
    };

    const commentConfig = contentType ? sectionCommentModels[contentType] : undefined;
    if (!commentConfig) {
      return { items: [], total: 0, page, pageSize, totalPages: 1 };
    }

    const orderBy:
      | { createdAt: "desc" }
      | { reportCount: "desc" } =
      sortBy === "reportCount"
        ? { reportCount: "desc" as const }
        : { createdAt: "desc" as const };

    const [rows, total] = await Promise.all([
      commentConfig.model.findMany({
        include: { author: true },
        orderBy,
        take: pageSize,
        skip,
        where,
      }),
      countOf(commentConfig.model, where),
    ]);

    // Fetch pending appeal reasons for these comments so admins can review
    // why the owner is appealing (mirrors how reportCount is surfaced).
    const appealReasons = await prisma.appeal.findMany({
      where: { entityId: { in: rows.map((r) => r.id) }, status: "PENDING" },
      select: { entityId: true, details: true },
      orderBy: { createdAt: "desc" },
    });
    const appealMap = new Map(appealReasons.map((a) => [a.entityId, a.details]));

    const commentParent = COMMENT_TOP_LEVEL[commentConfig.modelKey];
    const parentIds = commentParent
      ? rows
        .map((row) => (row as Record<string, unknown>)[commentParent.fk])
        .filter((id): id is string => typeof id === "string")
      : [];
    const parentDelegate = commentParent
      ? (prisma as unknown as Record<string, { findMany: (args: unknown) => Promise<Array<Record<string, unknown>>> }>)[commentParent.model]
      : undefined;
    const parentSelect: Record<string, boolean> = { id: true };
    if (commentParent?.model === "article") parentSelect.slug = true;
    if (commentParent?.model === "recommendation") parentSelect.supervisorId = true;
    if (commentParent?.model === "journalReview") parentSelect.journalId = true;
    const parents =
      parentDelegate && parentIds.length > 0
        ? await parentDelegate.findMany({
          where: { id: { in: [...new Set(parentIds)] } },
          select: parentSelect,
        })
        : [];
    const parentById = new Map(parents.map((parent) => [String(parent.id), parent]));
    const commentHref = (row: Record<string, unknown>) => {
      const parentId = commentParent
        ? (row[commentParent.fk] as string | undefined)
        : undefined;
      if (!parentId || !commentParent) return "";
      const parent = parentById.get(parentId);
      let href = "";
      switch (commentParent.model) {
        case "socialPost": href = `/feed/${parentId}`; break;
        case "article": href = `/blogs/${String(parent?.slug ?? parentId)}`; break;
        case "journal": href = `/journal-finder/${parentId}`; break;
        case "researchTool": href = `/research-tools/${parentId}`; break;
        case "researchGrant": href = `/grants/${parentId}`; break;
        case "course": href = `/courses/${parentId}`; break;
        case "admission": href = `/admissions/${parentId}`; break;
        case "callForPaper": href = `/call-for-papers/${parentId}`; break;
        case "academicPosition": href = `/academic-positions/${parentId}`; break;
        case "helpPost": href = `/help/${parentId}`; break;
        case "exam": href = examHref(parentId); break;
        case "examQuestion": href = `/learn/questions/${parentId}`; break;
        case "contribution": href = `/contributions/${parentId}`; break;
        case "supervisor": href = `/supervisor/${parentId}`; break;
        case "researchSurvey": href = `/surveys/${parentId}`; break;
        case "recommendation": href = `/supervisor/${String(parent?.supervisorId ?? "")}`; break;
        case "journalReview": href = `/journal-finder/${String(parent?.journalId ?? "")}#reviews`; break;
        default: return "";
      }
      return `${href}#comment-${String(row.id)}`;
    };

    const items = rows.map((row) => ({
      ...row,
      modelKey: commentConfig.modelKey,
      detailHref: commentHref(row as unknown as Record<string, unknown>),
      appealReason: appealMap.get(row.id) ?? null,
    })) as AdminContentItem[];

    return { items, total, page, pageSize, totalPages: totalPages(total) };
  }

  if (contentType) {
    const contentMap: ContentMap = {
      feed: {
        model: prisma.socialPost,
        detailHref: (item) => `/feed/${item.id}`,
      },
      blog: {
        model: prisma.article,
        detailHref: (item) => `/blogs/${"slug" in item ? item.slug : item.id}`,
      },
      journals: {
        model: prisma.journal,
        detailHref: (item) => `/journal-finder/${item.id}`,
      },
      researchTools: {
        model: prisma.researchTool,
        detailHref: (item) => `/research-tools/${item.id}`,
      },
      researchGrants: {
        model: prisma.researchGrant,
        detailHref: (item) => `/grants/${item.id}`,
      },
      courses: {
        model: prisma.course,
        detailHref: (item) => `/courses/${item.id}`,
      },
      admissions: {
        model: prisma.admission,
        detailHref: (item) => `/admissions/${item.id}`,
      },
      events: {
        model: prisma.callForPaper,
        detailHref: (item) => `/call-for-papers/${item.id}`,
      },
      academicPositions: {
        model: prisma.academicPosition,
        detailHref: (item) => `/academic-positions/${item.id}`,
      },
      help: {
        model: prisma.helpPost,
        detailHref: (item) => `/help/${item.id}`,
      },
      exams: {
        model: prisma.exam,
        detailHref: (item) => examHref(item.id),
      },
      examQuestions: {
        model: prisma.examQuestion,
        detailHref: (item) => `/learn/questions/${item.id}`,
      },
      contributions: {
        model: prisma.contribution,
        detailHref: (item) => `/contributions/${item.id}`,
      },
      supervisors: {
        model: prisma.supervisor,
        detailHref: (item) => `/supervisor/${item.id}`,
      },
      recommendations: {
        model: prisma.recommendation,
        detailHref: (item) =>
          `/supervisor/${"supervisorId" in item ? item.supervisorId : ""}`,
      },
      surveys: {
        model: prisma.researchSurvey,
        detailHref: (item) => `/surveys/${item.id}`,
      },
      // Reviews are nested under their journal, so the detail link needs the
      // parent id — same pattern as recommendations above.
      journalReviews: {
        model: prisma.journalReview,
        detailHref: (item) =>
          `/journal-finder/${"journalId" in item ? item.journalId : ""}`,
      },
    };

    // When view is "recommendations" or "journalReviews", use view to
    // determine the model rather than contentType (which is the section name).
    const effectiveView =
      view === "recommendations" || view === "journalReviews"
        ? view
        : contentType;

    const config = contentMap[effectiveView];
    if (!config) {
      return { items: [], total: 0, page, pageSize, totalPages: 1 };
    }

    const orderBy: { createdAt: "desc" } | { reportCount: "desc" } =
      sortBy === "reportCount" ? { reportCount: "desc" } : { createdAt: "desc" };

    const [items, total] = await Promise.all([
      config.model.findMany({
        include: {
          author: true,
          ...(effectiveView === "recommendations" ? { supervisor: true } : {}),
          ...(effectiveView === "journalReviews" ? { journal: true } : {}),
        },
        where,
        orderBy,
        take: pageSize,
        skip,
      }),
      countOf(config.model, where),
    ]);

    // Fetch pending appeal reasons for these items so admins can review
    // why the owner is appealing (mirrors how reportCount is surfaced).
    const appealReasons = await prisma.appeal.findMany({
      where: { entityId: { in: items.map((i) => i.id) }, status: "PENDING" },
      select: { entityId: true, details: true },
      orderBy: { createdAt: "desc" },
    });
    const appealMap = new Map(appealReasons.map((a) => [a.entityId, a.details]));

    return {
      items: items.map((item) => ({
        ...item,
        detailHref: config.detailHref(item),
        appealReason: appealMap.get(item.id) ?? null,
      })) as AdminContentItem[],
      total,
      page,
      pageSize,
      totalPages: totalPages(total),
    };
  }

  return { items: [], total: 0, page, pageSize, totalPages: 1 };
}

/**
 * Fetch PENDING reports against a single entity so moderators can inspect
 * who reported, which category/reason, and the reporter's notes.
 * (QA #11 — report metadata was previously invisible to admins.)
 *
 * Cursor-paginated (RULE 2 — Zero-Compute): only `limit` rows (default 10)
 * are read per call, keyed off `createdAt DESC`. Pass the previous page's
 * `nextCursor` to fetch the following page; `nextCursor: null` means done.
 */
export async function getReportsForEntity(
  entityId: string,
  cursor?: string | null,
  limit: number = 10,
): Promise<ReportsPage> {
  const user = await requireCurrentUser("Log in to access admin.");
  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const reports = (await prisma.report.findMany({
    where: { entityId, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    // Fetch one extra row so we can detect whether a next page exists
    // without issuing a separate count query.
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      reporter: { select: { id: true, name: true, email: true } },
    },
  })) as unknown as ReportWithReporter[];

  const hasMore = reports.length > limit;
  const pageReports = hasMore ? reports.slice(0, limit) : reports;
  const last = pageReports[pageReports.length - 1];

  return {
    reports: pageReports,
    nextCursor: hasMore && last ? last.id : null,
  };
}


/**
 * Fetch PENDING reports filtered by module (e.g. "MESSAGES") so admins can
 * inspect report metadata across many entities at once. Cursor-paginated
 * (RULE 2 — Zero-Compute): only `limit` rows (default 10) are read per call,
 * keyed off `createdAt DESC`. Pass the previous page's `nextCursor` to fetch
 * the following page; `nextCursor: null` means done.
 */
export async function getReportsByModule(
  module: string,
  cursor?: string | null,
  limit: number = 10,
): Promise<ReportsPage> {
  const user = await requireCurrentUser("Log in to access admin.");
  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  const reports = (await prisma.report.findMany({
    where: { module, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    // Fetch one extra row so we can detect whether a next page exists
    // without issuing a separate count query.
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      reporter: { select: { id: true, name: true, email: true } },
    },
  })) as unknown as ReportWithReporter[];

  const hasMore = reports.length > limit;
  const pageReports = hasMore ? reports.slice(0, limit) : reports;
  const last = pageReports[pageReports.length - 1];

  // Group conversations are moderated on the conversation row, not on the
  // report row, so attach the group's current state once per page instead of
  // letting the panel issue a query per card.
  if (module === "MESSAGES" && pageReports.length > 0) {
    const entityIds = [...new Set(pageReports.map((report) => report.entityId))];
    const conversations = await prisma.conversation.findMany({
      where: { id: { in: entityIds } },
      select: {
        id: true,
        title: true,
        isFrozen: true,
        hasActiveAppeal: true,
      },
    });
    const byId = new Map(conversations.map((row) => [row.id, row]));
    for (const report of pageReports) {
      const conversation = byId.get(report.entityId);
      if (!conversation) continue;
      report.entityTitle = conversation.title;
      report.entityIsFrozen = conversation.isFrozen;
      report.entityHasActiveAppeal = conversation.hasActiveAppeal;
    }
  }

  return {
    reports: pageReports,
    nextCursor: hasMore && last ? last.id : null,
  };
}
