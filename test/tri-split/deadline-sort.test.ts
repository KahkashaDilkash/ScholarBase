import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFakeDb, fakeDb } from "../fake-prisma";
import { loadContentPage } from "@/lib/tri-split/modules/registry";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => null),
}));

vi.mock("@/lib/search-rate-limit", () => ({
  allowSearchRequest: vi.fn(async () => true),
}));

vi.mock("@/lib/tri-split/overlay", () => ({
  getLiveOverlay: vi.fn(async () => ({
    viewerId: null,
    votes: [],
    bookmarks: [],
    following: [],
    counters: [],
    states: [],
  })),
}));

type DeadlineModule = {
  key:
    | "ADMISSION"
    | "ACADEMIC_POSITION"
    | "CALL_FOR_PAPER"
    | "EXAM"
    | "RESEARCH_GRANT";
  model:
    | "admission"
    | "academicPosition"
    | "callForPaper"
    | "exam"
    | "researchGrant";
  makeRow: (
    id: string,
    deadline: Date | null,
    extra?: Record<string, unknown>,
  ) => Record<string, unknown>;
};

const author = {
  id: "author-1",
  name: "Scholar",
  handle: "scholar",
  avatarUrl: null,
  institutionVerifiedAt: null,
};

const common = {
  authorId: author.id,
  author,
  totalVotes: 0,
  totalBookmarks: 0,
  totalComments: 0,
  isFrozen: false,
  hasActiveAppeal: false,
  isDeleted: false,
  deletedByType: null,
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  editedAt: null,
};

const MODULES: readonly DeadlineModule[] = [
  {
    key: "ADMISSION",
    model: "admission",
    makeRow: (id, deadline, extra) => ({
      id,
      university: `University ${id}`,
      department: "Physics",
      location: "Boston",
      level: "PHD",
      deadline,
      isRolling: deadline === null,
      description: "Desc",
      imageUrl: null,
      notificationLink: "https://example.com",
      applyLink: "https://example.com",
      ...common,
      ...extra,
    }),
  },
  {
    key: "ACADEMIC_POSITION",
    model: "academicPosition",
    makeRow: (id, deadline, extra) => ({
      id,
      title: `Position ${id}`,
      institution: "Institute",
      department: "CS",
      subject: "AI",
      positionType: "POSTDOC",
      employmentType: "FULL_TIME",
      salaryOrStipend: null,
      contractDuration: null,
      durationValue: null,
      durationUnit: null,
      startDate: null,
      location: "Remote",
      isRemote: true,
      deadline,
      isRolling: deadline === null,
      description: "Desc",
      imageUrl: null,
      notificationLink: "https://example.com",
      applyLink: "https://example.com",
      ...common,
      ...extra,
    }),
  },
  {
    key: "CALL_FOR_PAPER",
    model: "callForPaper",
    makeRow: (id, deadline, extra) => ({
      id,
      title: `CFP ${id}`,
      category: "CONFERENCE",
      eventDate: null,
      location: "Online",
      publisher: null,
      journalId: null,
      journal: null,
      deadline,
      description: "Desc",
      imageUrl: null,
      notificationLink: "https://example.com",
      applyLink: "https://example.com",
      ...common,
      ...extra,
    }),
  },
  {
    key: "EXAM",
    model: "exam",
    makeRow: (id, deadline, extra) => ({
      id,
      title: `Exam ${id}`,
      description: "Desc",
      postType: deadline === null ? "RESULT_NOTIFICATION" : "EXAM_NOTIFICATION",
      category: null,
      conductingBody: null,
      session: null,
      deadline,
      notificationLink: "https://example.com",
      checkOrApplyLink: null,
      ...common,
      ...extra,
    }),
  },
  {
    key: "RESEARCH_GRANT",
    model: "researchGrant",
    makeRow: (id, deadline, extra) => ({
      id,
      title: `Grant ${id}`,
      amount: "$10,000",
      description: "Desc",
      applyLink: "https://example.com",
      infoLink: null,
      deadline,
      isRolling: deadline === null,
      deadlineLabel: null,
      ...common,
      ...extra,
    }),
  },
];

describe("sorting by deadline hides closed opportunities", () => {
  beforeEach(() => {
    resetFakeDb();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T16:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(MODULES)(
    "$key excludes passed deadlines while keeping today, future, and undated entries ordered",
    async ({ key, model, makeRow }) => {
      fakeDb.seed(model, [
        makeRow("closed-old", new Date("2026-11-15T00:00:00.000Z")),
        makeRow("closed-yesterday", new Date("2026-12-09T00:00:00.000Z")),
        makeRow("future-later", new Date("2026-12-25T00:00:00.000Z")),
        makeRow("rolling-undated", null),
        makeRow("open-today", new Date("2026-12-10T00:00:00.000Z")),
        makeRow("future-soon", new Date("2026-12-12T00:00:00.000Z")),
      ]);

      const sorted = await loadContentPage(key, { sort: "deadline" });
      expect(sorted.map((row) => row.id)).toEqual([
        "open-today",
        "future-soon",
        "future-later",
        "rolling-undated",
      ]);
    },
  );

  it("keeps search and structured filters working alongside the deadline predicate", async () => {
    const spy = vi
      .spyOn(fakeDb.client.admission, "findMany")
      .mockResolvedValueOnce([]);

    await loadContentPage("ADMISSION", {
      query: "MIT",
      filters: { level: ["PHD"] },
      sort: "deadline",
    });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "desc" }],
        where: {
          AND: [
            { isDeleted: false },
            {
              AND: [
                {
                  OR: expect.arrayContaining([
                    { university: { contains: "MIT", mode: "insensitive" } },
                  ]),
                },
                { level: { in: ["PHD"] } },
                {
                  OR: [
                    { deadline: { gte: new Date("2026-12-10T00:00:00.000Z") } },
                    { deadline: null },
                  ],
                },
              ],
            },
          ],
        },
      }),
    );
  });

  it("does not filter out passed deadlines for non-deadline sorts", async () => {
    const academicPosition = MODULES[1];
    fakeDb.seed(academicPosition.model, [
      academicPosition.makeRow("closed", new Date("2026-12-01T00:00:00.000Z"), {
        startDate: new Date("2026-12-15T00:00:00.000Z"),
      }),
      academicPosition.makeRow("open", new Date("2026-12-20T00:00:00.000Z"), {
        startDate: new Date("2026-12-18T00:00:00.000Z"),
      }),
    ]);

    const rows = await loadContentPage("ACADEMIC_POSITION", {
      sort: "startDate",
    });

    expect(rows.map((row) => row.id)).toEqual(["closed", "open"]);
  });
});
