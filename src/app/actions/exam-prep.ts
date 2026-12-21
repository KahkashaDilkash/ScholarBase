"use server";

import { reportError } from "@/lib/report-error";

import { cache } from "react";
import { revalidateTag } from "next/cache";
import { Prisma, type ExamType } from "@prisma/client";
import prisma from "@/lib/db";
import { getActiveUser, getCurrentUser, isAuthorizedOrAdmin, isUserAdmin, requireCurrentUser } from "@/lib/auth";
import { checkRateLimit, RATE_LIMIT_DEGRADED_ERROR, RATE_LIMIT_ERROR } from "@/lib/rate-limit";
import { isSearchableQuery } from "@/lib/search-guard";
import { allowSearchRequest } from "@/lib/search-rate-limit";
import { resolvePostDeletePermission } from "@/lib/deletion";
import { hideContentActivity } from "@/lib/activity";
import {
  deleteAllNotificationsForContent,
  notifyFollowersOfActivity,
  notifyUserById,
} from "@/lib/notifications";
import {
  COMMENT_PAGE_SIZE,
  MAX_QUESTION_ANSWER,
  MAX_QUESTION_EXPLANATION,
  MAX_QUESTION_STEM,
} from "@/lib/constants";
import { assertRichTextWithinLimit } from "@/lib/form";
import { stripHtmlTags } from "@/lib/html";
import { promoteContentImages } from "@/lib/content-images";
import { VISIBLE_PARENT_COMMENT_WHERE } from "@/lib/comment-visibility";
import {
  revalidateBookmarkersForDeletedContent,
  revalidateProfileContent,
} from "@/lib/tri-split/modules/profile-tab";
import {
  loadContentPage,
  revalidateContent,
} from "@/lib/tri-split/modules/registry";
import { normalizePageSize } from "@/lib/tri-split/cache";
import { CARD_AUTHOR_SELECT } from "@/lib/tri-split/card-relations";
import {
  buildQuestionSlug,
  createExamQuestionSchema,
  createQuestionAnswerSchema,
  gradeMockAttempt,
  isQuestionIndexable,
  normalizeQuestionOptions,
  startMockAttemptSchema,
  submitMockAttemptSchema,
  updateExamQuestionSchema,
  updateQuestionAnswerSchema,
  validateQuestionOptionsAndKey,
} from "@/lib/exam-prep/validation";
import { INITIAL_SYLLABUS_SUBJECTS } from "@/lib/exam-prep/syllabus";

async function ensureSyllabusSeeded() {
  for (const subj of INITIAL_SYLLABUS_SUBJECTS) {
    const subjectRow = await prisma.examSubject.upsert({
      where: { slug: subj.slug },
      update: {},
      create: {
        examType: subj.examType,
        paperKind: subj.paperKind,
        code: subj.code,
        name: subj.name,
        slug: subj.slug,
      },
    });
    for (const unit of subj.units) {
      await prisma.examSyllabusUnit.upsert({
        where: {
          subjectId_unitNumber: {
            subjectId: subjectRow.id,
            unitNumber: unit.unitNumber,
          },
        },
        update: {},
        create: {
          subjectId: subjectRow.id,
          unitNumber: unit.unitNumber,
          code: unit.code,
          title: unit.title,
          slug: unit.slug,
          topics: [...unit.topics],
        },
      });
    }
  }
}

export const getExamSubjectsWithUnits = cache(async () => {
  const querySubjects = () =>
    prisma.examSubject.findMany({
      where: { isActive: true },
      orderBy: [{ paperKind: "asc" }, { code: "asc" }],
      // No relational `_count`: the filter chips do not need a live COUNT over
      // ExamQuestion on every Learning Zone request (AGENTS.md read rules).
      include: {
        units: {
          orderBy: { unitNumber: "asc" },
        },
      },
    });

  let subjects = await querySubjects();
  if (subjects.length === 0) {
    try {
      await ensureSyllabusSeeded();
      subjects = await querySubjects();
    } catch (err) {
      reportError("[ensureSyllabusSeeded] failed:", err);
    }
  }
  return subjects;
});

export async function getPublishedExamPapers(filters?: {
  subjectSlug?: string;
  examType?: string;
}) {
  return prisma.examPaper.findMany({
    where: {
      isPublished: true,
      ...(filters?.subjectSlug ? { subject: { slug: filters.subjectSlug } } : {}),
      ...(filters?.examType ? { examType: filters.examType as ExamType } : {}),
    },
    orderBy: [{ year: "desc" }, { createdAt: "desc" }],
    include: {
      subject: { select: { id: true, name: true, slug: true, code: true, paperKind: true } },
    },
    take: 50,
  });
}

/**
 * Paginated, searchable paper list for the CBT Mocks tab.
 *
 * The tab used to load one `take: 50` batch and render it all with no search
 * or subject filter, which silently hid paper 51+ as the bank grew. This uses
 * the same cursor pattern as every other list (id cursor, 10 rows a page) and
 * keeps search/filters server-side so the client never downloads hundreds of
 * rows to filter them locally.
 */
