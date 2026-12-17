"use server";

import { reportError } from "@/lib/report-error";

import { cache } from "react";
import prisma from "@/lib/db";
import { getActiveUser } from "@/lib/auth";
import type {
  ReportEntityType,
  ReportModule,
  ReportReason,
  ModerationAction,
} from "@/types/reports";
import { MAX_REPORT_DETAILS } from "@/lib/constants";
import { revalidateContent } from "@/lib/tri-split/modules/registry";
import {
  hideCommentActivity,
  hideContentActivity,
  restoreCommentActivity,
  restoreContentActivity,
  COMMENT_CONTENT_TYPE_TO_ACTIVITY,
  CONTENT_TYPE_TO_ACTIVITY_MODULE,
} from "@/lib/activity";
import { Prisma } from "@prisma/client";
import { queueNotification } from "@/lib/qstash";
import { sendAccountRecoveredEmail } from "@/lib/email";

// -----------------------------------------------------------------------------
// MODULE MODEL MAP
// -----------------------------------------------------------------------------
// Maps each ReportModule to the Prisma delegate + the column name that
// stores the materialized reportCount counter.
//
// entityType ("POST" vs "COMMENT") is too coarse to resolve a model, so we
// resolve from `module` instead. This avoids any dynamic _count aggregation
// (RULE 2: Zero-Compute Reads).
interface ModuleConfig {
  delegate: {
    update: (args: {
      where: { id: string };
      data: Record<string, unknown>;
    }) => Promise<unknown>;
    findUnique: (args: {
      where: { id: string };
      select: Record<string, boolean>;
    }) => Promise<unknown>;
  };
  model: string;
  reportCountField: string;
}

interface ModelDelegate {
  update: (
    args: {
      where: { id: string };
      data: Record<string, unknown>;
    },
  ) => Promise<unknown>;
  findUnique: (
    args: {
      where: { id: string };
      select: Record<string, unknown>;
    },
  ) => Promise<unknown>;
}

const MODULE_MODEL_MAP: Record<ReportModule, ModuleConfig> = {
  // --- Top-level content (entityType: "POST") ---
  SOCIAL_FEED: {
    delegate: prisma.socialPost as unknown as ModuleConfig["delegate"],
    model: "socialPost",
    reportCountField: "reportCount",
  },
    RECOMMENDATION: {
    delegate: prisma.recommendation as unknown as ModuleConfig["delegate"],
    model: "recommendation",
    reportCountField: "reportCount",
  },
  JOURNAL_REVIEW: {
    delegate: prisma.journalReview as unknown as ModuleConfig["delegate"],
    model: "journalReview",
    reportCountField: "reportCount",
  },
  SUPERVISOR: {
    delegate: prisma.supervisor as unknown as ModuleConfig["delegate"],
    model: "supervisor",
    reportCountField: "reportCount",
  },
  SCHOLAR_PROFILE: {
    delegate: prisma.user as unknown as ModuleConfig["delegate"],
    model: "user",
    reportCountField: "reportCount",
  },
  ARTICLE_PAGE: {
    delegate: prisma.article as unknown as ModuleConfig["delegate"],
    model: "article",
    reportCountField: "reportCount",
  },
  JOURNAL: {
    delegate: prisma.journal as unknown as ModuleConfig["delegate"],
    model: "journal",
    reportCountField: "reportCount",
  },
  RESEARCH_TOOL: {
    delegate: prisma.researchTool as unknown as ModuleConfig["delegate"],
    model: "researchTool",
    reportCountField: "reportCount",
  },
  RESEARCH_GRANT: {
    delegate: prisma.researchGrant as unknown as ModuleConfig["delegate"],
    model: "researchGrant",
    reportCountField: "reportCount",
  },
  COURSE: {
    delegate: prisma.course as unknown as ModuleConfig["delegate"],
    model: "course",
    reportCountField: "reportCount",
  },
  // --- Group conversation reported through the MESSAGES module.
  MESSAGES: {
    delegate: prisma.conversation as unknown as ModuleConfig["delegate"],
    model: "conversation",
    reportCountField: "reportCount",
  },
  EXAM: {
    delegate: prisma.exam as unknown as ModuleConfig["delegate"],
    model: "exam",
    reportCountField: "reportCount",
  },
  EXAM_QUESTION: {
    delegate: prisma.examQuestion as unknown as ModuleConfig["delegate"],
    model: "examQuestion",
    reportCountField: "reportCount",
  },
  EXAM_QUESTION_ANSWER: {
    delegate: prisma.examQuestionAnswer as unknown as ModuleConfig["delegate"],
    model: "examQuestionAnswer",
    reportCountField: "reportCount",
  },
  CONTRIBUTION: {
    delegate: prisma.contribution as unknown as ModuleConfig["delegate"],
    model: "contribution",
    reportCountField: "reportCount",
  },
  HELP_POST: {
    delegate: prisma.helpPost as unknown as ModuleConfig["delegate"],
    model: "helpPost",
    reportCountField: "reportCount",
  },
  CALL_FOR_PAPER: {
    delegate: prisma.callForPaper as unknown as ModuleConfig["delegate"],
    model: "callForPaper",
    reportCountField: "reportCount",
  },
  ADMISSION: {
    delegate: prisma.admission as unknown as ModuleConfig["delegate"],
    model: "admission",
    reportCountField: "reportCount",
  },
  ACADEMIC_POSITION: {
    delegate: prisma.academicPosition as unknown as ModuleConfig["delegate"],
    model: "academicPosition",
    reportCountField: "reportCount",
  },
  RESEARCH_SURVEY: {
    delegate: prisma.researchSurvey as unknown as ModuleConfig["delegate"],
    model: "researchSurvey",
    reportCountField: "reportCount",
  },
  // --- Nested comments (entityType: "COMMENT") ---
  SOCIAL_COMMENT: {
    delegate: prisma.socialComment as unknown as ModuleConfig["delegate"],
    model: "socialComment",
    reportCountField: "reportCount",
  },
  ARTICLE_COMMENT: {
    delegate: prisma.articleComment as unknown as ModuleConfig["delegate"],
    model: "articleComment",
    reportCountField: "reportCount",
  },
  HELP_COMMENT: {
    delegate: prisma.helpPostComment as unknown as ModuleConfig["delegate"],
    model: "helpPostComment",
    reportCountField: "reportCount",
  },
  CONTRIBUTION_COMMENT: {
    delegate: prisma.contributionComment as unknown as ModuleConfig["delegate"],
    model: "contributionComment",
    reportCountField: "reportCount",
  },
  RESEARCH_TOOL_COMMENT: {
    delegate: prisma.researchToolComment as unknown as ModuleConfig["delegate"],
    model: "researchToolComment",
    reportCountField: "reportCount",
  },
  RESEARCH_GRANT_COMMENT: {
    delegate: prisma.researchGrantComment as unknown as ModuleConfig["delegate"],
    model: "researchGrantComment",
    reportCountField: "reportCount",
  },
  COURSE_COMMENT: {
    delegate: prisma.courseComment as unknown as ModuleConfig["delegate"],
    model: "courseComment",
    reportCountField: "reportCount",
  },
  JOURNAL_COMMENT: {
    delegate: prisma.journalComment as unknown as ModuleConfig["delegate"],
    model: "journalComment",
    reportCountField: "reportCount",
  },
  EXAM_COMMENT: {
    delegate: prisma.examComment as unknown as ModuleConfig["delegate"],
    model: "examComment",
    reportCountField: "reportCount",
  },
  EXAM_QUESTION_COMMENT: {
    delegate: prisma.examQuestionComment as unknown as ModuleConfig["delegate"],
    model: "examQuestionComment",
    reportCountField: "reportCount",
  },
  SURVEY_COMMENT: {
    delegate: prisma.surveyComment as unknown as ModuleConfig["delegate"],
    model: "surveyComment",
    reportCountField: "reportCount",
  },
  CALL_FOR_PAPER_COMMENT: {
    delegate: prisma.callForPaperComment as unknown as ModuleConfig["delegate"],
    model: "callForPaperComment",
    reportCountField: "reportCount",
  },
  ADMISSION_COMMENT: {
    delegate: prisma.admissionComment as unknown as ModuleConfig["delegate"],
    model: "admissionComment",
    reportCountField: "reportCount",
  },
  ACADEMIC_POSITION_COMMENT: {
    delegate: prisma.academicPositionComment as unknown as ModuleConfig["delegate"],
    model: "academicPositionComment",
    reportCountField: "reportCount",
  },
  SUPERVISOR_COMMENT: {
    delegate: prisma.supervisorComment as unknown as ModuleConfig["delegate"],
    model: "supervisorComment",
    reportCountField: "reportCount",
  },
    RECOMMENDATION_COMMENT: {
    delegate: prisma.recommendationComment as unknown as ModuleConfig["delegate"],
    model: "recommendationComment",
    reportCountField: "reportCount",
  },
  JOURNAL_REVIEW_COMMENT: {
    delegate: prisma.journalReviewComment as unknown as ModuleConfig["delegate"],
    model: "journalReviewComment",
    reportCountField: "reportCount",
  },
};
/**
 * Human-readable subject for the duplicate-report message, chosen from what was
 * actually reported rather than the coarse `entityType` (which lumps posts and
 * scholar profiles together as "content"). A scholar profile is a "user", a
 * comment is a "comment", and everything else is "content".
 */
