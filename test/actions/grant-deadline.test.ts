/**
 * Research grant deadline and rolling option.
 *
 * The grant form collects a last date or a rolling-applications toggle. A form
 * can be bypassed, so the server must parse the date, clear the date when
 * rolling is checked, and store empty values as NULL.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, resetFakeDb } from "../fake-prisma";
import { createResearchGrant } from "@/app/actions/grants";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

const AUTHOR = "u-author";
let mockCurrentUser: { id: string } | null = null;

vi.mock("@/lib/auth", () => ({
  getActiveUser: vi.fn(async () => {
    if (!mockCurrentUser) throw new Error("Not logged in");
    return { frozen: false, user: mockCurrentUser, message: "" };
  }),
  requireCurrentUser: vi.fn(async () => {
    if (!mockCurrentUser) throw new Error("Not logged in");
    return mockCurrentUser;
  }),
  isAuthorizedOrAdmin: vi.fn(
    async (ownerId: string, userId: string) => ownerId === userId,
  ),
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => ({ allowed: true })),
  checkRateLimit: vi.fn(async () => ({
    allowed: true,
    limited: false,
    degraded: false,
  })),
}));

vi.mock("@/lib/tri-split/modules/registry", () => ({
  revalidateContent: vi.fn(),
  loadContentPage: vi.fn(async () => []),
}));

vi.mock("@/lib/tri-split/modules/profile-tab", () => ({
  revalidateBookmarkersForDeletedContent: vi.fn(),
}));

vi.mock("@/lib/notifications", () => ({
  notifyFollowersOfActivity: vi.fn(async () => {}),
  deleteAllNotificationsForContent: vi.fn(async () => {}),
}));

const formOf = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.append(key, value);
  return fd;
};

const baseFields = (overrides: Record<string, string> = {}) => ({
  title: "Early Career Research Grant",
  amount: "USD 25,000",
  description: "<p>Apply through the portal.</p>",
  applyLink: "https://example.org/apply",
  infoLink: "https://example.org/info",
  ...overrides,
});

describe("research grant deadline and rolling", () => {
  beforeEach(() => {
    resetFakeDb();
    mockCurrentUser = { id: AUTHOR };
    fakeDb.seed("user", [
      {
        id: AUTHOR,
        isDeleted: false,
        name: "Author",
        handle: "author",
        reputation: 0,
      },
    ]);
  });

  it("stores the parsed last date when not rolling", async () => {
    const result = await createResearchGrant(
      formOf(
        baseFields({
          deadline: "2030-01-15",
        }),
      ),
    );

    expect(result.success).toBe(true);
    const [row] = fakeDb.rows("researchGrant");
    expect(row.deadline).toEqual(new Date("2030-01-15"));
    expect(row.isRolling).toBe(false);
  });

  it("stores isRolling=true and clears deadline when rolling is checked", async () => {
    const result = await createResearchGrant(
      formOf(
        baseFields({
          deadline: "2030-01-15",
          isRolling: "on",
        }),
      ),
    );

    expect(result.success).toBe(true);
    const [row] = fakeDb.rows("researchGrant");
    expect(row.isRolling).toBe(true);
    expect(row.deadline).toBeNull();
  });

  it("stores an omitted last date as null", async () => {
    await createResearchGrant(formOf(baseFields({ deadline: "" })));

    const [row] = fakeDb.rows("researchGrant");
    expect(row.deadline).toBeNull();
    expect(row.isRolling).toBe(false);
  });

  it("rejects a malformed last date without writing", async () => {
    const result = await createResearchGrant(
      formOf(baseFields({ deadline: "not-a-date" })),
    );

    expect(result.success).toBe(false);
    expect(fakeDb.rows("researchGrant")).toHaveLength(0);
  });
});