export async function getExamPaperPage(params: {
  q?: string;
  examType?: string;
  subjectSlug?: string;
  limit?: number;
  cursor?: string;
}) {
  const q = isSearchableQuery(params.q) ? params.q!.trim() : undefined;
  const examType = params.examType?.trim() || undefined;
  const subjectSlug = params.subjectSlug?.trim() || undefined;

  // Only a real text search spends the shared search budget. Structured
  // subject filtering is ordinary browsing and must not be rate-limited.
  if (q) {
    const viewer = await getCurrentUser();
    if (!(await allowSearchRequest("exam-papers", viewer?.id))) {
      return { items: [], hasMore: false };
    }
  }

  const take = normalizePageSize(params.limit);
  const where: Prisma.ExamPaperWhereInput = {
    isPublished: true,
    ...(examType ? { examType: examType as ExamType } : {}),
    ...(subjectSlug ? { subject: { slug: subjectSlug } } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { session: { contains: q, mode: "insensitive" } },
            { shift: { contains: q, mode: "insensitive" } },
            { subject: { name: { contains: q, mode: "insensitive" } } },
            ...(/^\d{4}$/.test(q) ? [{ year: Number(q) }] : []),
          ],
        }
      : {}),
  };

  const papers = await prisma.examPaper.findMany({
    where,
    orderBy: [{ year: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    include: {
      subject: { select: { id: true, name: true, slug: true, code: true, paperKind: true } },
    },
  });

  const hasMore = papers.length > take;
  return { items: hasMore ? papers.slice(0, take) : papers, hasMore };
}

export async function getExamQuestions(params: {
  q?: string;
  subjectSlug?: string;
  unitSlug?: string;
  paperSlug?: string;
  status?: string;
  examType?: string;
  limit?: number;
  cursor?: string;
}) {
  return loadContentPage("EXAM_QUESTION", {
    query: params.q,
    pageSize: params.limit,
    cursor: params.cursor,
    examType: params.examType,
    subjectSlug: params.subjectSlug,
    unitSlug: params.unitSlug,
    paperSlug: params.paperSlug,
    status: params.status,
  });
}

export const getExamQuestionBySlugOrId = cache(
  async (slugOrId: string, viewerId?: string | null) => {
    const question = await prisma.examQuestion.findFirst({
      where: {
        isDeleted: false,
        OR: [{ slug: slugOrId }, { id: slugOrId }],
      },
      include: {
        author: {
          select: {
            ...CARD_AUTHOR_SELECT,
            ...(viewerId
              ? {
                  followers: {
                    where: { followerId: viewerId },
                    select: { followerId: true },
                  },
                }
              : {}),
          },
        },
        subject: { select: { id: true, name: true, slug: true, code: true, paperKind: true } },
        unit: { select: { id: true, unitNumber: true, code: true, title: true, slug: true } },
        paper: { select: { id: true, title: true, slug: true, year: true, session: true, shift: true } },
        questionGroup: {
          select: { id: true, title: true, stimulusText: true, imageUrl: true, imageAlt: true },
        },
        ...(viewerId
          ? {
              votes: { where: { userId: viewerId }, select: { voteType: true } },
              bookmarks: { where: { userId: viewerId }, select: { id: true } },
            }
          : {}),
        comments: {
          where: VISIBLE_PARENT_COMMENT_WHERE,
          orderBy: [{ totalVotes: "desc" }, { createdAt: "desc" }],
          take: COMMENT_PAGE_SIZE,
          include: {
            author: { select: CARD_AUTHOR_SELECT },
            ...(viewerId
              ? { votes: { where: { userId: viewerId }, select: { voteType: true } } }
              : {}),
          },
        },
      },
    });

    if (!question) return null;

    const [siblings, answers] = await Promise.all([
      question.paperId && question.questionNumber
        ? prisma.examQuestion.findMany({
            where: {
              paperId: question.paperId,
              isDeleted: false,
              questionNumber: {
                in: [question.questionNumber - 1, question.questionNumber + 1],
              },
            },
            select: { slug: true, questionNumber: true },
            orderBy: { questionNumber: "asc" },
          })
        : Promise.resolve([]),
      prisma.examQuestionAnswer.findMany({
        where: { questionId: question.id, isDeleted: false },
        orderBy: [{ totalVotes: "desc" }, { createdAt: "asc" }],
        take: 50,
        select: {
          id: true,
          content: true,
          proposedOptionIds: true,
          totalVotes: true,
          isFrozen: true,
          createdAt: true,
          updatedAt: true,
          editedAt: true,
          authorId: true,
          author: { select: CARD_AUTHOR_SELECT },
          ...(viewerId
            ? { votes: { where: { userId: viewerId }, select: { voteType: true } } }
            : {}),
        },
      }),
    ]);

    const prevQuestion = siblings.find(
      (s) => s.questionNumber === (question.questionNumber ?? 0) - 1,
    );
    const nextQuestion = siblings.find(
      (s) => s.questionNumber === (question.questionNumber ?? 0) + 1,
    );

    return {
      ...question,
      prevSlug: prevQuestion?.slug ?? null,
      nextSlug: nextQuestion?.slug ?? null,
      answers,
    };
  },
);

export async function createExamQuestion(rawInput: unknown) {
  const auth = await getActiveUser("You must be signed in to post a question.");
  if (auth.frozen) {
    return {
      success: false as const,
      error: "Your account is frozen and cannot publish questions.",
    };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-question:create",
    key: user.id,
    limit: 20,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const parsed = createExamQuestionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid question payload.",
    };
  }
  const input = parsed.data;

  const subject = await prisma.examSubject.findUnique({
    where: { id: input.subjectId },
    select: { id: true, slug: true },
  });
  if (!subject) {
    return { success: false as const, error: "Selected exam subject does not exist." };
  }

  if (input.unitId) {
    const unit = await prisma.examSyllabusUnit.findFirst({
      where: { id: input.unitId, subjectId: subject.id },
      select: { id: true },
    });
    if (!unit) {
      return { success: false as const, error: "Selected syllabus unit does not belong to this subject." };
    }
  }

  const optCheck = validateQuestionOptionsAndKey(
    input.options,
    input.correctOptionIds,
    input.answerStatus,
    input.stem,
  );
  if (!optCheck.ok) {
    return { success: false as const, error: optCheck.error };
  }
  const normalizedOpts = optCheck.options;
  const normalizedCorrectIds = optCheck.correctOptionIds;

  try {
    assertRichTextWithinLimit(input.stem, MAX_QUESTION_STEM, "Question Stem");
    if (input.explanation) {
      assertRichTextWithinLimit(input.explanation, MAX_QUESTION_EXPLANATION, "Explanation");
    }
  } catch (err) {
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Content exceeds maximum length.",
    };
  }

  if (stripHtmlTags(input.stem).trim().length < 10) {
    return { success: false as const, error: "Question stem must be at least 10 characters." };
  }

  const promotedStem = await promoteContentImages({
    coverKind: "exam-question-cover",
    inlineKind: "exam-question-inline",
    imageUrl: input.imageUrl ?? null,
    html: input.stem,
    userId: user.id,
  });
  if (!promotedStem.ok) {
    return { success: false as const, error: promotedStem.error };
  }

  let publishedExplanation = input.explanation ?? null;
  if (publishedExplanation) {
    const promotedExp = await promoteContentImages({
      coverKind: "exam-question-cover",
      inlineKind: "exam-question-inline",
      html: publishedExplanation,
      userId: user.id,
    });
    if (!promotedExp.ok) {
      return { success: false as const, error: promotedExp.error };
    }
    publishedExplanation = promotedExp.publishedHtml;
  }

  const uniqueSuffix = Date.now().toString(36).slice(-5);
  const slug = buildQuestionSlug(
    subject.slug,
    stripHtmlTags(promotedStem.publishedHtml),
    input.questionNumber ? `q${input.questionNumber}-${uniqueSuffix}` : uniqueSuffix,
  );

  const indexable = isQuestionIndexable({
    stem: promotedStem.publishedHtml,
    options: normalizedOpts,
    correctOptionIds: normalizedCorrectIds,
    answerStatus: input.answerStatus,
    explanation: publishedExplanation,
    unitId: input.unitId,
  });

  const created = await prisma.$transaction(async (tx) => {
    const question = await tx.examQuestion.create({
      data: {
        slug,
        isIndexable: indexable,
        reviewStatus: input.answerStatus === "UNANSWERED" ? "NEEDS_REVIEW" : "VERIFIED",
        examType: input.examType,
        paperKind: input.paperKind,
        subjectId: subject.id,
        unitId: input.unitId ?? null,
        paperId: input.paperId ?? null,
        questionGroupId: input.questionGroupId ?? null,
        questionNumber: input.questionNumber ?? null,
        externalQuestionId: input.externalQuestionId ?? null,
        topic: input.topic ?? null,
        questionType: input.questionType,
        marks: input.marks,
        negativeMarks: input.negativeMarks,
        stem: promotedStem.publishedHtml,
        imageUrl: promotedStem.coverUrl ?? null,
        imageAlt: input.imageAlt ?? null,
        options: normalizedOpts as unknown as Prisma.InputJsonValue,
        correctOptionIds: normalizedCorrectIds,
        answerStatus: input.answerStatus,
        explanation: publishedExplanation,
        sourceNotes: input.sourceNotes ?? null,
        authorId: user.id,
      },
    });

    await tx.examSubject.update({
      where: { id: subject.id },
      data: { questionCount: { increment: 1 } },
    });
    if (input.unitId) {
      await tx.examSyllabusUnit.update({
        where: { id: input.unitId },
        data: { questionCount: { increment: 1 } },
      });
    }
    if (input.paperId) {
      await tx.examPaper.update({
        where: { id: input.paperId },
        data: { questionCount: { increment: 1 } },
      });
    }

    await tx.user.update({
      where: { id: user.id },
      data: { examQuestionCount: { increment: 1 } },
    });

    await tx.userActivity.create({
      data: {
        userId: user.id,
        action: "PUBLISHED",
        moduleType: "EXAM_QUESTION",
        entityId: question.id,
        entityTitle: stripHtmlTags(question.stem).replace(/\s+/g, " ").trim().slice(0, 120),
        contentId: question.id,
      },
    });

    return question;
  });

  revalidateContent("EXAM_QUESTION", user.id);
  revalidateTag("sitemap-content", { expire: 0 });
  void notifyFollowersOfActivity({
    actorId: user.id,
    type: "examQuestion",
    targetType: "examQuestion",
    targetId: created.id,
    title: "New practice question on Learning Zone",
    body: `posted a practice question: "${stripHtmlTags(created.stem).replace(/\s+/g, " ").trim().slice(0, 72)}"`,
  });

  return { success: true as const, data: created };
}

