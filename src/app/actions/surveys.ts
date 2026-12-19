"use server";

import type { SurveyWithAuthor } from "@/types/cards";

import {
  loadContentPage,
  revalidateContent,
} from "@/lib/tri-split/modules/registry";
import { revalidateBookmarkersForDeletedContent } from "@/lib/tri-split/modules/profile-tab";
import { hideContentActivity } from "@/lib/activity";

import { cache } from "react";

import prisma from "@/lib/db";
import { resolvePostDeletePermission } from "@/lib/deletion";
import { Prisma, SurveyQuestionType } from "@prisma/client";
import type { SurveyMatrixMode, SurveyQuestionInput } from "@/types/survey";
import { getCurrentUser, getActiveUser, requireCurrentUser, isAuthorizedOrAdmin, isUserAdmin } from "@/lib/auth";
import {
  checkRateLimit,
  enforceRateLimit,
  getRequestIpKey,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { headers } from "next/headers";
import { verifySurveyResponseTurnstile } from "@/lib/turnstile";
import { TURNSTILE_FAILED_MESSAGE } from "@/constants/turnstile";
import { readFormValue, readOptionalFormValue, assertRichTextWithinLimit } from "@/lib/form";
import { notifyFollowersOfActivity, notifyUserById, deleteAllNotificationsForContent } from "@/lib/notifications";
import { COMMENT_PAGE_SIZE, MAX_SURVEY_DESCRIPTION, MAX_SURVEY_CONSENT_TEXT, MAX_SURVEY_BLOCKS, MAX_MATRIX_COLUMNS, MAX_SURVEY_QUESTION_OPTION, MAX_SURVEY_QUESTION_TITLE, MAX_SURVEY_LINEAR_SCALE_VALUE, NEW_QUESTION_ID_PREFIX } from "@/lib/constants";
import { VISIBLE_PARENT_COMMENT_WHERE } from "@/lib/comment-visibility";
import { parseSkipLogic, computeSkippedQuestionIds } from "@/lib/surveys/logic";
import { redactRespondentIdentity } from "@/lib/surveys/export";
import { revalidateProfileContent } from "@/lib/tri-split/modules/profile-tab";
import type { SurveyBlockInput } from "@/types/survey";

const MAX_RESPONSE_DURATION_MS = 24 * 60 * 60 * 1000;

const SURVEY_PRIVACY_VALUES = ["ANONYMOUS", "NON_ANONYMOUS", "HYBRID"] as const;
type SurveyPrivacy = (typeof SURVEY_PRIVACY_VALUES)[number];

/**
 * Normalize the submitted privacy mode. Guests have no account to link, so a
 * survey that accepts guests cannot promise non-anonymous responses: fall back
 * to HYBRID, where signed-in respondents still choose and guests are anonymous.
 */
function resolveSurveyPrivacy(raw: string, loginRequired: boolean): SurveyPrivacy {
  const privacy = (SURVEY_PRIVACY_VALUES as readonly string[]).includes(raw)
    ? (raw as SurveyPrivacy)
    : "HYBRID";
  return !loginRequired && privacy === "NON_ANONYMOUS" ? "HYBRID" : privacy;
}

/** Clamp a client-supplied consent statement before persisting. */
function sanitizeConsentText(raw: FormDataEntryValue | null): string | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  return text ? text.slice(0, MAX_SURVEY_CONSENT_TEXT) : null;
}

function validateLinearScaleBounds(questions: SurveyQuestionInput[]) {
  for (const question of questions) {
    if (question.type !== "LINEAR_SCALE") continue;
    const min = question.minValue ?? 1;
    const max = question.maxValue ?? 10;
    if (
      min < 1 ||
      max < min ||
      max > MAX_SURVEY_LINEAR_SCALE_VALUE
    ) {
      throw new Error(
        `Linear scale values must be between 1 and ${MAX_SURVEY_LINEAR_SCALE_VALUE}, with the maximum at least the minimum.`,
      );
    }
  }
}

/** Parse + validate the block list submitted by the builder. */
function parseBlockInputs(json: string | null): SurveyBlockInput[] {
  if (!json) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Invalid blocks payload.");
  }
  if (!Array.isArray(parsed)) throw new Error("Invalid blocks payload.");
  if (parsed.length > MAX_SURVEY_BLOCKS) {
    throw new Error(`A survey may have at most ${MAX_SURVEY_BLOCKS} blocks.`);
  }
  return parsed.map((block, i) => {
    const b = block as SurveyBlockInput;
    const title = typeof b.title === "string" ? b.title.trim() : "";
    if (!title) throw new Error("Block title is required.");
    return {
      id: typeof b.id === "string" && b.id ? b.id : undefined,
      title: title.slice(0, MAX_SURVEY_QUESTION_TITLE),
      order: Number.isInteger(b.order) ? b.order : i,
      randomizeOrder: b.randomizeOrder === true,
    };
  });
}

function sanitizeSkipLogic(raw: unknown): Prisma.InputJsonValue | null {
  const rules = parseSkipLogic(raw);
  if (rules.length === 0) return null;
  return rules.map((rule) => ({
    operator: rule.operator,
    value: rule.value.slice(0, MAX_SURVEY_QUESTION_OPTION),
    skipToOrder: rule.skipToOrder,
  })) as Prisma.InputJsonValue;
}

function sanitizeColumnLabels(raw: unknown): Prisma.InputJsonValue | null {
  if (!Array.isArray(raw)) return null;
  const labels = raw
    .filter((label): label is string => typeof label === "string")
    .map((label) => label.slice(0, MAX_SURVEY_QUESTION_OPTION))
    .slice(0, MAX_MATRIX_COLUMNS);
  return labels.length > 0 ? (labels as Prisma.InputJsonValue) : null;
}