function reportSubject(entityType: ReportEntityType, module: ReportModule): string {
  if (module === "SCHOLAR_PROFILE") return "user";
  if (module === "MESSAGES") return "conversation";
  if (entityType === "COMMENT") return "comment";
  return "content";
}

// submitReport — creates a Report row + atomically bumps the materialized
// reportCount on the target entity (RULE 3: Atomic Transactions).
// -----------------------------------------------------------------------------
export async function submitReport(
  entityId: string,
  entityType: ReportEntityType,
  mod: ReportModule,
  reason: ReportReason,
  details?: string | null,
) {
  try {
    const auth = await getActiveUser("Log in to continue.");
    if (auth.frozen) {
      return {
        success: false,
        error: "Your account is frozen. Reporting is disabled.",
        message: "Your account is frozen. Reporting is disabled.",
      };
    }
    const user = auth.user;

    const config = MODULE_MODEL_MAP[mod];
    if (!config) {
      throw new Error(`Unsupported report module: ${mod}`);
    }

  // Verify the target entity actually exists before creating a report.
  // Group conversations have no `isDeleted` column (they are removable, not
  // soft-deleted), so only select it for the content models that own it.
  const isConversation = mod === "MESSAGES";
    const entity = (await config.delegate.findUnique({
      where: { id: entityId },
      select: {
        id: true,
        isFrozen: true,
        ...(isConversation ? {} : { isDeleted: true }),
      },
    })) as { id: string; isFrozen?: boolean; isDeleted?: boolean } | null;

    if (!entity) {
      throw new Error("Content not found");
    }

    // Frozen/deleted content is read-only: the UI hides the report action, and
    // this server guard stops a crafted request from bypassing it.
    if (entity.isFrozen || entity.isDeleted) {
      return {
        success: false,
        error: "Reporting is disabled for frozen or deleted content.",
        message: "Reporting is disabled for frozen or deleted content.",
      };
    }

    const normalizedDetails = details?.trim() || null;
    if (normalizedDetails && normalizedDetails.length > MAX_REPORT_DETAILS) {
      throw new Error(`Report details are too long (max ${MAX_REPORT_DETAILS} characters).`);
    }

  const report = await prisma.$transaction(async (tx) => {
      // 1. Create the report record.
      const newReport = await tx.report.create({
        data: {
          entityId,
          entityType,
          module: mod,
          category: reason,
          details: normalizedDetails,
          reporterId: user.id,
        },
      });

      // 2. Atomically increment the materialized reportCount on the target.
      // RULE 1: resolve the delegate against the transaction client `tx` so
      // this write runs on the single pooled connection (a global-prisma
      // delegate here would check out a SECOND connection mid-tx -> deadlock).
      await (tx as unknown as Record<
        string,
        {
          update: (
            args: {
              where: { id: string };
              data: Record<string, unknown>;
            },
          ) => Promise<unknown>;
        }
      >)[config.model].update({
        where: { id: entityId },
        data: {
          [config.reportCountField]: { increment: 1 },
        },
      });

    return newReport;
  });

  return { success: true, data: report };
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return {
        success: false,
        message: `You have already reported this ${reportSubject(entityType, mod)}.`,
      };
    }
    reportError("[SubmitReportAction Error]:", err);
    return {
      success: false,
      message: "Failed to submit report. Please try again later.",
    };
  }
}

// ----------------------------------------------------------------------------
// CONTENT MODEL MAPS
// ----------------------------------------------------------------------------
//
// The registry now lives in src/lib/moderation-config.ts (shared with the
// admin UI and importable from tests). A `"use server"` module may only export
// async functions, so these maps cannot live here as exports.

import {
  MODEL_MAP as modelMap,
  COMMENT_MODEL_MAP as commentModelMap,
  COMMENT_MODERATION_SELECT,
  COMMENT_TOP_LEVEL,
  ANONYMOUS_CONTENT_TYPES,
  AUTHOR_COUNT_FIELD,
  CONTENT_TARGET_TYPE,
  MODERATION_LIST_KEY,
  FREEZE_ONLY_CONTENT_TYPES,
} from "@/lib/moderation-config";