export async function deleteExamQuestion(questionId: string) {
  const auth = await getActiveUser("You must be signed in to delete a question.");
  if (auth.frozen) {
    return { success: false as const, error: "Frozen accounts cannot delete content." };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-question:delete",
    key: user.id,
    limit: 30,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const existing = await prisma.examQuestion.findUnique({
    where: { id: questionId },
    select: {
      id: true,
      authorId: true,
      totalVotes: true,
      isDeleted: true,
      subjectId: true,
      unitId: true,
      paperId: true,
    },
  });
  if (!existing || existing.isDeleted) {
    return { success: false as const, error: "Question not found." };
  }

  let deletedByType;
  try {
    deletedByType = await resolvePostDeletePermission(user.id, existing.authorId);
  } catch {
    return { success: false as const, error: "You do not have permission to delete this question." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.examQuestion.update({
      where: { id: questionId },
      data: {
        isDeleted: true,
        isIndexable: false,
        deletedByType,
        deletedById: user.id,
      },
    });

    await tx.examSubject.update({
      where: { id: existing.subjectId },
      data: { questionCount: { decrement: 1 } },
    });
    if (existing.unitId) {
      await tx.examSyllabusUnit.update({
        where: { id: existing.unitId },
        data: { questionCount: { decrement: 1 } },
      });
    }
    if (existing.paperId) {
      await tx.examPaper.update({
        where: { id: existing.paperId },
        data: { questionCount: { decrement: 1 } },
      });
    }

    await tx.user.update({
      where: { id: existing.authorId },
      data: {
        examQuestionCount: { decrement: 1 },
        ...(existing.totalVotes !== 0
          ? { reputation: { decrement: existing.totalVotes } }
          : {}),
      },
    });

    await hideContentActivity(tx, "EXAM_QUESTION", existing.id);
    await deleteAllNotificationsForContent(tx, "EXAM_QUESTION", existing.id);
  });

  await revalidateBookmarkersForDeletedContent("EXAM_QUESTION", existing.id);
  revalidateContent("EXAM_QUESTION", existing.authorId);
  revalidateProfileContent(existing.authorId);
  revalidateTag("sitemap-content", { expire: 0 });

  return { success: true as const, data: { id: existing.id } };
}

export async function updateExamQuestion(rawInput: unknown) {
  const auth = await getActiveUser("You must be signed in to edit a question.");
  if (auth.frozen) {
    return {
      success: false as const,
      error: "Your account is frozen and cannot edit questions.",
    };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-question:update",
    key: user.id,
    limit: 30,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const parsed = updateExamQuestionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid question payload.",
    };
  }
  const input = parsed.data;

  const existing = await prisma.examQuestion.findUnique({
    where: { id: input.questionId },
    select: {
      id: true,
      slug: true,
      authorId: true,
      isDeleted: true,
      isFrozen: true,
      canonicalQuestionId: true,
      subjectId: true,
      unitId: true,
    },
  });
  if (!existing || existing.isDeleted) {
    return { success: false as const, error: "Question not found." };
  }

  // Resolve admin status before any transaction: the cached helper hits the
  // global client and must never run inside a checked-out transaction.
  const isAdmin = await isUserAdmin(user.id);
  if (existing.authorId !== user.id && !isAdmin) {
    return {
      success: false as const,
      error: "You do not have permission to edit this question.",
    };
  }
  if (existing.isFrozen && !isAdmin) {
    return {
      success: false as const,
      error: "This question is frozen by moderators and cannot be edited.",
    };
  }

  const subject = await prisma.examSubject.findUnique({
    where: { id: input.subjectId },
    select: { id: true },
  });
  if (!subject) {
    return { success: false as const, error: "Selected exam subject does not exist." };
  }

  if (input.unitId) {
    const unit = await prisma.examSyllabusUnit.findFirst({
      where: { id: input.unitId, subjectId: subject.id },
      select: { id: true },
    });
    if (!unit) {
      return {
        success: false as const,
        error: "Selected syllabus unit does not belong to this subject.",
      };
    }
  }

  const optCheck = validateQuestionOptionsAndKey(
    input.options,
    input.correctOptionIds,
    input.answerStatus,
    input.stem,
  );
  if (!optCheck.ok) {
    return { success: false as const, error: optCheck.error };
  }
  const normalizedOpts = optCheck.options;
  const normalizedCorrectIds = optCheck.correctOptionIds;

  try {
    assertRichTextWithinLimit(input.stem, MAX_QUESTION_STEM, "Question Stem");
    if (input.explanation) {
      assertRichTextWithinLimit(input.explanation, MAX_QUESTION_EXPLANATION, "Explanation");
    }
  } catch (err) {
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Content exceeds maximum length.",
    };
  }

  if (stripHtmlTags(input.stem).trim().length < 10) {
    return { success: false as const, error: "Question stem must be at least 10 characters." };
  }

  const promotedStem = await promoteContentImages({
    coverKind: "exam-question-cover",
    inlineKind: "exam-question-inline",
    imageUrl: input.imageUrl ?? null,
    html: input.stem,
    userId: user.id,
  });
  if (!promotedStem.ok) {
    return { success: false as const, error: promotedStem.error };
  }

  let publishedExplanation = input.explanation ?? null;
  if (publishedExplanation) {
    const promotedExp = await promoteContentImages({
      coverKind: "exam-question-cover",
      inlineKind: "exam-question-inline",
      html: publishedExplanation,
      userId: user.id,
    });
    if (!promotedExp.ok) {
      return { success: false as const, error: promotedExp.error };
    }
    publishedExplanation = promotedExp.publishedHtml;
  }

  const indexable = isQuestionIndexable({
    isDeleted: false,
    isFrozen: existing.isFrozen,
    canonicalQuestionId: existing.canonicalQuestionId,
    stem: promotedStem.publishedHtml,
    options: normalizedOpts,
    correctOptionIds: normalizedCorrectIds,
    answerStatus: input.answerStatus,
    explanation: publishedExplanation,
    unitId: input.unitId,
  });

  const nextUnitId = input.unitId ?? null;
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.examQuestion.update({
      where: { id: existing.id },
      data: {
        isIndexable: indexable,
        reviewStatus: input.answerStatus === "UNANSWERED" ? "NEEDS_REVIEW" : "VERIFIED",
        paperKind: input.paperKind,
        subjectId: subject.id,
        unitId: nextUnitId,
        topic: input.topic ?? null,
        questionType: input.questionType,
        stem: promotedStem.publishedHtml,
        imageUrl: promotedStem.coverUrl ?? null,
        options: normalizedOpts as unknown as Prisma.InputJsonValue,
        correctOptionIds: normalizedCorrectIds,
        answerStatus: input.answerStatus,
        explanation: publishedExplanation,
        editedAt: new Date(),
      },
    });

    if (subject.id !== existing.subjectId) {
      await tx.examSubject.update({
        where: { id: existing.subjectId },
        data: { questionCount: { decrement: 1 } },
      });
      await tx.examSubject.update({
        where: { id: subject.id },
        data: { questionCount: { increment: 1 } },
      });
    }

    if (nextUnitId !== existing.unitId) {
      if (existing.unitId) {
        await tx.examSyllabusUnit.update({
          where: { id: existing.unitId },
          data: { questionCount: { decrement: 1 } },
        });
      }
      if (nextUnitId) {
        await tx.examSyllabusUnit.update({
          where: { id: nextUnitId },
          data: { questionCount: { increment: 1 } },
        });
      }
    }

    return row;
  });

  revalidateContent("EXAM_QUESTION", existing.authorId);
  revalidateTag("sitemap-content", { expire: 0 });

  return { success: true as const, data: updated };
}

