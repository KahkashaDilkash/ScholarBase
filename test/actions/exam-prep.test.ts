import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createExamQuestion,
  createExamQuestionAnswer,
  deleteExamQuestion,
  deleteExamQuestionAnswer,
  getExamPaperPage,
  getExamPrepLeaderboards,
  getExamSubjectsWithUnits,
  startMockAttempt,
  submitMockAttempt,
  updateExamQuestion,
  updateExamQuestionAnswer,
} from "@/app/actions/exam-prep";
import { INITIAL_SYLLABUS_SUBJECTS } from "@/lib/exam-prep/syllabus";
import { notifyUserById } from "@/lib/notifications";
import { checkRateLimit } from "@/lib/rate-limit";

const { mockPrisma } = vi.hoisted(() => {
  const client = {
    examSubject: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    examSyllabusUnit: { findFirst: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    examPaper: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    examQuestion: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    examQuestionAnswer: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    mockAttempt: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    mockResponse: { createMany: vi.fn() },
    user: { findMany: vi.fn(), update: vi.fn() },
    userActivity: { create: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(
    async (cb: (tx: typeof client) => Promise<unknown>) => cb(client),
  );
  return { mockPrisma: client };
});

vi.mock("@/lib/db", () => ({ default: mockPrisma }));

let isFrozen = false;
let rateAllowed = true;
let isAdmin = false;
let isAuthorized = false;

vi.mock("@/lib/auth", () => ({
  getActiveUser: vi.fn(async () => ({
    user: { id: "user-1", name: "Test Scholar", isAdmin, isFrozen },
    frozen: isFrozen,
  })),
  getCurrentUser: vi.fn(async () => ({ id: "user-1", isAdmin })),
  requireCurrentUser: vi.fn(async () => ({ id: "user-1", isAdmin, isFrozen })),
  isUserAdmin: vi.fn(async () => isAdmin),
  isAuthorizedOrAdmin: vi.fn(async () => isAuthorized),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: rateAllowed, degraded: false })),
  RATE_LIMIT_ERROR: "Too many requests",
  RATE_LIMIT_DEGRADED_ERROR: "Rate limit unavailable",
}));

const { mockAllowSearchRequest } = vi.hoisted(() => ({
  mockAllowSearchRequest: vi.fn(async () => true),
}));
vi.mock("@/lib/search-rate-limit", () => ({
  allowSearchRequest: mockAllowSearchRequest,
}));

vi.mock("@/lib/tri-split/modules/registry", () => ({
  revalidateContent: vi.fn(),
}));
vi.mock("@/lib/tri-split/modules/profile-tab", () => ({
  revalidateBookmarkersForDeletedContent: vi.fn(),
  revalidateProfileContent: vi.fn(),
}));
vi.mock("@/lib/activity", () => ({
  hideContentActivity: vi.fn(),
}));
vi.mock("@/lib/deletion", () => ({
  resolvePostDeletePermission: vi.fn(async () => "AUTHOR"),
}));
vi.mock("@/lib/notifications", () => ({
  notifyFollowersOfActivity: vi.fn(),
  notifyUserById: vi.fn(),
  deleteAllNotificationsForContent: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/content-images", () => ({
  promoteContentImages: vi.fn(
    async (args: { imageUrl?: string | null; html: string }) => ({
      ok: true,
      coverUrl: args.imageUrl ?? null,
      publishedHtml: args.html,
    }),
  ),
}));