// -----------------------------------------------------------------------------
// moderateContent — admin-facing server action dispatching to freeze, delete,
// or dismiss reports inside a single atomic transaction (RULE 3).
//
// The comment -> top-level table/FK map used to restore materialized
// totalComments counters lives in src/lib/moderation-config.ts.
// -----------------------------------------------------------------------------

// Resolves the top-level parent of a comment and reports whether that parent
// is itself soft-deleted (so counters are only restored for visible content).
async function resolveCommentParent(
  client: Prisma.TransactionClient,
  commentModel: string,
  contentType: string,
  contentId: string,
) {
  const tx = client as Prisma.TransactionClient & Record<string, ModelDelegate>;
  const cfg = COMMENT_TOP_LEVEL[contentType];
  if (!cfg) return null;
  const model = tx[commentModel];
  const comment = (await model.findUnique({
    where: { id: contentId },
    select: { [cfg.fk]: true },
  })) as Record<string, string | null> | null;
  const parentId = comment?.[cfg.fk];
  if (!parentId) return null;
  const parent = (await tx[cfg.model].findUnique({
    where: { id: parentId },
    select: { id: true, isDeleted: true },
  })) as { id: string; isDeleted: boolean } | null;
  if (!parent) return null;
  return { model: tx[cfg.model], id: parent.id, isDeleted: parent.isDeleted };
}

// -----------------------------------------------------------------------------
// MODERATION NOTIFICATIONS
// -----------------------------------------------------------------------------
// Every admin moderation action (FREEZE / UNFREEZE / DELETE / RECOVER) must
// notify the affected owner and offer a clickable link back to the exact
// resource — the content page, the post/article a comment lives on, or the
// user's profile. `targetType` is the key consumed by `getNotificationLink`
// in src/lib/notification-links.ts, NOT the generic "MODERATION" stub that
// produced dead (unlinkable) notifications.
//
// The contentType -> targetType table itself lives in
// src/lib/moderation-config.ts (imported above).

type ModerationTarget = {
  recipientId: string | null;
  targetType: string;
  targetId: string;
  isComment: boolean;
  isProfile: boolean;
};

async function resolveModerationTarget(
  client: Prisma.TransactionClient,
  opts: {
    contentType: string;
    contentId: string;
    commentModel?: string;
    model?: string;
  },
): Promise<ModerationTarget> {
  const tx = client as Prisma.TransactionClient & Record<string, ModelDelegate>;
  const { contentType, contentId, commentModel, model } = opts;
  const isProfile = contentType === "SCHOLAR_PROFILE";
  const isComment = Boolean(commentModel);

  // A profile IS the user — notify them and link to their /scholars page.
  if (isProfile) {
    return {
      recipientId: contentId,
      targetType: "profile",
      targetId: contentId,
      isComment: false,
      isProfile: true,
    };
  }

  const targetType = CONTENT_TARGET_TYPE[contentType] || "MODERATION";

  // Comments link to the top-level page they live on (the post/article/etc.),
  // and the recipient is the comment author.
  if (commentModel) {
    const commentModelDelegate = tx[commentModel];
    const comment = (await commentModelDelegate.findUnique({
      where: { id: contentId },
      select: { authorId: true },
    })) as { authorId?: string | null } | null;

    let targetId = contentId;
    const parent = await resolveCommentParent(
      client,
      commentModel,
      contentType,
      contentId,
    );
    if (parent) {
      targetId = parent.id;
      // A comment on a nested resource inherits that resource's route, so the
      // moderation notification lands on the review/recommendation itself
      // rather than on a bare id.
      const parentNestedFk =
        contentType === "recommendationComment"
          ? "supervisorId"
          : contentType === "journalReviewComment"
            ? "journalId"
            : null;
      if (parentNestedFk) {
        const cfg = COMMENT_TOP_LEVEL[contentType];
        const nestedParent = (await tx[cfg.model].findUnique({
          where: { id: parent.id },
          select: { [parentNestedFk]: true },
        })) as Record<string, string | null> | null;
        const nestedParentId = nestedParent?.[parentNestedFk];
        if (nestedParentId) targetId = `${nestedParentId}/${parent.id}`;
      }
    }
    return {
      recipientId: comment?.authorId ?? null,
      targetType,
      targetId,
      isComment,
      isProfile: false,
    };
  }

  // Top-level content: recipient is the author; target is the content page.
  let recipientId: string | null = null;
  let targetId = contentId;
  if (model) {
    const modelDelegate = tx[model];
    // Reviews, recommendations, and question answers are nested under a parent,
    // so a bare row id would link nowhere: they have no page of their own, and
    // the composite id is what resolves their parent section anchor.
    const nestedFk =
      contentType === "recommendation"
        ? "supervisorId"
        : contentType === "journalReview"
          ? "journalId"
          : null;
    const result = (await modelDelegate.findUnique({
      where: { id: contentId },
      select: {
        authorId: true,
        ...(nestedFk ? { [nestedFk]: true } : {}),
        ...(contentType === "examQuestionAnswer"
          ? { question: { select: { slug: true } } }
          : {}),
      },
    })) as
      | (Record<string, unknown> & {
          authorId?: string | null;
          question?: { slug: string } | null;
        })
      | null;
    recipientId = result?.authorId ?? null;
    const nestedParentId =
      contentType === "examQuestionAnswer"
        ? (result?.question?.slug ?? null)
        : nestedFk
          ? ((result?.[nestedFk] as string | null) ?? null)
          : null;
    if (nestedParentId) {
      targetId = `${nestedParentId}/${contentId}`;
    }
  }
  return { recipientId, targetType, targetId, isComment: false, isProfile: false };
}