export async function createExamQuestionAnswer(rawInput: unknown) {
  const auth = await getActiveUser("You must be signed in to post an answer.");
  if (auth.frozen) {
    return {
      success: false as const,
      error: "Your account is frozen and cannot post answers.",
    };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-question:answer:create",
    key: user.id,
    limit: 15,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const parsed = createQuestionAnswerSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid answer details.",
    };
  }
  const input = parsed.data;

  try {
    assertRichTextWithinLimit(input.content, MAX_QUESTION_ANSWER, "Answer");
  } catch (err) {
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Answer exceeds maximum length.",
    };
  }
  if (stripHtmlTags(input.content).trim().length < 10) {
    return { success: false as const, error: "Answer must be at least 10 characters." };
  }

  const question = await prisma.examQuestion.findUnique({
    where: { id: input.questionId },
    select: {
      id: true,
      slug: true,
      stem: true,
      authorId: true,
      options: true,
      isDeleted: true,
      isFrozen: true,
    },
  });
  if (!question || question.isDeleted || question.isFrozen) {
    return { success: false as const, error: "This question cannot accept answers." };
  }

  const optionIds = new Set(normalizeQuestionOptions(question.options).map((o) => o.id));
  const proposedOptionIds = [...new Set(input.proposedOptionIds)];
  if (!proposedOptionIds.every((id) => optionIds.has(id))) {
    return {
      success: false as const,
      error: "Selected proposed option does not belong to this question.",
    };
  }

  const existing = await prisma.examQuestionAnswer.findFirst({
    where: { questionId: question.id, authorId: user.id, isDeleted: false },
    select: { id: true },
  });
  if (existing) {
    return {
      success: false as const,
      error: "You already have an answer for this question. Edit your existing answer instead.",
    };
  }

  const promoted = await promoteContentImages({
    coverKind: "exam-question-cover",
    inlineKind: "exam-question-inline",
    html: input.content,
    userId: user.id,
  });
  if (!promoted.ok) {
    return { success: false as const, error: promoted.error };
  }

  let created;
  try {
    created = await prisma.$transaction(async (tx) => {
      const answer = await tx.examQuestionAnswer.create({
        data: {
          questionId: question.id,
          authorId: user.id,
          content: promoted.publishedHtml,
          proposedOptionIds,
        },
        select: {
          id: true,
          content: true,
          proposedOptionIds: true,
          totalVotes: true,
          isFrozen: true,
          createdAt: true,
          updatedAt: true,
          editedAt: true,
          authorId: true,
          author: { select: CARD_AUTHOR_SELECT },
        },
      });

      await tx.examQuestion.update({
        where: { id: question.id },
        data: { totalAnswers: { increment: 1 } },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { examQuestionAnswerCount: { increment: 1 } },
      });

      await tx.userActivity.create({
        data: {
          userId: user.id,
          action: "PUBLISHED",
          moduleType: "EXAM_QUESTION_ANSWER",
          entityId: `${question.slug}/${answer.id}`,
          entityTitle: stripHtmlTags(question.stem).slice(0, 120),
          contentId: answer.id,
        },
      });

      return answer;
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        success: false as const,
        error: "You already have an answer for this question. Edit your existing answer instead.",
      };
    }
    throw error;
  }

  revalidateContent("EXAM_QUESTION", user.id);
  revalidateProfileContent(user.id);
  revalidateTag("sitemap-content", { expire: 0 });

  if (question.authorId !== user.id) {
    await notifyUserById({
      recipientId: question.authorId,
      actorId: user.id,
      type: "exam-question-answer-created",
      targetType: "examQuestionAnswer",
      targetId: `${question.slug}/${created.id}`,
      title: `${user.email?.split("@")[0] || "Someone"} answered your practice question`,
      body: stripHtmlTags(question.stem).slice(0, 100),
    });
  }

  return { success: true as const, data: created };
}

