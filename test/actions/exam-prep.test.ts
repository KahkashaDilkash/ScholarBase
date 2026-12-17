import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createExamQuestion,
  getExamPaperPage,
  getExamPrepLeaderboards,
  getExamSubjectsWithUnits,
  startMockAttempt,
  submitMockAttempt,
  submitQuestionCorrection,
  updateExamQuestion,
} from "@/app/actions/exam-prep";
import { checkRateLimit } from "@/lib/rate-limit";

const { mockPrisma } = vi.hoisted(() => {
  const client = {
    examSubject: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
    examSyllabusUnit: { findFirst: vi.fn(), upsert: vi.fn() },
    examPaper: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    examQuestion: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    questionCorrection: { create: vi.fn() },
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

vi.mock("@/lib/auth", () => ({
  getActiveUser: vi.fn(async () => ({
    user: { id: "user-1", name: "Test Scholar", isAdmin, isFrozen },
    frozen: isFrozen,
  })),
  getCurrentUser: vi.fn(async () => ({ id: "user-1", isAdmin })),
  requireCurrentUser: vi.fn(async () => ({ id: "user-1", isAdmin, isFrozen })),
  isUserAdmin: vi.fn(async () => isAdmin),
  isAuthorizedOrAdmin: vi.fn(async () => false),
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
vi.mock("@/lib/notifications", () => ({
  notifyFollowersOfActivity: vi.fn(),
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

  it("creates a QuestionCorrection without touching Report", async () => {
    mockPrisma.examQuestion.findUnique.mockResolvedValue({
      id: "q-1",
      isDeleted: false,
      isFrozen: false,
    });
    mockPrisma.questionCorrection.create.mockResolvedValue({ id: "corr-1" });

    const res = await submitQuestionCorrection({
      questionId: "q-1",
      field: "ANSWER_KEY",
      suggestedAnswerIds: ["3"],
      reason: "Official NTA Final Answer Key changed option 2 to 3.",
    });
    expect(res.success).toBe(true);
  });

  it("auto-seeds syllabus subjects and units when DB is empty", async () => {
    mockPrisma.examSubject.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "s1", name: "Commerce", units: [] }]);
    mockPrisma.examSubject.upsert.mockResolvedValue({ id: "s1" });
    mockPrisma.examSyllabusUnit.upsert.mockResolvedValue({ id: "u1" });

    const subjects = await getExamSubjectsWithUnits();
    expect(mockPrisma.examSubject.upsert).toHaveBeenCalledTimes(3);
    expect(mockPrisma.examSyllabusUnit.upsert).toHaveBeenCalledTimes(30);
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