function buildModerationNotice(
  action: ModerationAction,
  isComment: boolean,
  isProfile: boolean,
) {
  const subject = isComment ? "comment" : isProfile ? "profile" : "content";
  switch (action) {
    case "FREEZE":
      return {
        type: isProfile ? "USER_FROZEN" : "CONTENT_FROZEN",
        title: isProfile
          ? "Your account has been frozen"
          : "Your content has been frozen",
        body: isProfile
          ? "An administrator froze your account because of reports. While frozen you cannot create new content, but you can appeal this decision."
          : `An administrator froze your ${subject} because of reports. You can appeal this decision if you believe it was a mistake.`,
      };
    case "UNFREEZE":
      return {
        type: isProfile ? "USER_UNFROZEN" : "CONTENT_UNFROZEN",
        title: isProfile
          ? "Your account has been unfrozen"
          : "Your content has been unfrozen",
        body: isProfile
          ? "An administrator unfroze your account. You can create and engage with content again."
          : `An administrator unfroze your ${subject}. It is visible to the community again.`,
      };
    case "DELETE":
      return {
        type: isProfile ? "USER_DELETED" : "CONTENT_DELETED",
        title: isProfile
          ? "Your profile has been deleted"
          : "Your content has been deleted",
        body: isProfile
          ? "An administrator deleted your profile because it violated community guidelines. You can appeal this decision."
          : `An administrator deleted your ${subject}. You can appeal this decision.`,
      };
    case "RECOVER":
      return {
        type: isProfile ? "USER_RECOVERED" : "CONTENT_RECOVERED",
        title: isProfile
          ? "Your profile has been recovered"
          : "Your content has been recovered",
        body: isProfile
          ? "An administrator recovered your profile after reviewing it. You can use your account normally again."
          : `An administrator recovered your ${subject} after reviewing it. It is visible to the community again.`,
      };
    default:
      return {
        type: "MODERATION",
        title: "Moderation update",
        body: "Your content was updated by moderators.",
      };
  }
}

type ModerationTx = {
  notification: {
    create: (args: {
      data: {
        recipientId: string;
        actorId: string;
        type: string;
        targetType: string;
        targetId: string;
        title: string;
        body: string;
      };
    }) => Promise<unknown>;
  };
};

async function notifyModerationTarget(
  _tx: ModerationTx,
  target: ModerationTarget,
  actorId: string,
  notice: { type: string; title: string; body: string },
) {
  if (!target.recipientId || target.recipientId === actorId) return;
  void queueNotification({
    mode: "TARGETED",
    recipientId: target.recipientId,
    actorId,
    type: notice.type,
    targetType: target.targetType,
    targetId: target.targetId,
    title: notice.title,
    body: notice.body,
  }).catch((error) => {
    reportError("QStash moderation notification error:", error);
  });
}

/**
 * Freeze-only moderation for group conversations.
 *
 * Groups deliberately live outside the generic moderation matrix: there is no
 * `authorId` (the creator is `createdById`), no `isDeleted` column and no
 * cached list to purge. Deletion is never offered — a reported group is made
 * read-only until a moderator unfreezes it.
 */
async function moderateConversation(
  action: ModerationAction,
  contentId: string,
  actorId: string,
) {
  if (action === "DELETE" || action === "RECOVER") {
    return {
      success: false as const,
      message:
        "Group conversations cannot be deleted or recovered. Freeze the group instead.",
    };
  }

  return prisma.$transaction(async (tx) => {
    const conversation = await tx.conversation.findUnique({
      where: { id: contentId },
      select: {
        id: true,
        isFrozen: true,
        hasActiveAppeal: true,
        reportCount: true,
        createdById: true,
      },
    });
    if (!conversation) throw new Error("Content not found");

    // The creator owns the group for notification purposes; participants are
    // not notified individually so a busy group cannot fan out one freeze into
    // dozens of jobs.
    const target = {
      recipientId: conversation.createdById,
      targetType: "conversation",
      targetId: contentId,
      isComment: false,
      isProfile: false,
    };

    switch (action) {
      case "FREEZE": {
        const updated = await tx.conversation.update({
          where: { id: contentId },
          data: { isFrozen: true },
          select: { id: true, isFrozen: true },
        });
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          target,
          actorId,
          buildModerationNotice(action, false, false),
        );
        return { action, success: true as const, data: updated };
      }

      case "UNFREEZE": {
        const updated = await tx.conversation.update({
          where: { id: contentId },
          data: { isFrozen: false },
          select: { id: true, isFrozen: true },
        });
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          target,
          actorId,
          buildModerationNotice(action, false, false),
        );
        await tx.appeal.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: {
            status: "ACTIONED",
            reviewedById: actorId,
            reviewedAt: new Date(),
          },
        });
        return { action, success: true as const, data: updated };
      }

      case "DISMISS_REPORTS": {
        await tx.conversation.update({
          where: { id: contentId },
          data: { reportCount: 0 },
        });
        await tx.report.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: { status: "DISMISSED" },
        });
        return { action, success: true as const, data: { id: contentId } };
      }

      case "DISMISS_APPEAL": {
        const updated = await tx.conversation.update({
          where: { id: contentId },
          data: { hasActiveAppeal: false },
          select: { id: true, hasActiveAppeal: true },
        });
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          target,
          actorId,
          {
            type: "APPEAL_REJECTED",
            title: "Your appeal was reviewed",
            body: "Moderators reviewed your appeal and decided to keep the group frozen.",
          },
        );
        return { action, success: true as const, data: updated };
      }

      default:
        throw new Error(`Unknown moderation action: ${action}`);
    }
  });
}