export async function updateExamQuestionAnswer(rawInput: unknown) {
  const auth = await getActiveUser("You must be signed in to edit an answer.");
  if (auth.frozen) {
    return {
      success: false as const,
      error: "Your account is frozen and cannot edit answers.",
    };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-question:answer:update",
    key: user.id,
    limit: 20,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const parsed = updateQuestionAnswerSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid answer details.",
    };
  }
  const input = parsed.data;

  try {
    assertRichTextWithinLimit(input.content, MAX_QUESTION_ANSWER, "Answer");
  } catch (err) {
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Answer exceeds maximum length.",
    };
  }
  if (stripHtmlTags(input.content).trim().length < 10) {
    return { success: false as const, error: "Answer must be at least 10 characters." };
  }

  const existing = await prisma.examQuestionAnswer.findUnique({
    where: { id: input.answerId },
    select: {
      id: true,
      authorId: true,
      questionId: true,
      isDeleted: true,
      isFrozen: true,
      question: { select: { options: true, isDeleted: true } },
    },
  });
  if (!existing || existing.isDeleted || existing.question.isDeleted) {
    return { success: false as const, error: "Answer not found." };
  }

  const authorized = await isAuthorizedOrAdmin(existing.authorId, user.id);
  if (!authorized) {
    return { success: false as const, error: "You do not have permission to edit this answer." };
  }
  if (existing.isFrozen && !(await isUserAdmin(user.id))) {
    return {
      success: false as const,
      error: "This answer is frozen by moderators and cannot be edited.",
    };
  }

  const optionIds = new Set(normalizeQuestionOptions(existing.question.options).map((o) => o.id));
  const proposedOptionIds = [...new Set(input.proposedOptionIds)];
  if (!proposedOptionIds.every((id) => optionIds.has(id))) {
    return {
      success: false as const,
      error: "Selected proposed option does not belong to this question.",
    };
  }

  const promoted = await promoteContentImages({
    coverKind: "exam-question-cover",
    inlineKind: "exam-question-inline",
    html: input.content,
    userId: user.id,
  });
  if (!promoted.ok) {
    return { success: false as const, error: promoted.error };
  }

  const updated = await prisma.examQuestionAnswer.update({
    where: { id: existing.id },
    data: {
      content: promoted.publishedHtml,
      proposedOptionIds,
      editedAt: new Date(),
    },
    select: {
      id: true,
      content: true,
      proposedOptionIds: true,
      totalVotes: true,
      isFrozen: true,
      createdAt: true,
      updatedAt: true,
      editedAt: true,
      authorId: true,
      author: { select: CARD_AUTHOR_SELECT },
    },
  });

  revalidateContent("EXAM_QUESTION", existing.authorId);
  revalidateProfileContent(existing.authorId);
  revalidateTag("sitemap-content", { expire: 0 });

  return { success: true as const, data: updated };
}