/**
 * Persisted per-question academic fields. `blockId` is remapped by the caller
 * from builder-local block ids to real SurveyBlock ids via `blockIdMap`.
 */
function buildQuestionExtras(
  question: {
    shuffleOptions?: boolean;
    skipLogic?: unknown;
    columnLabels?: unknown;
    matrixMode?: SurveyMatrixMode;
    blockId?: string | null;
  },
  blockIdMap: Map<string, string>,
): Pick<
  Prisma.SurveyQuestionUncheckedCreateInput,
  "shuffleOptions" | "skipLogic" | "columnLabels" | "matrixMode" | "blockId"
> {
  const extras: Pick<
    Prisma.SurveyQuestionUncheckedCreateInput,
    "shuffleOptions" | "skipLogic" | "columnLabels" | "matrixMode" | "blockId"
  > = {
    shuffleOptions: question.shuffleOptions === true,
    matrixMode: question.matrixMode === "MULTIPLE" ? "MULTIPLE" : "SINGLE",
    blockId: question.blockId ? blockIdMap.get(question.blockId) : null,
  };
  const skipLogic = sanitizeSkipLogic(question.skipLogic);
  if (skipLogic !== null) extras.skipLogic = skipLogic;
  const columnLabels = sanitizeColumnLabels(question.columnLabels);
  if (columnLabels !== null) extras.columnLabels = columnLabels;
  return extras;
}

/**
 * Loads one page of research survey rows for the
 * *current* viewer.
 *
 * Identity comes from the session, server-side — never from a client argument.
 * (This loader used to accept `userId` from the browser, so any caller could
 * read another user's vote / bookmark / follow state.)
 *
 * The cached viewer-agnostic batch plus the single-statement live overlay live
 * in `@/lib/tri-split/modules/registry`.
 */
export async function getSurveys(
  q?: string,
  limit = 10,
  cursor?: string,
) {
  return loadContentPage("RESEARCH_SURVEY", { query: q, pageSize: limit, cursor }) as Promise<
  SurveyWithAuthor[]
>;
}

export const getSurvey = cache(async (id: string, userId?: string) => {
  return prisma.researchSurvey.findUnique({
    where: { id, isDeleted: false },
    select: {
      id: true,
      title: true,
      description: true,
      privacy: true,
      shareData: true,
      loginRequired: true,
      consentRequired: true,
      consentText: true,
      authorId: true,
      createdAt: true,
      updatedAt: true,
      editedAt: true,
      status: true,
      isDeleted: true,
      deletedByType: true,
      totalVotes: true,
      totalBookmarks: true,
      isFrozen: true,
      hasActiveAppeal: true,
      totalComments: true,
      totalResponses: true,
      totalQuestions: true,
      totalBlocks: true,
      trendingScore: true,
      author: {
        select: {
          id: true,
          name: true,
          handle: true,
          avatarUrl: true, institutionVerifiedAt: true,
          followers: userId
            ? {
                where: { followerId: userId },
                select: { followerId: true },
              }
            : false,
        },
      },
      questions: {
        where: { archivedAt: null },
        orderBy: { order: "asc" },
        include: {
          options: {
            where: { archivedAt: null },
            orderBy: { order: "asc" },
          },
        },
      },
      blocks: {
        orderBy: { order: "asc" },
      },
      comments: {
        where: VISIBLE_PARENT_COMMENT_WHERE,
        // LAZY PAGINATION: first page of parents only; replies load on demand.
        take: COMMENT_PAGE_SIZE + 1,
        select: {
          isDeleted: true,
          isFrozen: true,
          hasActiveAppeal: true,
          deletedByType: true,
          id: true,
          content: true,
          createdAt: true,
          updatedAt: true,
          editedAt: true,
          parentId: true,
          authorId: true,
          totalVotes: true,
          totalReplies: true,
          author: {
            select: {
              id: true,
              name: true,
              handle: true,
              avatarUrl: true, institutionVerifiedAt: true,
            },
          },
          votes: userId
            ? { where: { userId }, select: { voteType: true } }
            : false,
          mentions: true,
        },
        orderBy: { createdAt: "desc" },
      },
      votes: userId ? { where: { userId }, select: { voteType: true } } : false,
      bookmarks: userId ? { where: { userId }, select: { id: true } } : false,
    },
  });
});

export async function getSurveyResponse(surveyId: string, userId: string) {
  const currentUser = await getCurrentUser();
  if (!currentUser || currentUser.id !== userId) return null;

  return prisma.surveyResponse.findFirst({
    where: {
      surveyId,
      respondentId: userId,
    },
    include: {
      answers: true,
    },
  });
}