// -----------------------------------------------------------------------------
// moderateContent — admin-facing server action dispatching to freeze, delete,
// or dismiss reports inside a single atomic transaction (RULE 3).
// -----------------------------------------------------------------------------
export async function moderateContent(
  action: ModerationAction,
  contentType: string,
  contentId: string,
) {
  const auth = await getActiveUser("Log in to continue.");
  if (auth.frozen) return { success: false as const, message: auth.message };
  const user = auth.user;

  const { isUserAdmin } = await import("@/lib/auth");
  if (!(await isUserAdmin(user.id))) {
    throw new Error("Not authorized.");
  }

  /**
   * The author of the row being moderated, captured out of the per-action
   * branches below so the cache purge after the transaction can name them.
   * Moderation acts on somebody else's content, so this is deliberately the
   * target's id and never the moderator's.
   */
  let moderatedAuthorId: string | null | undefined;
  let recoveredProfile = false;

  try {
    // Freeze-only entities have their own lifecycle and no cached list tag.
    if (FREEZE_ONLY_CONTENT_TYPES.has(contentType)) {
      return await moderateConversation(action, contentId, user.id);
    }

    const isCommentType = Object.prototype.hasOwnProperty.call(
      commentModelMap,
      contentType,
    );
    const commentEntry = isCommentType ? commentModelMap[contentType] : undefined;
    const entry = commentEntry ? undefined : modelMap[contentType];
    if (!entry && !commentEntry) throw new Error("Invalid content type");

    const result = await prisma.$transaction(async (tx) => {
      const getDelegate = (modelName: string): ModelDelegate => {
        const delegate = (tx as unknown as Record<string, ModelDelegate>)[
          modelName
        ];
        if (!delegate) throw new Error(`Invalid model delegate: ${modelName}`);
        return delegate;
      };

      const txCommentEntry = commentEntry ? { model: commentEntry.model } : undefined;
      const txEntry = entry ? { model: entry.model } : undefined;
      const txCommentDelegate = txCommentEntry
        ? getDelegate(txCommentEntry.model)
        : undefined;
      const txEntryDelegate = txEntry ? getDelegate(txEntry.model) : undefined;

      if (commentEntry) {
      // --- Comment moderation (soft delete, RULE 4) ---
      // Comments now carry isDeleted / isFrozen columns, so they support the
      // same FREEZE / UNFREEZE / DELETE / RECOVER / DISMISS_REPORTS matrix as
      // every other content type. Rows are never destroyed.
      const entity = (await txCommentDelegate!.findUnique({
        where: { id: contentId },
        select: { id: true, isDeleted: true, isFrozen: true },
      })) as { id: string; isDeleted: boolean; isFrozen: boolean } | null;
      if (!entity) throw new Error("Content not found");

      switch (action) {
        case "FREEZE": {
          const updated = (await txCommentDelegate!.update({
            where: { id: contentId },
            data: { isFrozen: true },
          })) as { id: string; isFrozen: boolean; isDeleted: boolean };
          // Notify the comment author and link to the post it belongs to.
          const frozenCommentTarget = await resolveModerationTarget(tx, {
            contentType,
            contentId,
            commentModel: commentEntry.model,
          });
          const frozenCommentNotice = buildModerationNotice(action, true, false);
          await notifyModerationTarget(
            tx as unknown as ModerationTx,
            frozenCommentTarget,
            user.id,
            frozenCommentNotice,
          );
          return { action, success: true, data: updated };
        }

        case "UNFREEZE": {
          const updated = (await txCommentDelegate!.update({
            where: { id: contentId },
            data: { isFrozen: false },
          })) as { id: string; isFrozen: boolean; isDeleted: boolean };
          // Notify the comment author and link to the post it belongs to.
          const unfrozenCommentTarget = await resolveModerationTarget(tx, {
            contentType,
            contentId,
            commentModel: commentEntry.model,
          });
          const unfrozenCommentNotice = buildModerationNotice(action, true, false);
          await notifyModerationTarget(
            tx as unknown as ModerationTx,
            unfrozenCommentTarget,
            user.id,
            unfrozenCommentNotice,
          );
          return { action, success: true, data: updated };
        }

        case "DELETE": {
          // Soft-delete (RULE 4) + freeze + dismiss pending reports. For a
          // first-time delete, reverse the author's vote-derived reputation
          // and decrement the parent counters — mirroring the user-initiated
          // delete flow in deleteCommentTransaction.
          const full = (await txCommentDelegate!.findUnique({
            where: { id: contentId },
            select: { ...COMMENT_MODERATION_SELECT, content: true },
          })) as {
            id: string;
            totalVotes: number;
            authorId: string | null;
            parentId: string | null;
            content: string;
          } | null;
          moderatedAuthorId = full?.authorId;
          if (!full) throw new Error("Content not found");

          if (!entity.isDeleted) {
            if (full.authorId && full.totalVotes !== 0) {
              await tx.user.update({
                where: { id: full.authorId },
                data: { reputation: { decrement: full.totalVotes } },
              });
            }
            if (full.parentId) {
              await txCommentDelegate!.update({
                where: { id: full.parentId },
                data: { totalReplies: { decrement: 1 } },
              });
            } else {
              const parent = await resolveCommentParent(
                tx,
                commentEntry.model,
                contentType,
                contentId,
              );
              if (parent && !parent.isDeleted) {
                await parent.model.update({
                  where: { id: parent.id },
                  data: { totalComments: { decrement: 1 } },
                });
              }
            }
          }

          const updated = (await txCommentDelegate!.update({
            where: { id: contentId },
            data: {
              isDeleted: true,
              isFrozen: true,
              deletedByType: "ADMIN",
              deletedById: user.id,
              // The pending reports are dismissed below; the materialized
              // counter has to follow, or the admin list keeps showing "1"
              // while the drawer correctly says "No pending reports".
              reportCount: 0,
            },
          })) as { id: string; isFrozen: boolean; isDeleted: boolean };
          // Hide this comment's activity so a deleted comment stops showing in
          // the activity feed at once (mirrors the user delete flow).
          const commentModuleKey = COMMENT_CONTENT_TYPE_TO_ACTIVITY[contentType];
          if (commentModuleKey && full.authorId) {
            await hideCommentActivity(tx, commentModuleKey, contentId, {
              userId: full.authorId,
              content: full.content,
            });
          }
          await tx.report.updateMany({
            where: { entityId: contentId, status: "PENDING" },
            data: { status: "DISMISSED" },
          });
          // Notify the comment author and link to the post it belongs to.
          const deletedCommentTarget = await resolveModerationTarget(tx, {
            contentType,
            contentId,
            commentModel: commentEntry.model,
          });
          const deletedCommentNotice = buildModerationNotice(action, true, false);
          await notifyModerationTarget(
            tx as unknown as ModerationTx,
            deletedCommentTarget,
            user.id,
            deletedCommentNotice,
          );
          return {
            action,
            success: true,
            data: { ...updated, reportCount: 0 },
          };
        }

        case "RECOVER": {
          // Restore a soft-deleted comment: clear the delete AND the freeze
          // that was applied alongside it, so it returns to the thread
          // exactly as it was before deletion. Reputation gained from its
          // votes is re-granted, and parent counters are restored (skipping
          // parents that are themselves soft-deleted).
          const full = (await txCommentDelegate!.findUnique({
            where: { id: contentId },
            select: { ...COMMENT_MODERATION_SELECT, content: true },
          })) as {
            id: string;
            isFrozen: boolean;
            isDeleted: boolean;
            totalVotes: number;
            authorId: string | null;
            parentId: string | null;
            content: string;
          } | null;
          moderatedAuthorId = full?.authorId;
          if (!full) throw new Error("Content not found");

          if (full.isDeleted) {
            if (full.authorId && full.totalVotes !== 0) {
              await tx.user.update({
                where: { id: full.authorId },
                data: { reputation: { increment: full.totalVotes } },
              });
            }
            // Restore the parent's materialized counters. Replies restore
            // totalReplies on their parent comment; top-level comments
            // restore totalComments on their parent post/article.
            if (full.parentId) {
              await txCommentDelegate!.update({
                where: { id: full.parentId },
                data: { totalReplies: { increment: 1 } },
              });
            } else {
              const parent = await resolveCommentParent(
                tx,
                commentEntry.model,
                contentType,
                contentId,
              );
              if (parent && parent.isDeleted === false) {
                await parent.model.update({
                  where: { id: parent.id },
                  data: { totalComments: { increment: 1 } },
                });
              }
            }
          }

          const updated = (await txCommentDelegate!.update({
            where: { id: contentId },
            data: {
              isDeleted: false,
              isFrozen: false,
              deletedByType: null,
              deletedById: null,
              hasActiveAppeal: false,
            },
          })) as { id: string; isFrozen: boolean; isDeleted: boolean };
          // Re-show this comment's activity now that it is recovered.
          const recoverCommentModuleKey = COMMENT_CONTENT_TYPE_TO_ACTIVITY[contentType];
          if (recoverCommentModuleKey && full.authorId) {
            await restoreCommentActivity(tx, recoverCommentModuleKey, contentId, {
              userId: full.authorId,
              content: full.content,
            });
          }
          await tx.appeal.updateMany({
            where: { entityId: contentId, status: "PENDING" },
            data: { status: "ACTIONED", reviewedById: user.id, reviewedAt: new Date() },
          });
          // Notify the comment author and link to the post it belongs to.
          const recoveredCommentTarget = await resolveModerationTarget(tx, {
            contentType,
            contentId,
            commentModel: commentEntry.model,
          });
          const recoveredCommentNotice = buildModerationNotice(action, true, false);
          await notifyModerationTarget(
            tx as unknown as ModerationTx,
            recoveredCommentTarget,
            user.id,
            recoveredCommentNotice,
          );
          return { action, success: true, data: updated };
        }

        case "DISMISS_REPORTS": {
          await txCommentDelegate!.update({
            where: { id: contentId },
            data: { reportCount: 0 },
          });
          await tx.report.updateMany({
            where: { entityId: contentId, status: "PENDING" },
            data: { status: "DISMISSED" },
          });
          return {
            action,
            success: true,
            data: { id: contentId, reportCount: 0 },
          };
        }

        case "DISMISS_APPEAL": {
          // Acknowledge the owner's appeal: clear the flag so the content
          // returns to a normal moderated state (admins can then re-decide).
          const updated = (await txCommentDelegate!.update({
            where: { id: contentId },
            data: { hasActiveAppeal: false },
          })) as { id: string; hasActiveAppeal: boolean };
          await tx.appeal.updateMany({
            where: { entityId: contentId, status: "PENDING" },
            data: { status: "DISMISSED", reviewedById: user.id, reviewedAt: new Date() },
          });
          // Notify the comment author that their appeal was declined and link
          // to the post the comment belongs to.
          const appealCommentTarget = await resolveModerationTarget(tx, {
            contentType,
            contentId,
            commentModel: commentEntry.model,
          });
          await notifyModerationTarget(
            tx as unknown as ModerationTx,
            appealCommentTarget,
            user.id,
            {
              type: "APPEAL_REJECTED",
              title: "Your appeal was reviewed",
              body: "Moderators reviewed your appeal and decided to keep the content frozen.",
            },
          );
          return { action, success: true, data: updated };
        }

        default:
          throw new Error(`Unknown moderation action: ${action}`);
      }
    }

    if (!entry) throw new Error("Invalid entry");

    // Whether this content type carries the content columns (`totalVotes`,
    // `authorId`). Derived from the model map rather than from the presence of
    // a count field: gating the select on `AUTHOR_COUNT_FIELD` is what let a
    // missing map key silently disable the reputation reversal.
    const isContentRow = modelMap[contentType]?.model !== "user";

    const entity = (await txEntryDelegate!.findUnique({
      where: { id: contentId },
      select: {
        id: true,
        isFrozen: true,
        isDeleted: true,
        ...(isContentRow ? { authorId: true } : {}),
      },
    })) as {
      id: string;
      isFrozen: boolean;
      isDeleted: boolean;
      authorId?: string | null;
    } | null;

    if (!entity) throw new Error("Content not found");

    // Every action below changes a flag that is part of the cached list
    // payload, so remember whose profile tabs to purge after the transaction.
    // The user row IS the profile, so its id stands in for the author id.
    moderatedAuthorId =
      contentType === "SCHOLAR_PROFILE"
        ? contentId
        : (entity.authorId ?? moderatedAuthorId);

    const countField = AUTHOR_COUNT_FIELD[contentType];
    // Anonymous content never incremented the author counter, so it must not
    // decrement / restore it either. Reputation is still reversed: anonymous
    // authors still earn votes.
    const skipsCountForAnonymity = (isAnonymous?: boolean) =>
      ANONYMOUS_CONTENT_TYPES.has(contentType) && !!isAnonymous;

    switch (action) {
      case "FREEZE": {
        // Freeze the content and notify the owner. SCHOLAR_PROFILE resolves
        // to the User model (the owner = the user themselves), so the target
        // resolver handles recipient + the /scholars link for us.
        const updated = (await txEntryDelegate!.update({
          where: { id: contentId },
          data: { isFrozen: true },
        })) as { id: string; isFrozen: boolean; isDeleted: boolean };
        const frozenTarget = await resolveModerationTarget(tx, {
          contentType,
          contentId,
          model: entry.model,
        });
        const frozenNotice = buildModerationNotice(action, false, frozenTarget.isProfile);
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          frozenTarget,
          user.id,
          frozenNotice,
        );
        // Return the updated row fields so the client can surgically patch
        // its React Query cache (RULE 1) instead of refetching.
        return { action, success: true, data: updated };
      }

      case "UNFREEZE": {
        const updated = (await txEntryDelegate!.update({
          where: { id: contentId },
          data: { isFrozen: false },
        })) as { id: string; isFrozen: boolean; isDeleted: boolean };
        // Always notify the owner when an admin unfreezes content (whether
        // manually or after an appeal) so they know it is active again and can
        // click through to the resource.
        const unfrozenTarget = await resolveModerationTarget(tx, {
          contentType,
          contentId,
          model: entry.model,
        });
        const unfrozenNotice = buildModerationNotice(action, false, unfrozenTarget.isProfile);
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          unfrozenTarget,
          user.id,
          unfrozenNotice,
        );
        await tx.appeal.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: { status: "ACTIONED", reviewedById: user.id, reviewedAt: new Date() },
        });
        return { action, success: true, data: updated };
      }

      case "DELETE": {
        // Soft-delete (RULE 4) + freeze + dismiss pending reports. For a
        // first-time delete, reverse the author's vote-derived reputation
        // and decrement their materialized content count — mirroring the
        // user-initiated delete flows.
        const full = (await txEntryDelegate!.findUnique({
          where: { id: contentId },
          select: {
            id: true,
            ...(isContentRow ? { totalVotes: true, authorId: true } : {}),
            ...(ANONYMOUS_CONTENT_TYPES.has(contentType)
              ? { isAnonymous: true }
              : {}),
            // Parent materialized aggregates: a recommendation moves the
            // supervisor's rating, a review moves the journal's. Anonymous rows
            // still count toward the parent (only the author counter skips).
            ...(contentType === "recommendation"
              ? { supervisorId: true, rating: true }
              : contentType === "journalReview"
                ? { journalId: true, rating: true }
                : contentType === "examQuestionAnswer"
                  ? { questionId: true, question: { select: { slug: true } } }
                  : contentType === "examQuestion"
                    ? { subjectId: true, unitId: true, paperId: true }
                    : {}),
          },
        })) as {
          id: string;
          totalVotes?: number;
          authorId?: string | null;
          isAnonymous?: boolean;
          supervisorId?: string;
          journalId?: string;
          rating?: number;
          questionId?: string;
          question?: { slug: string } | null;
          subjectId?: string;
          unitId?: string | null;
          paperId?: string | null;
        } | null;
        moderatedAuthorId = full?.authorId ?? moderatedAuthorId;
        if (!full) throw new Error("Content not found");

        if (!entity.isDeleted) {
          if (full.authorId) {
            // Reputation is vote-derived only, so it tracks `totalVotes` for
            // every content type regardless of whether it has a count field.
            if ((full.totalVotes ?? 0) !== 0) {
              await tx.user.update({
                where: { id: full.authorId },
                data: { reputation: { decrement: full.totalVotes ?? 0 } },
              });
            }
            // Counter is a separate concern: anonymous content never
            // incremented it, so it must not be decremented here.
            if (countField && !skipsCountForAnonymity(full.isAnonymous)) {
              await tx.user.update({
                where: { id: full.authorId },
                data: { [countField]: { decrement: 1 } },
              });
            }
          }

          // A recommendation/review is rated as part of its parent, so an admin
          // delete must move the parent's materialized aggregate exactly like
          // the author's own delete path. Gated on the isDeleted transition so
          // repeating DELETE cannot double-charge.
          if (contentType === "recommendation" && full.supervisorId) {
            await tx.supervisor.update({
              where: { id: full.supervisorId },
              data: {
                recommendationCount: { decrement: 1 },
                ratingSum: { decrement: full.rating ?? 0 },
              },
            });
          } else if (contentType === "journalReview" && full.journalId) {
            await tx.journal.update({
              where: { id: full.journalId },
              data: {
                reviewCount: { decrement: 1 },
                ratingSum: { decrement: full.rating ?? 0 },
              },
            });
          } else if (contentType === "examQuestionAnswer" && full.questionId) {
            await tx.examQuestion.update({
              where: { id: full.questionId },
              data: { totalAnswers: { decrement: 1 } },
            });
          } else if (contentType === "examQuestion" && full.subjectId) {
            await tx.examSubject.update({
              where: { id: full.subjectId },
              data: { questionCount: { decrement: 1 } },
            });
            if (full.unitId) {
              await tx.examSyllabusUnit.update({
                where: { id: full.unitId },
                data: { questionCount: { decrement: 1 } },
              });
            }
            if (full.paperId) {
              await tx.examPaper.update({
                where: { id: full.paperId },
                data: { questionCount: { decrement: 1 } },
              });
            }
          }
        }

        const updated = (await txEntryDelegate!.update({
          where: { id: contentId },
          data: {
            isDeleted: true,
            isFrozen: true,
            deletedByType: "ADMIN",
            deletedById: user.id,
            // Pending reports are dismissed below; reset the materialized
            // counter so the admin list and the reports drawer agree.
            reportCount: 0,
          },
        })) as { id: string; isFrozen: boolean; isDeleted: boolean };
        // Hide this content's activity so a deleted row stops showing in the
        // activity feed at once (mirrors the user delete flow).
        const contentModuleKey = CONTENT_TYPE_TO_ACTIVITY_MODULE[contentType];
        if (contentModuleKey) {
          const extra =
            contentType === "recommendation" && (full as { supervisorId?: string }).supervisorId
              ? `${(full as { supervisorId?: string }).supervisorId}/${contentId}`
              : contentType === "journalReview" && (full as { journalId?: string }).journalId
                ? `${(full as { journalId?: string }).journalId}/${contentId}`
                : contentType === "examQuestionAnswer" && full.question?.slug
                  ? `${full.question.slug}/${contentId}`
                  : undefined;
          await hideContentActivity(
              tx,
              contentModuleKey,
              contentId,
              ...(extra ? [extra] : [])
            );
        }
        await tx.report.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: { status: "DISMISSED" },
        });
        // Notify the owner and link to the deleted resource (the content page
        // or the user's profile) so they know it was removed and can appeal.
        const deletedTarget = await resolveModerationTarget(tx, {
          contentType,
          contentId,
          model: entry.model,
        });
        const deletedNotice = buildModerationNotice(action, false, deletedTarget.isProfile);
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          deletedTarget,
          user.id,
          deletedNotice,
        );
        return {
          action,
          success: true,
          data: { ...updated, reportCount: 0 },
        };
      }

      case "RECOVER": {
        // Restore a soft-deleted row: clear the tombstone AND the freeze
        // that was applied alongside the delete, so the content returns to
        // the feed exactly as it was before deletion. The reputation that
        // was reversed at delete time is re-granted, and the author's
        // materialized content count is restored.
        const full = (await txEntryDelegate!.findUnique({
          where: { id: contentId },
          select: {
            id: true,
            ...(isContentRow ? { totalVotes: true, authorId: true } : {}),
            ...(ANONYMOUS_CONTENT_TYPES.has(contentType)
              ? { isAnonymous: true }
              : {}),
            // Parent aggregates restored by the matching DELETE branch.
            ...(contentType === "recommendation"
              ? { supervisorId: true, rating: true }
              : contentType === "journalReview"
                ? { journalId: true, rating: true }
                : contentType === "examQuestionAnswer"
                  ? { questionId: true, question: { select: { slug: true } } }
                  : contentType === "examQuestion"
                    ? { subjectId: true, unitId: true, paperId: true }
                    : {}),
          },
        })) as {
          id: string;
          totalVotes?: number;
          authorId?: string | null;
          isAnonymous?: boolean;
          supervisorId?: string;
          journalId?: string;
          rating?: number;
          questionId?: string;
          question?: { slug: string } | null;
          subjectId?: string;
          unitId?: string | null;
          paperId?: string | null;
        } | null;
        moderatedAuthorId = full?.authorId ?? moderatedAuthorId;
        if (!full) throw new Error("Content not found");

        if (entity.isDeleted) {
          recoveredProfile = contentType === "SCHOLAR_PROFILE";
          if (full.authorId) {
            // Re-grant exactly what the delete reversed: the vote-derived
            // reputation for every content type…
            if ((full.totalVotes ?? 0) !== 0) {
              await tx.user.update({
                where: { id: full.authorId },
                data: { reputation: { increment: full.totalVotes ?? 0 } },
              });
            }
            // …and the author counter, but only for types that actually
            // incremented it (anonymous content never did).
            if (countField && !skipsCountForAnonymity(full.isAnonymous)) {
              await tx.user.update({
                where: { id: full.authorId },
                data: { [countField]: { increment: 1 } },
              });
            }
          }

          // Restore what the admin DELETE removed from the parent aggregate.
          // Gated on the isDeleted transition so a repeated RECOVER is a no-op.
          if (contentType === "recommendation" && full.supervisorId) {
            await tx.supervisor.update({
              where: { id: full.supervisorId },
              data: {
                recommendationCount: { increment: 1 },
                ratingSum: { increment: full.rating ?? 0 },
              },
            });
          } else if (contentType === "journalReview" && full.journalId) {
            await tx.journal.update({
              where: { id: full.journalId },
              data: {
                reviewCount: { increment: 1 },
                ratingSum: { increment: full.rating ?? 0 },
              },
            });
          } else if (contentType === "examQuestionAnswer" && full.questionId) {
            await tx.examQuestion.update({
              where: { id: full.questionId },
              data: { totalAnswers: { increment: 1 } },
            });
          } else if (contentType === "examQuestion" && full.subjectId) {
            await tx.examSubject.update({
              where: { id: full.subjectId },
              data: { questionCount: { increment: 1 } },
            });
            if (full.unitId) {
              await tx.examSyllabusUnit.update({
                where: { id: full.unitId },
                data: { questionCount: { increment: 1 } },
              });
            }
            if (full.paperId) {
              await tx.examPaper.update({
                where: { id: full.paperId },
                data: { questionCount: { increment: 1 } },
              });
            }
          }
        }

        const updated = (await txEntryDelegate!.update({
          where: { id: contentId },
          data: {
            isDeleted: false,
            isFrozen: false,
            hasActiveAppeal: false,
            deletedByType: null,
            deletedById: null,
          },
        })) as { id: string; isFrozen: boolean; isDeleted: boolean };
        // Re-show this content's activity now that it is recovered.
        const recoverContentModuleKey = CONTENT_TYPE_TO_ACTIVITY_MODULE[contentType];
        if (recoverContentModuleKey) {
          const extra =
            contentType === "recommendation" && (full as { supervisorId?: string }).supervisorId
              ? `${(full as { supervisorId?: string }).supervisorId}/${contentId}`
              : contentType === "journalReview" && (full as { journalId?: string }).journalId
                ? `${(full as { journalId?: string }).journalId}/${contentId}`
                : contentType === "examQuestionAnswer" && full.question?.slug
                  ? `${full.question.slug}/${contentId}`
                  : undefined;
          await restoreContentActivity(
            tx,
            recoverContentModuleKey,
            contentId,
            ...(extra ? [extra] : [])
          );
        }
        await tx.appeal.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: { status: "ACTIONED", reviewedById: user.id, reviewedAt: new Date() },
        });
        // Notify the owner and link to the recovered resource so they know it
        // is live again.
        const recoveredTarget = await resolveModerationTarget(tx, {
          contentType,
          contentId,
          model: entry.model,
        });
        const recoveredNotice = buildModerationNotice(action, false, recoveredTarget.isProfile);
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          recoveredTarget,
          user.id,
          recoveredNotice,
        );
        return { action, success: true, data: updated };
      }

      case "DISMISS_REPORTS": {
        await txEntryDelegate!.update({
          where: { id: contentId },
          data: { reportCount: 0 },
        });
        await tx.report.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: { status: "DISMISSED" },
        });
        return { action, success: true, data: { id: contentId } };
      }

      case "DISMISS_APPEAL": {
        // Acknowledge the owner's appeal: clear the flag so the content
        // returns to a normal moderated state (admins can then re-decide).
        const updated = (await txEntryDelegate!.update({
          where: { id: contentId },
          data: { hasActiveAppeal: false },
        })) as { id: string; hasActiveAppeal: boolean };
        // Notify the owner that their appeal was declined and link back to
        // the resource (content page or profile).
        const appealRejectedTarget = await resolveModerationTarget(tx, {
          contentType,
          contentId,
          model: entry.model,
        });
        await notifyModerationTarget(
          tx as unknown as ModerationTx,
          appealRejectedTarget,
          user.id,
          {
            type: "APPEAL_REJECTED",
            title: "Your appeal was reviewed",
            body: "Moderators reviewed your appeal and decided to keep the content frozen.",
          },
        );
        await tx.appeal.updateMany({
          where: { entityId: contentId, status: "PENDING" },
          data: { status: "DISMISSED", reviewedById: user.id, reviewedAt: new Date() },
        });
        return { action, success: true, data: updated };
      }

      default:
        throw new Error(`Unknown moderation action: ${action}`);
    }
  });

  // Every moderation action that changes `isDeleted` / `isFrozen` edits data
  // that is baked into the cached list payload, so its tag must be purged
  // immediately rather than left to the 5-minute TTL. The map covers every
  // top-level content type; comment keys are absent because comment bodies only
  // appear on uncached detail pages. `moderatedAuthorId` names the author whose
  // profile tabs changed — not the moderator's.
  const listKey = MODERATION_LIST_KEY[contentType];
  if (
    listKey &&
    (action === "FREEZE" ||
      action === "UNFREEZE" ||
      action === "DELETE" ||
      action === "RECOVER")
  ) {
    revalidateContent(listKey, moderatedAuthorId);
  }

  if (recoveredProfile) {
    const recoveredUser = await prisma.user.findUnique({
      where: { id: contentId },
      select: { email: true, name: true },
    });
    if (recoveredUser?.email) {
      void sendAccountRecoveredEmail({
        recipientEmail: recoveredUser.email,
        recipientName: recoveredUser.name,
      }).catch((error) => {
        reportError("Account recovery email error:", error);
      });
    }
  }

  return result;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Moderation action failed.";
    // Server Action = RPC trust boundary: `{ cause }` would carry Prisma and
    // database internals into the client's error, so only a message is rethrown.
    // This is the guide's own "Drop when" case for js/error-cause.
    throw new Error(`Failed to ${action.toLowerCase()} content: ${message}`);
  }
}

// -----------------------------------------------------------------------------
// getReportCount — cached helper for server components (RULE 2: Zero-Compute).
// -----------------------------------------------------------------------------
export const getReportCount = cache(
  async (entityId: string, mod: ReportModule): Promise<number> => {
    const config = MODULE_MODEL_MAP[mod];
    if (!config) return 0;

    const result = await config.delegate.findUnique({
      where: { id: entityId },
      select: { [config.reportCountField]: true },
    });

    return (result as { reportCount?: number } | null)?.reportCount ?? 0;
  },
);