export async function deleteExamQuestionAnswer(answerId: string) {
  const auth = await getActiveUser("You must be signed in to delete an answer.");
  if (auth.frozen) {
    return { success: false as const, error: "Frozen accounts cannot delete content." };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-question:answer:delete",
    key: user.id,
    limit: 30,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const existing = await prisma.examQuestionAnswer.findUnique({
    where: { id: answerId },
    select: {
      id: true,
      questionId: true,
      authorId: true,
      totalVotes: true,
      isDeleted: true,
      question: { select: { slug: true } },
    },
  });
  if (!existing || existing.isDeleted) {
    return { success: false as const, error: "Answer not found." };
  }

  let deletedByType;
  try {
    deletedByType = await resolvePostDeletePermission(user.id, existing.authorId);
  } catch {
    return { success: false as const, error: "You do not have permission to delete this answer." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.examQuestionAnswer.update({
      where: { id: existing.id },
      data: {
        isDeleted: true,
        deletedByType,
        deletedById: user.id,
      },
    });

    await tx.examQuestion.update({
      where: { id: existing.questionId },
      data: { totalAnswers: { decrement: 1 } },
    });

    await tx.user.update({
      where: { id: existing.authorId },
      data: {
        examQuestionAnswerCount: { decrement: 1 },
        ...(existing.totalVotes !== 0
          ? { reputation: { decrement: existing.totalVotes } }
          : {}),
      },
    });

    const compositeId = existing.question?.slug
      ? `${existing.question.slug}/${existing.id}`
      : undefined;
    await hideContentActivity(
      tx,
      "EXAM_QUESTION_ANSWER",
      existing.id,
      ...(compositeId ? [compositeId] : []),
    );
    await deleteAllNotificationsForContent(tx, "EXAM_QUESTION_ANSWER", existing.id);
  });

  revalidateContent("EXAM_QUESTION", existing.authorId);
  revalidateProfileContent(existing.authorId);
  revalidateTag("sitemap-content", { expire: 0 });

  return { success: true as const, data: { id: existing.id } };
}

export async function startMockAttempt(rawInput: unknown) {
  const auth = await getActiveUser("You must be signed in to start a timed CBT mock.");
  if (auth.frozen) {
    return { success: false as const, error: "Frozen accounts cannot start mocks." };
  }
  const user = auth.user;

  const parsed = startMockAttemptSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid mock parameters.",
    };
  }
  const input = parsed.data;

  // Fetch sanitized question payload — NEVER include correctOptionIds or
  // explanation during an active timed attempt.
  const take = input.paperId ? 150 : Math.min(input.questionCount ?? 25, 100);
  const [paper, questions] = await Promise.all([
    input.paperId
      ? prisma.examPaper.findFirst({
          where: { id: input.paperId, isPublished: true },
          select: { id: true, title: true, durationMinutes: true, subjectId: true, examType: true },
        })
      : Promise.resolve(null),
    prisma.examQuestion.findMany({
      where: {
        isDeleted: false,
        answerStatus: { not: "UNANSWERED" },
        OR: [
          { answerStatus: "DROPPED" },
          { correctOptionIds: { isEmpty: false } },
        ],
        ...(input.paperId ? { paperId: input.paperId } : {}),
        ...(input.subjectId ? { subjectId: input.subjectId } : {}),
        ...(input.unitId ? { unitId: input.unitId } : {}),
        ...(!input.paperId ? { examType: input.examType } : {}),
      },
      orderBy: input.paperId
        ? [{ questionNumber: "asc" }, { createdAt: "asc" }]
        : [{ createdAt: "desc" }],
      take,
      select: {
        id: true,
        slug: true,
        questionNumber: true,
        paperKind: true,
        questionType: true,
        marks: true,
        negativeMarks: true,
        stem: true,
        imageUrl: true,
        imageAlt: true,
        options: true,
        unit: { select: { id: true, unitNumber: true, title: true } },
        questionGroup: {
          select: { id: true, title: true, stimulusText: true, imageUrl: true, imageAlt: true },
        },
      },
    }),
  ]);

  if (questions.length === 0) {
    return {
      success: false as const,
      error:
        "No keyed questions available yet for this selection. Questions seeking answers are excluded from timed CBT mocks.",
    };
  }

  const durationLimitSeconds = paper
    ? paper.durationMinutes * 60
    : Math.max(questions.length * 72, 600);
  const maxScore = questions.reduce((sum, q) => sum + q.marks, 0);
  const examType = paper?.examType ?? input.examType;
  const subjectId = paper?.subjectId ?? input.subjectId ?? null;
  const questionPayload = questions.map((q) => ({
    ...q,
    options: normalizeQuestionOptions(q.options).map((opt) => ({
      id: opt.id,
      label: opt.label,
      text: opt.text,
      imageUrl: opt.imageUrl ?? null,
    })),
  }));

  // Reopening or reloading the same drill should resume the active attempt
  // instead of creating a new row and spending another `exam-mock:start` unit,
  // unless `fresh` was explicitly requested (e.g. clicking "Try Again").
  const existingAttempt = input.fresh
    ? null
    : await prisma.mockAttempt.findFirst({
        where: {
          userId: user.id,
          status: "IN_PROGRESS",
          mode: input.mode,
          paperId: paper?.id ?? null,
          subjectId,
          unitId: input.unitId ?? null,
          examType,
          totalQuestions: questions.length,
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, startedAt: true, durationLimitSeconds: true },
      });
  if (
    existingAttempt &&
    existingAttempt.startedAt.getTime() + existingAttempt.durationLimitSeconds * 1000 >
      Date.now()
  ) {
    return {
      success: true as const,
      data: {
        attemptId: existingAttempt.id,
        title: paper?.title ?? "Custom Practice Test",
        durationLimitSeconds: existingAttempt.durationLimitSeconds,
        questions: questionPayload,
      },
    };
  }

  const rateLimit = await checkRateLimit({
    namespace: "exam-mock:start",
    key: user.id,
    limit: 20,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const attempt = await prisma.mockAttempt.create({
    data: {
      userId: user.id,
      paperId: paper?.id ?? null,
      examType,
      subjectId,
      unitId: input.unitId ?? null,
      mode: input.mode,
      status: "IN_PROGRESS",
      totalQuestions: questions.length,
      maxScore,
      durationLimitSeconds,
    },
  });

  return {
    success: true as const,
    data: {
      attemptId: attempt.id,
      title: paper?.title ?? "Custom Practice Test",
      durationLimitSeconds,
      questions: questionPayload,
    },
  };
}

export async function submitMockAttempt(rawInput: unknown) {
  const auth = await getActiveUser("You must be signed in to submit a test.");
  if (auth.frozen) {
    return { success: false as const, error: "Frozen accounts cannot submit attempts." };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "exam-mock:submit",
    key: user.id,
    limit: 20,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  const parsed = submitMockAttemptSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid submission payload.",
    };
  }
  const input = parsed.data;

  const attempt = await prisma.mockAttempt.findUnique({
    where: { id: input.attemptId },
    select: {
      id: true,
      userId: true,
      paperId: true,
      subjectId: true,
      unitId: true,
      status: true,
      durationLimitSeconds: true,
    },
  });
  if (!attempt || attempt.userId !== user.id) {
    return { success: false as const, error: "Mock attempt not found." };
  }
  if (attempt.status !== "IN_PROGRESS") {
    return { success: true as const, data: { attemptId: attempt.id } };
  }

  const questionIds = [...new Set(input.responses.map((r) => r.questionId))];
  const questions = attempt.paperId
    ? await prisma.examQuestion.findMany({
        where: { paperId: attempt.paperId, isDeleted: false },
        select: {
          id: true,
          correctOptionIds: true,
          answerStatus: true,
          marks: true,
          negativeMarks: true,
        },
      })
    : await prisma.examQuestion.findMany({
        where: { id: { in: questionIds }, isDeleted: false },
        select: {
          id: true,
          correctOptionIds: true,
          answerStatus: true,
          marks: true,
          negativeMarks: true,
        },
      });

  const responseByQ = new Map(
    input.responses.map((r) => [r.questionId, r] as const),
  );
  const selectedMap = new Map(
    input.responses.map((r) => [r.questionId, r.selectedOptionIds] as const),
  );

  const summary = gradeMockAttempt(questions, selectedMap);
  const clampedTime = Math.min(
    Math.max(0, input.timeTakenSeconds),
    attempt.durationLimitSeconds + 60,
  );
  const outcomeByQ = new Map(summary.outcomes.map((o) => [o.questionId, o]));

  await prisma.$transaction(async (tx) => {
    await tx.mockAttempt.update({
      where: { id: attempt.id },
      data: {
        status: "SUBMITTED",
        totalQuestions: summary.totalQuestions,
        attemptedCount: summary.attemptedCount,
        correctCount: summary.correctCount,
        incorrectCount: summary.incorrectCount,
        score: summary.score,
        maxScore: summary.maxScore,
        accuracy: summary.accuracy,
        timeTakenSeconds: clampedTime,
        submittedAt: new Date(),
      },
    });

    if (questions.length > 0) {
      await tx.mockResponse.createMany({
        data: questions.map((q) => {
          const submitted = responseByQ.get(q.id);
          const outcome = outcomeByQ.get(q.id);
          return {
            attemptId: attempt.id,
            questionId: q.id,
            selectedOptionIds: submitted?.selectedOptionIds ?? [],
            isCorrect: outcome?.attempted ? outcome.isCorrect : null,
            isMarkedForReview: submitted?.isMarkedForReview ?? false,
            timeSpentSeconds: submitted?.timeSpentSeconds ?? 0,
          };
        }),
        skipDuplicates: true,
      });

      for (const q of questions) {
        const outcome = outcomeByQ.get(q.id);
        if (!outcome?.attempted) continue;
        await tx.examQuestion.update({
          where: { id: q.id },
          data: {
            attemptCount: { increment: 1 },
            ...(outcome.isCorrect ? { correctCount: { increment: 1 } } : {}),
          },
        });
      }
    }

    if (attempt.paperId) {
      await tx.examPaper.update({
        where: { id: attempt.paperId },
        data: { attemptCount: { increment: 1 } },
      });
    }
  });

  return {
    success: true as const,
    data: {
      attemptId: attempt.id,
      score: summary.score,
      maxScore: summary.maxScore,
      accuracy: summary.accuracy,
    },
  };
}