describe("exam-prep server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isFrozen = false;
    rateAllowed = true;
    isAdmin = false;
    isAuthorized = false;
    mockPrisma.mockAttempt.findFirst.mockResolvedValue(null);
    mockPrisma.examPaper.findMany.mockResolvedValue([]);
    mockAllowSearchRequest.mockClear();
  });

  it("blocks frozen accounts from creating questions", async () => {
    isFrozen = true;
    const res = await createExamQuestion({});
    expect(res.success).toBe(false);
    expect(mockPrisma.examQuestion.create).not.toHaveBeenCalled();
  });

  it("creates an indexable question and increments examQuestionCount", async () => {
    mockPrisma.examSubject.findUnique.mockResolvedValue({
      id: "subj-1",
      slug: "ugc-net-commerce",
    });
    mockPrisma.examSyllabusUnit.findFirst.mockResolvedValue({ id: "unit-5" });
    mockPrisma.examQuestion.create.mockResolvedValue({
      id: "q-1",
      slug: "ugc-net-commerce-which-test-q1",
      stem: "Which non-parametric test compares two independent samples?",
    });

    const res = await createExamQuestion({
      subjectId: "subj-1",
      unitId: "unit-5",
      stem: "Which non-parametric test compares two independent samples?",
      options: [
        { id: "1", label: "1", text: "Mann-Whitney U test" },
        { id: "2", label: "2", text: "Paired t-test" },
      ],
      correctOptionIds: ["1"],
      answerStatus: "SINGLE",
      explanation:
        "Mann-Whitney U test evaluates rank differences between two independent groups without assuming normality, making it the non-parametric analogue of the independent-samples t-test.",
    });

    expect(res.success).toBe(true);
    expect(mockPrisma.examQuestion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isIndexable: true, authorId: "user-1" }),
      }),
    );
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { examQuestionCount: { increment: 1 } },
    });
    expect(mockPrisma.examSubject.update).toHaveBeenCalledWith({
      where: { id: "subj-1" },
      data: { questionCount: { increment: 1 } },
    });
    expect(mockPrisma.examSyllabusUnit.update).toHaveBeenCalledWith({
      where: { id: "unit-5" },
      data: { questionCount: { increment: 1 } },
    });
  });

  it("allows posting an unanswered question without options or key and keeps it noindex", async () => {
    mockPrisma.examSubject.findUnique.mockResolvedValue({
      id: "subj-1",
      slug: "ugc-net-commerce",
    });
    mockPrisma.examQuestion.create.mockResolvedValue({
      id: "q-open-1",
      slug: "ugc-net-commerce-open-question",
      stem: "Why does Kruskal-Wallis require ranked independent samples?",
    });

    const res = await createExamQuestion({
      subjectId: "subj-1",
      stem: "Why does Kruskal-Wallis require ranked independent samples?",
      options: [],
      correctOptionIds: [],
      answerStatus: "UNANSWERED",
    });

    expect(res.success).toBe(true);
    expect(mockPrisma.examQuestion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isIndexable: false,
          reviewStatus: "NEEDS_REVIEW",
          answerStatus: "UNANSWERED",
          correctOptionIds: [],
          options: [],
        }),
      }),
    );
  });

  it("decrements materialized subject, unit, and paper counters on deleteExamQuestion", async () => {
    mockPrisma.examQuestion.findUnique.mockResolvedValue({
      id: "q-1",
      authorId: "user-1",
      totalVotes: 3,
      isDeleted: false,
      subjectId: "subj-1",
      unitId: "unit-5",
      paperId: "paper-1",
    });

    const res = await deleteExamQuestion("q-1");
    expect(res.success).toBe(true);
    expect(mockPrisma.examSubject.update).toHaveBeenCalledWith({
      where: { id: "subj-1" },
      data: { questionCount: { decrement: 1 } },
    });
    expect(mockPrisma.examSyllabusUnit.update).toHaveBeenCalledWith({
      where: { id: "unit-5" },
      data: { questionCount: { decrement: 1 } },
    });
    expect(mockPrisma.examPaper.update).toHaveBeenCalledWith({
      where: { id: "paper-1" },
      data: { questionCount: { decrement: 1 } },
    });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        examQuestionCount: { decrement: 1 },
        reputation: { decrement: 3 },
      },
    });
  });

  it("never exposes correctOptionIds or explanation when starting an active CBT mock", async () => {
    mockPrisma.examQuestion.findMany.mockResolvedValue([
      {
        id: "q-1",
        slug: "q-1",
        questionNumber: 1,
        paperKind: "PAPER_2",
        questionType: "SINGLE_CHOICE",
        marks: 2,
        negativeMarks: 0,
        stem: "Sample stem?",
        imageUrl: null,
        imageAlt: null,
        options: [
          { id: "1", label: "1", text: "A", externalOptionId: "999" },
          { id: "2", label: "2", text: "B" },
        ],
        unit: null,
        questionGroup: null,
      },
    ]);
    mockPrisma.mockAttempt.create.mockResolvedValue({ id: "attempt-1" });

    const res = await startMockAttempt({
      subjectId: "subj-1",
      mode: "UNIT_PRACTICE",
      questionCount: 10,
    });

    expect(res.success).toBe(true);
    expect(mockPrisma.examQuestion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isDeleted: false,
          answerStatus: { not: "UNANSWERED" },
          OR: [
            { answerStatus: "DROPPED" },
            { correctOptionIds: { isEmpty: false } },
          ],
        }),
      }),
    );
    if (res.success && res.data) {
      const q = res.data.questions[0] as Record<string, unknown>;
      expect(q.correctOptionIds).toBeUndefined();
      expect(q.explanation).toBeUndefined();
    }
  });

  it("reuses an active in-progress attempt instead of spending start budget", async () => {
    mockPrisma.examQuestion.findMany.mockResolvedValue([
      {
        id: "q-1",
        slug: "q-1",
        questionNumber: 1,
        paperKind: "PAPER_2",
        questionType: "SINGLE_CHOICE",
        marks: 2,
        negativeMarks: 0,
        stem: "Sample stem?",
        imageUrl: null,
        imageAlt: null,
        options: [{ id: "1", label: "1", text: "A" }],
        unit: null,
        questionGroup: null,
      },
    ]);
    mockPrisma.mockAttempt.findFirst.mockResolvedValue({
      id: "attempt-existing",
      startedAt: new Date(),
      durationLimitSeconds: 600,
    });

    const res = await startMockAttempt({
      subjectId: "subj-1",
      mode: "UNIT_PRACTICE",
      questionCount: 10,
    });

    expect(res.success).toBe(true);
    if (res.success && res.data) {
      expect(res.data.attemptId).toBe("attempt-existing");
    }
    expect(mockPrisma.mockAttempt.create).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it("starts a brand-new MockAttempt when fresh is true even if an IN_PROGRESS attempt exists", async () => {
    mockPrisma.examQuestion.findMany.mockResolvedValue([
      {
        id: "q-1",
        slug: "q-1",
        questionNumber: 1,
        paperKind: "PAPER_2",
        questionType: "SINGLE_CHOICE",
        marks: 2,
        negativeMarks: 0,
        stem: "Sample stem?",
        imageUrl: null,
        imageAlt: null,
        options: [{ id: "1", label: "1", text: "A" }],
        unit: null,
        questionGroup: null,
      },
    ]);
    mockPrisma.mockAttempt.create.mockResolvedValue({ id: "attempt-fresh" });

    const res = await startMockAttempt({
      subjectId: "subj-1",
      mode: "UNIT_PRACTICE",
      questionCount: 10,
      fresh: true,
    });

    expect(res.success).toBe(true);
    expect(mockPrisma.mockAttempt.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.mockAttempt.create).toHaveBeenCalled();
    if (res.success && res.data) {
      expect(res.data.attemptId).toBe("attempt-fresh");
    }
  });

  it("does not rate-limit subject-filtered paper browsing", async () => {
    await getExamPaperPage({ subjectSlug: "english", limit: 10 });
    expect(mockAllowSearchRequest).not.toHaveBeenCalled();
  });

  it("rate-limits real paper text searches", async () => {
    await getExamPaperPage({ q: "literature", limit: 10 });
    expect(mockAllowSearchRequest).toHaveBeenCalledWith("exam-papers", "user-1");
  });

  it("grades CBT mock attempt server-side and updates counters", async () => {
    mockPrisma.mockAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      userId: "user-1",
      paperId: "paper-1",
      subjectId: "subj-1",
      unitId: null,
      status: "IN_PROGRESS",
      durationLimitSeconds: 3600,
    });
    mockPrisma.examQuestion.findMany.mockResolvedValue([
      {
        id: "q-1",
        correctOptionIds: ["2"],
        answerStatus: "SINGLE",
        marks: 2,
        negativeMarks: 0,
      },
    ]);

    const res = await submitMockAttempt({
      attemptId: "attempt-1",
      timeTakenSeconds: 45,
      responses: [
        {
          questionId: "q-1",
          selectedOptionIds: ["2"],
          isMarkedForReview: false,
          timeSpentSeconds: 45,
        },
      ],
    });

    expect(res.success).toBe(true);
    if (res.success && res.data) {
      expect(res.data.score).toBe(2);
      expect(res.data.accuracy).toBe(100);
    }
    expect(mockPrisma.examPaper.update).toHaveBeenCalled();
  });

  it("creates a community answer, updates counters, and notifies the question author", async () => {
    mockPrisma.examQuestion.findUnique.mockResolvedValue({
      id: "q-1",
      slug: "q-1-slug",
      stem: "Which test compares two independent samples?",
      authorId: "author-2",
      options: [
        { id: "1", label: "1", text: "Mann-Whitney" },
        { id: "3", label: "3", text: "Kruskal-Wallis" },
      ],
      isDeleted: false,
      isFrozen: false,
    });
    mockPrisma.examQuestionAnswer.findFirst.mockResolvedValue(null);
    mockPrisma.examQuestionAnswer.create.mockResolvedValue({
      id: "ans-1",
      content: "<p>Official NTA Final Answer Key changed option 2 to 3.</p>",
      proposedOptionIds: ["3"],
      totalVotes: 0,
      isFrozen: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      editedAt: null,
      authorId: "user-1",
      author: { id: "user-1", name: "Test Scholar", handle: null, avatarUrl: null },
    });

    const res = await createExamQuestionAnswer({
      questionId: "q-1",
      content: "<p>Official NTA Final Answer Key changed option 2 to 3.</p>",
      proposedOptionIds: ["3"],
    });

    expect(res.success).toBe(true);
    expect(mockPrisma.examQuestion.update).toHaveBeenCalledWith({
      where: { id: "q-1" },
      data: { totalAnswers: { increment: 1 } },
    });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { examQuestionAnswerCount: { increment: 1 } },
    });
    expect(notifyUserById).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: "author-2",
        targetType: "examQuestionAnswer",
        targetId: "q-1-slug/ans-1",
      }),
    );
  });

  it("enforces one active community answer per scholar per question", async () => {
    mockPrisma.examQuestion.findUnique.mockResolvedValue({
      id: "q-1",
      slug: "q-1-slug",
      stem: "Sample question stem?",
      authorId: "author-2",
      options: [{ id: "1", label: "1", text: "Option A" }],
      isDeleted: false,
      isFrozen: false,
    });
    mockPrisma.examQuestionAnswer.findFirst.mockResolvedValue({ id: "ans-existing" });

    const res = await createExamQuestionAnswer({
      questionId: "q-1",
      content: "<p>Trying to post a second answer for the same question.</p>",
      proposedOptionIds: ["1"],
    });

    expect(res.success).toBe(false);
    expect(mockPrisma.examQuestionAnswer.create).not.toHaveBeenCalled();
  });

  it("updates and soft-deletes a community answer while keeping counters in sync", async () => {
    isAuthorized = true;
    mockPrisma.examQuestionAnswer.findUnique
      .mockResolvedValueOnce({
        id: "ans-1",
        authorId: "user-1",
        questionId: "q-1",
        isDeleted: false,
        isFrozen: false,
        question: {
          options: [{ id: "1", label: "1", text: "Option A" }],
          isDeleted: false,
        },
      })
      .mockResolvedValueOnce({
        id: "ans-1",
        questionId: "q-1",
        authorId: "user-1",
        totalVotes: 2,
        isDeleted: false,
        question: { slug: "q-1-slug" },
      });
    mockPrisma.examQuestionAnswer.update.mockResolvedValue({ id: "ans-1" });

    const updated = await updateExamQuestionAnswer({
      answerId: "ans-1",
      content: "<p>Updated step-by-step derivation for option 1.</p>",
      proposedOptionIds: ["1"],
    });
    expect(updated.success).toBe(true);

    const deleted = await deleteExamQuestionAnswer("ans-1");
    expect(deleted.success).toBe(true);
    expect(mockPrisma.examQuestion.update).toHaveBeenCalledWith({
      where: { id: "q-1" },
      data: { totalAnswers: { decrement: 1 } },
    });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        examQuestionAnswerCount: { decrement: 1 },
        reputation: { decrement: 2 },
      },
    });
  });

  it("auto-seeds syllabus subjects and units when DB is empty", async () => {
    mockPrisma.examSubject.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "s1", name: "Commerce", units: [] }]);
    mockPrisma.examSubject.upsert.mockResolvedValue({ id: "s1" });
    mockPrisma.examSyllabusUnit.upsert.mockResolvedValue({ id: "u1" });

    const subjects = await getExamSubjectsWithUnits();
    expect(mockPrisma.examSubject.upsert).toHaveBeenCalledTimes(
      INITIAL_SYLLABUS_SUBJECTS.length,
    );
    expect(mockPrisma.examSyllabusUnit.upsert).toHaveBeenCalledTimes(
      INITIAL_SYLLABUS_SUBJECTS.reduce((n, s) => n + s.units.length, 0),
    );
    expect(subjects).toHaveLength(1);
  });

  it("returns paper CBT rankings, viewer percentile, and top PYQ contributors", async () => {
    mockPrisma.examPaper.findMany.mockResolvedValue([
      {
        id: "paper-1",
        slug: "ugc-net-commerce-june-2026",
        title: "UGC-NET Commerce June 2026",
        attemptCount: 4,
        durationMinutes: 120,
        totalMarks: 200,
        subject: { id: "s1", name: "Commerce", slug: "ugc-net-commerce", code: "08", paperKind: "PAPER_2" },
        _count: { questions: 100 },
      },
    ]);
    mockPrisma.$queryRaw.mockResolvedValue([
      {
        attemptId: "att-1",
        userId: "u-top",
        name: "Aarav",
        handle: "aarav",
        avatarUrl: null,
        institutionVerifiedAt: new Date(),
        score: 184,
        maxScore: 200,
        accuracy: 92,
        timeTakenSeconds: 5100,
        rank: BigInt(1),
        totalParticipants: BigInt(5),
      },
      {
        attemptId: "att-2",
        userId: "user-1",
        name: "Test Scholar",
        handle: "test",
        avatarUrl: null,
        institutionVerifiedAt: null,
        score: 162,
        maxScore: 200,
        accuracy: 81,
        timeTakenSeconds: 6000,
        rank: BigInt(3),
        totalParticipants: BigInt(5),
      },
    ]);
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: "u-top",
        name: "Aarav",
        handle: "aarav",
        avatarUrl: null,
        institutionVerifiedAt: new Date(),
        examQuestionCount: 42,
        reputation: 120,
      },
    ]);

    const res = await getExamPrepLeaderboards({ viewerId: "user-1" });
    expect(res.selectedPaper?.id).toBe("paper-1");
    expect(res.totalParticipants).toBe(5);
    expect(res.viewerRank).toEqual({
      rank: 3,
      totalParticipants: 5,
      percentile: 50,
      score: 162,
      maxScore: 200,
      accuracy: 81,
    });
    expect(res.paperRankings).toHaveLength(2);
    expect(res.contributorRankings).toEqual([
      {
        userId: "u-top",
        name: "Aarav",
        handle: "aarav",
        avatarUrl: null,
        verified: true,
        examQuestionCount: 42,
        reputation: 120,
      },
    ]);
  });

  it("lets the author edit a question while keeping its slug", async () => {
    mockPrisma.examQuestion.findUnique.mockResolvedValue({
      id: "q-1",
      slug: "original-slug",
      authorId: "user-1",
      isDeleted: false,
      isFrozen: false,
      canonicalQuestionId: null,
      subjectId: "subj-1",
      unitId: null,
    });
    mockPrisma.examSubject.findUnique.mockResolvedValue({ id: "subj-1" });
    mockPrisma.examQuestion.update.mockResolvedValue({
      id: "q-1",
      slug: "original-slug",
    });

    const res = await updateExamQuestion({
      questionId: "q-1",
      subjectId: "subj-1",
      stem: "Which non-parametric test compares two independent samples?",
      options: [
        { id: "1", label: "1", text: "Mann-Whitney U test" },
        { id: "2", label: "2", text: "Paired t-test" },
      ],
      correctOptionIds: ["1"],
      answerStatus: "SINGLE",
      explanation:
        "Mann-Whitney U test evaluates rank differences between two independent groups without assuming normality.",
    });

    expect(res.success).toBe(true);
    expect(mockPrisma.examQuestion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "q-1" },
        data: expect.objectContaining({
          stem: "Which non-parametric test compares two independent samples?",
          editedAt: expect.any(Date),
        }),
      }),
    );
    const updateArgs = mockPrisma.examQuestion.update.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    // The existing URL, discussion, and attempt history must survive an edit.
    expect(updateArgs.data).not.toHaveProperty("slug");
  });

  it("rejects edits from a non-owner who is not an admin", async () => {
    mockPrisma.examQuestion.findUnique.mockResolvedValue({
      id: "q-9",
      slug: "someone-elses",
      authorId: "user-2",
      isDeleted: false,
      isFrozen: false,
      canonicalQuestionId: null,
      subjectId: "subj-2",
      unitId: null,
    });

    const res = await updateExamQuestion({
      questionId: "q-9",
      subjectId: "subj-1",
      stem: "Which non-parametric test compares two independent samples?",
      options: [
        { id: "1", label: "1", text: "Mann-Whitney U test" },
        { id: "2", label: "2", text: "Paired t-test" },
      ],
      correctOptionIds: ["1"],
      answerStatus: "SINGLE",
    });

    expect(res.success).toBe(false);
    expect(mockPrisma.examQuestion.update).not.toHaveBeenCalled();
  });

  it("handles empty published papers in leaderboards without running raw ranking SQL", async () => {
    mockPrisma.examPaper.findMany.mockResolvedValue([]);
    mockPrisma.user.findMany.mockResolvedValue([]);

    const res = await getExamPrepLeaderboards();
    expect(res.selectedPaper).toBeNull();
    expect(res.paperRankings).toEqual([]);
    expect(res.totalParticipants).toBe(0);
    expect(res.viewerRank).toBeNull();
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });
});