export async function createSurvey(formData: FormData) {
  const auth = await getActiveUser("Please log in to create a survey.");
  if (auth.frozen) return { success: false, error: auth.message, message: auth.message };
  const user = auth.user;
  const writeLimit = await enforceRateLimit({ namespace: "survey:create", key: user.id, limit: 10, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const title = readFormValue(formData, "title");
  const description = readOptionalFormValue(formData, "description");
  const loginRequired = formData.get("loginRequired") !== "false";
  const privacy = resolveSurveyPrivacy(
    readFormValue(formData, "privacy"),
    loginRequired,
  );
  const shareData = formData.get("shareData") === "true";
  const questionsJson = readFormValue(formData, "questions");
  const consentRequired = formData.get("consentRequired") === "true";
  const consentText = sanitizeConsentText(formData.get("consentText"));

  if (!title) throw new Error("Title is required");
  if (!questionsJson) throw new Error("Questions are required");

  // Rich-text description: validate the plain-text length only and store the
  // full HTML payload (never slice HTML).
  assertRichTextWithinLimit(description ?? "", MAX_SURVEY_DESCRIPTION, "Survey description");

  const questions = JSON.parse(questionsJson) as SurveyQuestionInput[];
  validateLinearScaleBounds(questions);
  const blocks = parseBlockInputs(readOptionalFormValue(formData, "blocks"));
  const questionCount = questions.length;
  const blocksCount = blocks.length;

  const survey = await prisma.$transaction(async (tx) => {
    const newSurvey = await tx.researchSurvey.create({
      data: {
        title,
        description,
        privacy,
        shareData,
        loginRequired,
        authorId: user.id,
        consentRequired,
        consentText,
        totalQuestions: questionCount,
        totalBlocks: blocksCount,
      },
    });

    // Blocks are created first so builder-local block ids on questions can be
    // remapped to real SurveyBlock ids before the questions are written.
    const blockIdMap = new Map<string, string>();
    for (const block of blocks) {
      const created = await tx.surveyBlock.create({
        data: {
          surveyId: newSurvey.id,
          title: block.title,
          order: block.order,
          randomizeOrder: block.randomizeOrder,
        },
      });
      if (block.id) blockIdMap.set(block.id, created.id);
    }

    await tx.surveyQuestion.createMany({
      data: questions.map((q) => ({
        surveyId: newSurvey.id,
        type: q.type as SurveyQuestionType,
        title: q.title,
        required: q.required,
        order: q.order,
        minValue: q.minValue ?? null,
        maxValue: q.maxValue ?? null,
        ...buildQuestionExtras(q, blockIdMap),
      })),
    });

    // Options cannot be nested in createMany — create them per question.
    const savedQuestions = await tx.surveyQuestion.findMany({
      where: { surveyId: newSurvey.id },
      select: { id: true, order: true },
    });
    const savedByOrder = new Map(savedQuestions.map((q) => [q.order, q.id]));

    for (const q of questions) {
      if (!q.options?.length) continue;
      const questionId = savedByOrder.get(q.order);
      if (!questionId) continue;
      await tx.surveyQuestionOption.createMany({
        data: q.options.map(({ value, label, order }) => ({
          questionId,
          value,
          label,
          order,
        })),
      });
    }

    const complete = await tx.researchSurvey.findUniqueOrThrow({
      where: { id: newSurvey.id },
      include: {
        author: true,
        votes: true,
        questions: { include: { options: true } },
      },
    });

 await tx.user.update({
   where: { id: user.id },
   data: { surveyCount: { increment: 1 } },
 });

    await tx.userActivity.create({
      data: {
        userId: user.id,
        action: "PUBLISHED",
        moduleType: "RESEARCH_SURVEY",
        entityId: newSurvey.id,
        entityTitle: newSurvey.title,
      },
    });

    return complete;
  });

  await notifyFollowersOfActivity({
    actorId: user.id,
    type: "content-published",
    targetType: "survey",
    targetId: survey.id,
    title: `${user.email?.split("@")[0] || "Someone"} created a new survey`,
    body: title,
  });

  // Purge the cached survey pages: publish must be visible at once.
  revalidateContent("RESEARCH_SURVEY", user.id);

  return { success: true, data: survey };
}

export async function updateSurvey(formData: FormData, surveyId: string) {
  // Frozen owners may edit (to correct content before appealing).
  const user = await requireCurrentUser("Log in to edit this survey.");
  const writeLimit = await enforceRateLimit({ namespace: "survey:edit", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const survey = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: {
      authorId: true,
      isDeleted: true,
      title: true,
      description: true,
      privacy: true,
      shareData: true,
      loginRequired: true,
      consentRequired: true,
      consentText: true,
    },
  });
  if (!survey) {
    throw new Error("Survey not found.");
  }
  if (!(await isAuthorizedOrAdmin(survey.authorId, user.id)))
    throw new Error("Not authorized to edit this survey.");

  try {
  const title = readFormValue(formData, "title");
  const description = readOptionalFormValue(formData, "description");
  const loginRequired = formData.get("loginRequired") !== "false";
  const privacy = resolveSurveyPrivacy(
    readFormValue(formData, "privacy"),
    loginRequired,
  );
  const shareData = formData.get("shareData") === "true";
  const questionsJson = readFormValue(formData, "questions");
  const consentRequired = formData.get("consentRequired") === "true";
  const consentText = sanitizeConsentText(formData.get("consentText"));

  if (!title) throw new Error("Title is required");

  // Rich-text description: validate the plain-text length only and store the
  // full HTML payload (never slice HTML).
  assertRichTextWithinLimit(description ?? "", MAX_SURVEY_DESCRIPTION, "Survey description");

  const questions = questionsJson
    ? (JSON.parse(questionsJson) as SurveyQuestionInput[])
    : [];
  validateLinearScaleBounds(questions);
  const blocks = parseBlockInputs(readOptionalFormValue(formData, "blocks"));

  const submittedIds = questions.flatMap((question) =>
    question.id ? [question.id] : [],
  );
  const submittedIdSet = new Set(submittedIds);
  if (submittedIdSet.size !== submittedIds.length) {
    throw new Error("Each survey question may only be submitted once.");
  }

  await prisma.$transaction(async (tx) => {
    const existingQuestions = await tx.surveyQuestion.findMany({
      where: { surveyId, archivedAt: null },
      select: {
        id: true,
        title: true,
        type: true,
        required: true,
        order: true,
        minValue: true,
        maxValue: true,
        shuffleOptions: true,
        skipLogic: true,
        columnLabels: true,
        matrixMode: true,
        blockId: true,
        clientKey: true,
        options: { where: { archivedAt: null } },
        totalAnswers: true,
      },
    });
    const existingById = new Map(
      existingQuestions.map((question) => [question.id, question]),
    );
    // Builder-local ("new_") ids are persisted as clientKey so a replayed submit
    // resolves to the row it already created instead of duplicating it.
    const existingByClientKey = new Map(
      existingQuestions
        .filter((question) => question.clientKey)
        .map((question) => [question.clientKey as string, question]),
    );

    // Block diff: update existing, create new, hard-delete removed (blocks
    // carry no response data; questions detach via onDelete: SetNull).
    const existingBlocks = await tx.surveyBlock.findMany({
      where: { surveyId },
      select: {
        id: true,
        title: true,
        order: true,
        randomizeOrder: true,
        clientKey: true,
      },
    });
    const existingBlockIds = new Set(existingBlocks.map((b) => b.id));
    const existingBlockById = new Map(existingBlocks.map((b) => [b.id, b]));
    const existingBlockByClientKey = new Map(
      existingBlocks
        .filter((b) => b.clientKey)
        .map((b) => [b.clientKey as string, b]),
    );
    // Only persisted ids count as "still present"; builder-local ids are new.
    const submittedBlockIds = new Set(
      blocks.flatMap((b) =>
        b.id && !b.id.startsWith(NEW_QUESTION_ID_PREFIX) ? [b.id] : [],
      ),
    );

    const blockIdMap = new Map<string, string>();
    for (const block of blocks) {
      const isNewBlock =
        !!block.id && block.id.startsWith(NEW_QUESTION_ID_PREFIX);
      const existing = block.id
        ? isNewBlock
          ? existingBlockByClientKey.get(block.id)
          : existingBlockById.get(block.id)
        : undefined;

      if (existing) {
        await tx.surveyBlock.update({
          where: { id: existing.id },
          data: {
            title: block.title,
            order: block.order,
            randomizeOrder: block.randomizeOrder,
          },
        });
        if (block.id) blockIdMap.set(block.id, existing.id);
      } else {
        const created = await tx.surveyBlock.create({
          data: {
            surveyId,
            title: block.title,
            order: block.order,
            randomizeOrder: block.randomizeOrder,
            ...(isNewBlock && block.id ? { clientKey: block.id } : {}),
          },
        });
        if (block.id) blockIdMap.set(block.id, created.id);
      }
    }
    const removedBlockIds = [...existingBlockIds].filter(
      (id) => !submittedBlockIds.has(id),
    );
    if (removedBlockIds.length > 0) {
      await tx.surveyBlock.deleteMany({
        where: { id: { in: removedBlockIds } },
      });
    }

    for (const question of questions) {
      // A "new_" id is a builder-local key for a question that does not exist in
      // the database yet, so it is resolved by clientKey (which also makes a
      // replayed submit idempotent). Any other id must resolve to a persisted
      // question, so a concurrent edit that removed one is still surfaced.
      const isNewQuestion =
        !!question.id && question.id.startsWith(NEW_QUESTION_ID_PREFIX);
      const existing = question.id
        ? isNewQuestion
          ? existingByClientKey.get(question.id)
          : existingById.get(question.id)
        : undefined;

      if (question.id && !existing && !isNewQuestion) {
        throw new Error(
          "One of the survey questions is no longer available to edit.",
        );
      }
      if (
        existing &&
        existing.type !== question.type &&
        existing.totalAnswers > 0
      ) {
        throw new Error(
          `Cannot change the type of \"${existing.title}\" because it already has responses.`,
        );
      }

      if (!existing) {
        await tx.surveyQuestion.create({
          data: {
            surveyId,
            ...(isNewQuestion && question.id
              ? { clientKey: question.id }
              : {}),
            type: question.type as SurveyQuestionType,
            title: question.title,
            required: question.required,
            order: question.order,
            minValue: question.minValue,
            maxValue: question.maxValue,
            ...buildQuestionExtras(question, blockIdMap),
            options: question.options?.length
              ? {
                  create: question.options.map(({ value, label, order }) => ({
                    value,
                    label,
                    order,
                  })),
                }
              : undefined,
          },
        });
        continue;
      }

      await tx.surveyQuestion.update({
        where: { id: existing.id },
        data: {
          type: question.type as SurveyQuestionType,
          title: question.title,
          required: question.required,
          order: question.order,
          minValue: question.minValue,
          maxValue: question.maxValue,
          ...buildQuestionExtras(question, blockIdMap),
        },
      });

      const submittedOptionIds = new Set(
        question.options?.flatMap((option) => (option.id ? [option.id] : [])) ??
          [],
      );
      const existingOptionsById = new Map(
        existing.options.map((option) => [option.id, option]),
      );
      // Options added during this builder session carry no id, so match them by
      // their stable `value`. Without this, re-saving a question that was just
      // created (matched by clientKey) would recreate its options every time.
      const existingOptionsByValue = new Map(
        existing.options.map((option) => [option.value, option]),
      );

      for (const option of question.options ?? []) {
        const existingOption = option.id
          ? existingOptionsById.get(option.id)
          : existingOptionsByValue.get(option.value);
        if (option.id && !existingOption) {
          throw new Error(
            `An option in \"${existing.title}\" is no longer available to edit.`,
          );
        }
        if (existingOption) {
          await tx.surveyQuestionOption.update({
            where: { id: existingOption.id },
            data: {
              value: option.value,
              label: option.label,
              order: option.order,
            },
          });
        } else {
          await tx.surveyQuestionOption.create({
            data: {
              questionId: existing.id,
              value: option.value,
              label: option.label,
              order: option.order,
            },
          });
        }
      }

      const removedOptionIds = existing.options
        .filter((option) => !submittedOptionIds.has(option.id))
        .map((option) => option.id);
      if (removedOptionIds.length) {
        await tx.surveyQuestionOption.updateMany({
          where: { id: { in: removedOptionIds } },
          data: { archivedAt: new Date() },
        });
      }
    }

    const removedQuestions = existingQuestions.filter(
      (question) => !submittedIdSet.has(question.id),
    );
    for (const question of removedQuestions) {
      if (question.totalAnswers > 0) {
        await tx.surveyQuestion.update({
          where: { id: question.id },
          data: {
            archivedAt: new Date(),
            options: {
              updateMany: { where: {}, data: { archivedAt: new Date() } },
            },
          },
        });
      } else {
        await tx.surveyQuestion.delete({ where: { id: question.id } });
      }
    }

    // Timestamp integrity (Rule 3.5): only stamp `editedAt` when the submitted
    // content actually differs from what is stored. Resubmitting an unchanged
    // survey (e.g. after a failed attempt) must not mark it as "Edited".
    const stableJson = (value: unknown) => JSON.stringify(value ?? null);
    const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

    const submittedQuestionSignatures = new Map(
      questions
        .toSorted(byOrder)
        .map((q) => [
          q.id ?? `new:${q.order}`,
          stableJson({
            type: q.type,
            title: q.title,
            required: q.required,
            order: q.order,
            minValue: q.minValue ?? null,
            maxValue: q.maxValue ?? null,
            shuffleOptions: q.shuffleOptions === true,
            matrixMode: q.matrixMode,
            blockId: q.blockId ? (blockIdMap.get(q.blockId) ?? null) : null,
            skipLogic: stableJson(sanitizeSkipLogic(q.skipLogic)),
            columnLabels: stableJson(sanitizeColumnLabels(q.columnLabels)),
            options: (q.options ?? [])
              .toSorted(byOrder)
              .map((o) => [o.value, o.label, o.order]),
          }),
        ]),
    );
    const existingQuestionSignatures = new Map(
      existingQuestions
        .toSorted(byOrder)
        .map((q) => [
          q.id,
          stableJson({
            type: q.type,
            title: q.title,
            required: q.required,
            order: q.order,
            minValue: q.minValue ?? null,
            maxValue: q.maxValue ?? null,
            shuffleOptions: q.shuffleOptions === true,
            matrixMode: q.matrixMode,
            blockId: q.blockId ?? null,
            skipLogic: stableJson(sanitizeSkipLogic(q.skipLogic)),
            columnLabels: stableJson(sanitizeColumnLabels(q.columnLabels)),
            options: [...q.options]
              .sort(byOrder)
              .map((o) => [o.value, o.label, o.order]),
          }),
        ]),
    );
    const questionsChanged =
      submittedQuestionSignatures.size !== existingQuestionSignatures.size ||
      [...submittedQuestionSignatures].some(
        ([id, signature]) => existingQuestionSignatures.get(id) !== signature,
      );

    const blocksChanged =
      blocks.length !== existingBlocks.length ||
      blocks.some((b) => {
        const existing = b.id ? existingBlockById.get(b.id) : undefined;
        return (
          !existing ||
          existing.title !== b.title ||
          existing.order !== b.order ||
          existing.randomizeOrder !== b.randomizeOrder
        );
      });

    const sanitizedConsent = sanitizeConsentText(consentText);
    const metaChanged =
      title !== survey.title ||
      (description ?? null) !== (survey.description ?? null) ||
      privacy !== survey.privacy ||
      shareData !== survey.shareData ||
      loginRequired !== survey.loginRequired ||
      consentRequired !== survey.consentRequired ||
      (sanitizedConsent ?? null) !== (survey.consentText ?? null);

    const contentChanged = questionsChanged || blocksChanged || metaChanged;

    const newQuestionCount = questions.length;
    const newBlocksCount = blocks.length;

    await tx.researchSurvey.update({
      where: { id: surveyId },
      data: {
        title,
        description,
        privacy,
        shareData,
        loginRequired,
        consentRequired,
        consentText,
        totalQuestions: newQuestionCount,
        totalBlocks: newBlocksCount,
        ...(contentChanged ? { editedAt: new Date() } : {}),
      },
    });
  });
  } catch (err) {
    // Surface the real validation message (e.g. "Cannot change the type of X
    // because it already has responses.") — thrown action errors are stripped
    // to a generic digest in production builds.
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Failed to update survey.",
    };
  }

  const updatedSurvey = await getSurvey(surveyId, user.id);

  // Purge the cached survey pages: edit must be visible at once.
  revalidateContent("RESEARCH_SURVEY", survey.authorId);

  return { success: true, data: updatedSurvey };
}

export async function deleteSurvey(surveyId: string) {
  // Frozen owners may delete own content (read/edit/delete allowed, create blocked).
  const user = await requireCurrentUser("Log in to delete this survey.");
  const writeLimit = await enforceRateLimit({ namespace: "survey:delete", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const survey = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: { authorId: true, totalVotes: true, totalComments: true, totalResponses: true },
  });
  if (!survey) {
    throw new Error("Survey not found.");
  }
  const deletedByType = await resolvePostDeletePermission(
    user.id,
    survey.authorId,
  );

  await prisma.$transaction(async (tx) => {
    await tx.researchSurvey.update({
      where: { id: surveyId },
      data: { isDeleted: true, deletedByType, deletedById: user.id },
    });

     await tx.user.update({
       where: { id: survey.authorId },
       data: { surveyCount: { decrement: 1 } },
     });

     if (survey.totalVotes !== 0) {
      await tx.user.update({
        where: { id: survey.authorId },
        data: { reputation: { decrement: survey.totalVotes } },
      });
    }

    // Hide this content's activity so a deleted survey stops appearing in
    // anyone's activity feed at once (not after the cache TTL).
    await hideContentActivity(tx, "RESEARCH_SURVEY", surveyId)

    // Delete every notification pointing at this survey and its comments.
    await deleteAllNotificationsForContent(tx, "RESEARCH_SURVEY", surveyId)
  });

  // Purge the cached survey pages: soft delete must be visible at once.
  revalidateContent("RESEARCH_SURVEY", survey.authorId);

  // Purge every bookmarker's Bookmarks tab so a soft-deleted survey stops
  // inflating their bookmark count or showing a phantom "show more" arrow.
  await revalidateBookmarkersForDeletedContent("RESEARCH_SURVEY", surveyId);

  return { success: true, data: { deletedId: surveyId, isDeleted: true as const, deletedByType, totalComments: survey.totalComments, totalResponses: survey.totalResponses } };
}

export async function closeSurvey(surveyId: string) {
  const user = await requireCurrentUser("Log in to close this survey.");
  const writeLimit = await enforceRateLimit({ namespace: "survey:edit", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const survey = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: { authorId: true },
  });
  if (!survey) {
    throw new Error("Survey not found.");
  }
  if (!(await isAuthorizedOrAdmin(survey.authorId, user.id)))
    throw new Error("Not authorized.");

  const updatedSurvey = await prisma.researchSurvey.update({
    where: { id: surveyId },
    data: { status: "CLOSED" },
    include: {
      author: true,
      votes: true,
      questions: { include: { options: true } },
    },
  });
  // Purge the cached survey pages: close must be visible at once.
  revalidateContent("RESEARCH_SURVEY", survey.authorId);

  return { success: true, data: updatedSurvey };
}

export async function reopenSurvey(surveyId: string) {
  const user = await requireCurrentUser("Log in to reopen this survey.");
  const writeLimit = await enforceRateLimit({ namespace: "survey:edit", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const survey = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: { authorId: true },
  });
  if (!survey) {
    throw new Error("Survey not found.");
  }
  if (!(await isAuthorizedOrAdmin(survey.authorId, user.id)))
    throw new Error("Not authorized.");

  const updatedSurvey = await prisma.researchSurvey.update({
    where: { id: surveyId },
    data: { status: "OPEN" },
    include: {
      author: true,
      votes: true,
      questions: { include: { options: true } },
    },
  });
  // Purge the cached survey pages: reopen must be visible at once.
  revalidateContent("RESEARCH_SURVEY", survey.authorId);

  return { success: true, data: updatedSurvey };
}

export async function toggleShareData(surveyId: string) {
  const user = await requireCurrentUser("Log in to manage this survey.");
  const writeLimit = await enforceRateLimit({ namespace: "survey:edit", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const survey = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: { authorId: true, shareData: true },
  });
  if (!survey) {
    throw new Error("Survey not found.");
  }
  if (!(await isAuthorizedOrAdmin(survey.authorId, user.id)))
    throw new Error("Not authorized.");

  const updatedSurvey = await prisma.researchSurvey.update({
    where: { id: surveyId },
    data: { shareData: !survey.shareData },
    select: {
      status: true,
      shareData: true,
    },
  });

  // Purge the cached survey pages: share-data toggle must be visible at once.
  revalidateContent("RESEARCH_SURVEY", survey.authorId);

  return { success: true, data: updatedSurvey };
}

export async function submitSurveyResponse(
  formData: FormData,
  surveyId: string,
) {
  const currentUser = await getCurrentUser();

  if (currentUser) {
    let auth;
    try {
      auth = await getActiveUser("Log in to submit a survey response.");
    } catch {
      return { error: "UNAUTHORIZED" };
    }
    if (auth.frozen) {
      return { success: false, error: auth.message, message: auth.message };
    }
  }

  // Guests are rate-limited per IP because there is no account to key on;
  // signed-in respondents keep the tighter per-account limit. Turnstile is the
  // primary bot gate for the guest path, so the IP limit can be looser without
  // punishing a shared campus NAT.
  const headersList = await headers();
  const responseRateLimit = await checkRateLimit({
    namespace: currentUser ? "survey:response" : "survey:response:guest",
    key: currentUser ? currentUser.id : getRequestIpKey(headersList),
    limit: currentUser ? 30 : 60,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!responseRateLimit.allowed) {
    return {
      error: responseRateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  // Guests have no account to link, so their responses are always anonymous.
  const isAnonymous = currentUser
    ? formData.get("isAnonymous") === "true"
    : true;

  // IRB CONSENT GATE: enforce server-side, never trust the client toggle.
  const consented = formData.get("consented") === "true";

  // RESPONSE METADATA: startedAt comes from the client form mount so
  // completion duration is derivable; clamped to a sane window to prevent
  // garbage data (future timestamps or multi-day staleness).
  const completedAt = new Date();
  const startedAtMs = Date.parse(String(formData.get("startedAt") ?? ""));
  const startedAt =
    Number.isFinite(startedAtMs) &&
    startedAtMs <= completedAt.getTime() + 5 * 60 * 1000 &&
    completedAt.getTime() - startedAtMs <= MAX_RESPONSE_DURATION_MS
      ? new Date(startedAtMs)
      : completedAt;
  const parsedSeed = Number.parseInt(String(formData.get("seed") ?? ""), 10);
  const randomizationSeed =
    Number.isInteger(parsedSeed) && parsedSeed > 0 && parsedSeed < 2 ** 31
      ? parsedSeed
      : null;

  const answersJson = readFormValue(formData, "answers");
  if (!answersJson) throw new Error("Answers are required");

  // 1. Parse the initial FormData string
  const rawAnswers = JSON.parse(answersJson) as Array<{
    questionId: string;
    value: string;
  }>;

  // 2. Format the values for Prisma JSONB
  const parsedAnswers = rawAnswers.map((ans) => {
    let finalValue: Prisma.InputJsonValue = ans.value;

    // Try to parse stringified arrays (from checkboxes) into real JS arrays.
    // This allows Prisma to save them as native JSON arrays in PostgreSQL.
    try {
      const parsed = JSON.parse(ans.value);
      if (typeof parsed === "object" && parsed !== null) {
        finalValue = parsed;
      }
    } catch {
      // It's a normal text string (Short text, radio, etc.), leave it alone
    }

    return {
      questionId: ans.questionId,
      value: finalValue,
    };
  });

  // SKIP LOGIC (server-side re-validation): the client hides skipped
  // questions for UX, but the server is the source of truth — answers to
  // questions hidden by an earlier trigger's rule are pruned so the dataset
  // stays analytically clean ("not applicable", never "missing").
  const surveyForValidation = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: {
      // Read so the cache purge below can name the survey author, whose profile
      // Content tab embeds this survey's `totalResponses`.
      authorId: true,
      isDeleted: true,
      title: true,
      privacy: true,
      loginRequired: true,
      consentRequired: true,
      questions: {
        where: { archivedAt: null },
        select: { id: true, order: true, skipLogic: true },
      },
    },
  });
  if (!surveyForValidation) {
    return { error: "This survey is no longer available." };
  }
  if (surveyForValidation.isDeleted) {
    return { error: "This survey has been deleted and no longer accepts responses." };
  }
  // A survey that requires an account refuses guests here, after the read that
  // tells us which mode it is in. The client only ever sees this when the
  // author flipped the setting while the form was open.
  if (surveyForValidation.loginRequired && !currentUser) {
    return { error: "UNAUTHORIZED" };
  }
  if (!currentUser) {
    const turnstileToken = readFormValue(formData, "turnstileToken");
    if (!(await verifySurveyResponseTurnstile(turnstileToken))) {
      return { error: TURNSTILE_FAILED_MESSAGE };
    }
  }
  if (surveyForValidation.consentRequired && !consented) {
    return { error: "CONSENT_REQUIRED" };
  }

  let validatedAnswers = parsedAnswers;
  if (surveyForValidation.questions.some((q) => q.skipLogic != null)) {
    const valueById = new Map(parsedAnswers.map((a) => [a.questionId, a.value]));
    const skippedIds = computeSkippedQuestionIds(
      surveyForValidation.questions,
      (id) => valueById.get(id),
    );
    if (skippedIds.size > 0) {
      validatedAnswers = parsedAnswers.filter((a) => !skippedIds.has(a.questionId));
    }
  }
  const answers = validatedAnswers;

  const activeQuestionCount = await prisma.surveyQuestion.count({
    where: {
      surveyId,
      archivedAt: null,
      id: { in: answers.map((answer) => answer.questionId) },
    },
  });
  if (
    activeQuestionCount !==
    new Set(answers.map((answer) => answer.questionId)).size
  ) {
    return {
      error:
        "This survey changed before your response was submitted. Please refresh and try again.",
    };
  }

  // Signed-in respondents get the one-response-per-survey upsert. Guests have
  // no identity to key on, so every guest submission is a new response.
  const existingResponse = currentUser
    ? await prisma.surveyResponse.findFirst({
        where: {
          surveyId,
          respondentId: currentUser.id,
        },
      })
    : null;

  if (existingResponse) {
    const updatedResponse = await prisma.$transaction(async (tx) => {
      // Retain answers to archived questions as historical data, while
      // replacing responses to questions that remain active in the form.
      const deletedAnswers = await tx.surveyAnswer.findMany({
        where: {
          responseId: existingResponse.id,
          question: { archivedAt: null },
        },
        select: { questionId: true },
      });
      await tx.surveyAnswer.deleteMany({
        where: {
          responseId: existingResponse.id,
          question: { archivedAt: null },
        },
      });
      const response = await tx.surveyResponse.update({
        where: { id: existingResponse.id },
        data: {
          isAnonymous,
          ...(surveyForValidation.consentRequired &&
          consented &&
          existingResponse.consentedAt === null
            ? { consentedAt: completedAt }
            : {}),
          editedAt: completedAt,
          randomizationSeed,
          answers: {
            create: answers.map((a) => ({
              question: { connect: { id: a.questionId } },
              value: a.value,
            })),
          },
        },
        include: { answers: true },
      });

      const newQuestionIds = [...new Set(answers.map((a) => a.questionId))];
      const deletedQuestionIds = [
        ...new Set(deletedAnswers.map((a) => a.questionId)),
      ];
      const newQuestionIdSet = new Set(newQuestionIds);
      const deletedQuestionIdSet = new Set(deletedQuestionIds);
      const questionsToDecrement = deletedQuestionIds.filter(
        (id) => !newQuestionIdSet.has(id),
      );
      const questionsToIncrement = newQuestionIds.filter(
        (id) => !deletedQuestionIdSet.has(id),
      );

      if (questionsToIncrement.length > 0) {
        await tx.surveyQuestion.updateMany({
          where: { id: { in: questionsToIncrement } },
          data: { totalAnswers: { increment: 1 } },
        });
      }
      if (questionsToDecrement.length > 0) {
        await tx.surveyQuestion.updateMany({
          where: { id: { in: questionsToDecrement } },
          data: { totalAnswers: { decrement: 1 } },
        });
      }

      return response;
    });

    return { success: true, data: updatedResponse };
  }

  const uniqueQuestionIds = [...new Set(answers.map((a) => a.questionId))];

  const newResponse = await prisma.$transaction(async (tx) => {
    const response = await tx.surveyResponse.create({
      data: {
        surveyId,
        // Signed-in respondents are linked so they can retrieve and edit their
        // own response later. Guests have no account, so the row is anonymous
        // by construction (respondentId null, isAnonymous true).
        respondentId: currentUser?.id ?? null,
        isAnonymous,
        ...(surveyForValidation.consentRequired && consented
          ? { consentedAt: completedAt }
          : {}),
        startedAt,
        completedAt,
        randomizationSeed,
        answers: {
          create: answers.map((a) => ({
            question: { connect: { id: a.questionId } },
            value: a.value,
          })),
        },
      },
      include: { answers: true },
    });

    // RULE 3: Atomic transaction — all counter updates together with create
    await tx.researchSurvey.update({
      where: { id: surveyId },
      data: { totalResponses: { increment: 1 } },
    });

    await tx.surveyQuestion.updateMany({
      where: { id: { in: uniqueQuestionIds } },
      data: { totalAnswers: { increment: 1 } },
    });

    // Participation activity and notifications belong to an identifiable
    // respondent. Survey participation does not grant reputation. Guest
    // responses have no account to update and no one to notify the author
    // about.
    if (currentUser) {
      await tx.user.update({
        where: { id: currentUser.id },
        data: { surveyParticipationCount: { increment: 1 } },
      });

      await tx.userActivity.create({
        data: {
          userId: currentUser.id,
          action: "PARTICIPATED",
          moduleType: "RESEARCH_SURVEY",
          entityId: surveyId,
          entityTitle: surveyForValidation.title,
        },
      });
    }

    return response;
  });

  // Tell the survey author someone participated. Anonymous responses — either
  // the per-response flag or survey-level ANONYMOUS privacy — must never reveal
  // the respondent, so they stay silent (same rule as the results/export
  // redaction). `notifyUserById` also skips a self-response.
  if (currentUser && !isAnonymous && surveyForValidation.privacy !== "ANONYMOUS") {
    await notifyUserById({
      recipientId: surveyForValidation.authorId,
      actorId: currentUser.id,
      type: "survey-response",
      targetType: "survey",
      targetId: surveyId,
      // Actor-prefixed like the follower fan-out below, so a clustered row can
      // read "Ada and 2 others participated in a survey".
      title: "Someone participated in a survey",
      body: surveyForValidation.title,
    });
    await notifyFollowersOfActivity({
      actorId: currentUser.id,
      type: "survey-response",
      targetType: "survey",
      targetId: surveyId,
      title: "Someone participated in a survey",
      body: surveyForValidation.title,
    });
  }

  // Purge the cached survey pages: new response (totalResponses is on the card)
  // must be visible at once. `totalResponses` is also part of the row embedded
  // in the survey author's own profile Content tab, so name them here — the
  // respondent is a different scholar and their tab is untouched.
  revalidateContent("RESEARCH_SURVEY", surveyForValidation.authorId);
  if (currentUser) revalidateProfileContent(currentUser.id);

  return { success: true, data: newResponse };
}

export async function getSurveyResponses(surveyId: string, userId?: string) {
  const currentUser = await getCurrentUser();
  if (!currentUser || currentUser.id !== userId) return null;

  const survey = await prisma.researchSurvey.findUnique({
    where: { id: surveyId },
    select: { authorId: true, privacy: true },
  });
  if (!survey) return null;
  if (survey.authorId !== userId) return null;

  const responses = await prisma.surveyResponse.findMany({
    where: { surveyId },
    include: {
      respondent: {
        select: { id: true, name: true, handle: true, avatarUrl: true, institutionVerifiedAt: true },
      },
      answers: {
        include: {
          question: {
            select: { id: true, title: true, type: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // ANONYMITY IS NOT OPTIONAL FOR THE AUTHOR EITHER. The CSV/XLSX export
  // path has always blanked identity for anonymous responses; this sibling
  // read path returned full identity (name, handle, avatar, verification
  // badge — and the raw respondentId in the row) regardless of the
  // isAnonymous flag. For human-subjects research that is an ethics
  // exposure, not a display bug. Redaction is shared with the export
  // (`redactRespondentIdentity`) so the rule exists in exactly one place.
  // Survey-level ANONYMOUS privacy forces it even if a client submitted
  // isAnonymous=false.
  const forceAnonymous = survey.privacy === "ANONYMOUS";
  return responses.map((response) =>
    redactRespondentIdentity(response, forceAnonymous),
  );
}

export async function getSurveyResults(surveyId: string) {
  const survey = await prisma.researchSurvey.findUnique({
    // Deleted surveys retain their response data. The survey content remains
    // hidden by the shared card/detail shells, while authorized viewers may
    // still inspect the preserved results.
    where: { id: surveyId },
    select: {
      id: true,
      title: true,
      authorId: true,
      shareData: true,
      totalResponses: true,
      questions: {
        orderBy: { order: "asc" },
        include: {
          options: { orderBy: { order: "asc" } },
          answers: true,
        },
      },
    },
  });
  if (!survey) return null;

  const currentUser = await getCurrentUser();
  const isAdmin = currentUser ? await isUserAdmin(currentUser.id) : false;
  if (!survey.shareData && survey.authorId !== currentUser?.id && !isAdmin) {
    return null;
  }

  return survey;
}