export async function getMockAttemptResultAndLeaderboard(attemptId: string) {
  const viewer = await requireCurrentUser("Sign in to view your mock result.");

  const attempt = await prisma.mockAttempt.findUnique({
    where: { id: attemptId },
    include: {
      paper: { select: { id: true, title: true, slug: true } },
      subject: { select: { id: true, name: true, slug: true } },
      unit: { select: { id: true, unitNumber: true, title: true } },
      responses: {
        include: {
          question: {
            select: {
              id: true,
              slug: true,
              questionNumber: true,
              stem: true,
              options: true,
              correctOptionIds: true,
              answerStatus: true,
              explanation: true,
              marks: true,
              unit: { select: { unitNumber: true, title: true } },
            },
          },
        },
        orderBy: { question: { questionNumber: "asc" } },
      },
    },
  });

  const viewerIsAdmin = attempt && attempt.userId !== viewer.id ? await isUserAdmin(viewer.id) : false;
  if (!attempt || (attempt.userId !== viewer.id && !viewerIsAdmin)) {
    return null;
  }

  let rankSummary: { rank: number; totalParticipants: number; percentile: number } | null =
    null;
  let leaderboard: Array<{
    attemptId: string;
    userId: string;
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
    score: number;
    maxScore: number;
    accuracy: number;
    timeTakenSeconds: number;
    rank: number;
  }> = [];

  if (attempt.paperId && attempt.status === "SUBMITTED") {
    const ranked = await prisma.$queryRaw<
      Array<{
        attemptId: string;
        userId: string;
        name: string | null;
        handle: string | null;
        avatarUrl: string | null;
        score: number;
        maxScore: number;
        accuracy: number;
        timeTakenSeconds: number;
        rank: bigint;
        totalParticipants: bigint;
      }>
    >`
      WITH ranked AS (
        SELECT
          m."id" AS "attemptId",
          m."userId",
          u."name",
          u."handle",
          u."avatarUrl",
          m."score",
          m."maxScore",
          m."accuracy",
          m."timeTakenSeconds",
          RANK() OVER (ORDER BY m."score" DESC, m."timeTakenSeconds" ASC) AS rank,
          COUNT(*) OVER () AS "totalParticipants"
        FROM "MockAttempt" m
        JOIN "User" u ON u."id" = m."userId"
        WHERE m."paperId" = ${attempt.paperId}
          AND m."status" = 'SUBMITTED'
      )
      SELECT * FROM ranked
      WHERE rank <= 10 OR "attemptId" = ${attempt.id}
      ORDER BY rank ASC, "timeTakenSeconds" ASC
    `;

    const mine = ranked.find((r) => r.attemptId === attempt.id);
    if (mine) {
      const rank = Number(mine.rank);
      const total = Number(mine.totalParticipants);
      const percentile =
        total <= 1 ? 100 : Math.round(((total - rank) / (total - 1)) * 1000) / 10;
      rankSummary = { rank, totalParticipants: total, percentile };
    }

    leaderboard = ranked
      .filter((r) => Number(r.rank) <= 10)
      .map((r) => ({
        attemptId: r.attemptId,
        userId: r.userId,
        name: r.name,
        handle: r.handle,
        avatarUrl: r.avatarUrl,
        score: r.score,
        maxScore: r.maxScore,
        accuracy: r.accuracy,
        timeTakenSeconds: r.timeTakenSeconds,
        rank: Number(r.rank),
      }));
  }

  return { attempt, rankSummary, leaderboard };
}

