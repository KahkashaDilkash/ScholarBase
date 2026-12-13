import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, resetFakeDb } from "../fake-prisma"
import { handleBookmarkTransaction } from "@/lib/transactions"

// Swap the real Prisma client (a throwing proxy in the unit tier) for the
// in-memory fake so the bookmark transaction can run end to end.
vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance")
  return { default: fakeDb.client }
})

vi.mock("@/lib/auth", () => ({
  isUserAdmin: vi.fn(async () => false),
  getCurrentUser: vi.fn(async () => null),
}))

const USER = "u-1"
const QUESTION = "q-1"

describe("handleBookmarkTransaction", () => {
  beforeEach(() => {
    resetFakeDb()
    fakeDb.seed("user", { id: USER, reputation: 0 })
    fakeDb.seed("examQuestion", {
      id: QUESTION,
      slug: "sample-question",
      stem: "Sample stem",
      totalBookmarks: 0,
      authorId: "u-author",
      isFrozen: false,
    })
  })

  it("toggles an exam-question bookmark and keeps the counter in sync", async () => {
    const first = await handleBookmarkTransaction("EXAM_QUESTION", QUESTION, USER)
    expect(first).toEqual({ totalBookmarks: 1, isBookmarked: true })
    expect(fakeDb.rows("examQuestion")[0].totalBookmarks).toBe(1)

    // Regression: the lookup must use the real columns. ExamQuestionBookmark
    // declares @@unique([userId, questionId]), so a hardcoded
    // `<parentFk>_userId` compound key is invalid against real Prisma.
    const bookmarkCalls = fakeDb
      .calls()
      .filter((call) => call.model === "examQuestionBookmark")
    expect(bookmarkCalls.some((call) => call.op === "findFirst")).toBe(true)
    expect(bookmarkCalls.some((call) => call.op === "findUnique")).toBe(false)

    const second = await handleBookmarkTransaction("EXAM_QUESTION", QUESTION, USER)
    expect(second).toEqual({ totalBookmarks: 0, isBookmarked: false })
    expect(fakeDb.rows("examQuestionBookmark")).toHaveLength(0)
    expect(fakeDb.rows("examQuestion")[0].totalBookmarks).toBe(0)
  })
})