export interface PaperLeaderboardEntry {
  attemptId: string;
  userId: string;
  name: string | null;
  handle: string | null;
  avatarUrl: string | null;
  verified: boolean;
  score: number;
  maxScore: number;
  accuracy: number;
  timeTakenSeconds: number;
  rank: number;
}

export interface ContributorLeaderboardEntry {
  userId: string;
  name: string | null;
  handle: string | null;
  avatarUrl: string | null;
  verified: boolean;
  examQuestionCount: number;
  reputation: number;
}

export async function getExamPrepLeaderboards(filters?: {
  examType?: string;
  subjectSlug?: string;
  paperId?: string;
  viewerId?: string | null;
}) {
  const papers = await getPublishedExamPapers({
    examType: filters?.examType || undefined,
    subjectSlug: filters?.subjectSlug || undefined,
  });

  const selectedPaper =
    (filters?.paperId ? papers.find((p) => p.id === filters.paperId) : undefined) ??
    papers.find((p) => p.attemptCount > 0) ??
    papers[0] ??
    null;

  let paperRankings: PaperLeaderboardEntry[] = [];
  let viewerRank: {
    rank: number;
    totalParticipants: number;
    percentile: number;
    score: number;
    maxScore: number;
    accuracy: number;
  } | null = null;
  let totalParticipants = 0;

  if (selectedPaper) {
    const viewerId = filters?.viewerId ?? null;
    const rows = await prisma.$queryRaw<
      Array<{
        attemptId: string;
        userId: string;
        name: string | null;
        handle: string | null;
        avatarUrl: string | null;
        institutionVerifiedAt: Date | null;
        score: number;
        maxScore: number;
        accuracy: number;
        timeTakenSeconds: number;
        rank: bigint;
        totalParticipants: bigint;
      }>
    >`
      WITH best_per_user AS (
        SELECT DISTINCT ON (m."userId")
          m."id" AS "attemptId",
          m."userId",
          u."name",
          u."handle",
          u."avatarUrl",
          u."institutionVerifiedAt",
          m."score",
          m."maxScore",
          m."accuracy",
          m."timeTakenSeconds"
        FROM "MockAttempt" m
        JOIN "User" u ON u."id" = m."userId"
        WHERE m."paperId" = ${selectedPaper.id}
          AND m."status" = 'SUBMITTED'
          AND u."isDeleted" = false
          AND u."isFrozen" = false
        ORDER BY m."userId", m."score" DESC, m."timeTakenSeconds" ASC, m."submittedAt" ASC
      ),
      ranked AS (
        SELECT
          b.*,
          RANK() OVER (ORDER BY b."score" DESC, b."timeTakenSeconds" ASC) AS rank,
          COUNT(*) OVER () AS "totalParticipants"
        FROM best_per_user b
      )
      SELECT * FROM ranked
      WHERE rank <= 25 OR (${viewerId}::text IS NOT NULL AND "userId" = ${viewerId})
      ORDER BY rank ASC, "timeTakenSeconds" ASC
    `;

    totalParticipants = rows[0] ? Number(rows[0].totalParticipants) : 0;

    if (viewerId) {
      const mine = rows.find((r) => r.userId === viewerId);
      if (mine) {
        const rank = Number(mine.rank);
        const total = Number(mine.totalParticipants);
        const percentile =
          total <= 1 ? 100 : Math.round(((total - rank) / (total - 1)) * 1000) / 10;
        viewerRank = {
          rank,
          totalParticipants: total,
          percentile,
          score: mine.score,
          maxScore: mine.maxScore,
          accuracy: mine.accuracy,
        };
      }
    }

    paperRankings = rows
      .filter((r) => Number(r.rank) <= 25)
      .map((r) => ({
        attemptId: r.attemptId,
        userId: r.userId,
        name: r.name,
        handle: r.handle,
        avatarUrl: r.avatarUrl,
        verified: Boolean(r.institutionVerifiedAt),
        score: r.score,
        maxScore: r.maxScore,
        accuracy: r.accuracy,
        timeTakenSeconds: r.timeTakenSeconds,
        rank: Number(r.rank),
      }));
  }

  const contributors = await prisma.user.findMany({
    where: {
      isDeleted: false,
      isFrozen: false,
      examQuestionCount: { gt: 0 },
    },
    orderBy: [{ examQuestionCount: "desc" }, { reputation: "desc" }],
    take: 15,
    select: {
      id: true,
      name: true,
      handle: true,
      avatarUrl: true,
      institutionVerifiedAt: true,
      examQuestionCount: true,
      reputation: true,
    },
  });

  const contributorRankings: ContributorLeaderboardEntry[] = contributors.map((u) => ({
    userId: u.id,
    name: u.name,
    handle: u.handle,
    avatarUrl: u.avatarUrl,
    verified: Boolean(u.institutionVerifiedAt),
    examQuestionCount: u.examQuestionCount,
    reputation: u.reputation,
  }));

  return {
    papers,
    selectedPaper,
    paperRankings,
    totalParticipants,
    viewerRank,
    contributorRankings,
  };
}
