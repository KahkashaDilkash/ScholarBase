import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  manuscriptFindUnique: vi.fn(),
  roleFindMany: vi.fn(),
  userFindMany: vi.fn(),
  getActiveUser: vi.fn(),
  isUserAdmin: vi.fn(),
  allowSearchRequest: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  default: {
    manuscript: { findUnique: mocks.manuscriptFindUnique },
    editorialRole: { findMany: mocks.roleFindMany },
    user: { findMany: mocks.userFindMany },
  },
}));

vi.mock("@/lib/auth", () => ({
  getActiveUser: mocks.getActiveUser,
  isUserAdmin: mocks.isUserAdmin,
}));

vi.mock("@/lib/search-rate-limit", () => ({
  allowSearchRequest: mocks.allowSearchRequest,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyUserById: vi.fn() }));
vi.mock("@/lib/emails/publishing", () => ({ sendReviewerInvitationEmail: vi.fn() }));

import { searchReviewerCandidatesAction } from "@/app/actions/reviews";

describe("searchReviewerCandidatesAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveUser.mockResolvedValue({
      frozen: false,
      user: { id: "u-eic", email: "eic@example.edu" },
    });
    mocks.allowSearchRequest.mockResolvedValue(true);
    mocks.isUserAdmin.mockResolvedValue(false);
    mocks.roleFindMany.mockResolvedValue([{ roleTitle: "EDITOR_IN_CHIEF" }]);
  });

  it("returns declined same-round candidates marked unavailable instead of hiding them", async () => {
    mocks.manuscriptFindUnique.mockResolvedValue({
      id: "ms-1",
      venueId: "v-1",
      authorId: "u-author",
      round: 0,
      reviews: [
        {
          reviewerId: "u-declined",
          round: 0,
          invitationStatus: "DECLINED",
          conflictDeclaredAt: null,
        },
        {
          reviewerId: "u-assigned",
          round: 0,
          invitationStatus: "PENDING",
          conflictDeclaredAt: null,
        },
      ],
    });
    mocks.userFindMany.mockResolvedValue([
      { id: "u-declined", name: "Harshit", handle: "harshit", email: "harshit@example.edu" },
      { id: "u-assigned", name: "Hana", handle: "hana", email: "hana@example.edu" },
      { id: "u-open", name: "Hira", handle: "hira", email: "hira@example.edu" },
    ]);

    const results = await searchReviewerCandidatesAction("har", "ms-1");

    expect(results).toEqual([
      {
        id: "u-declined",
        name: "Harshit",
        handle: "harshit",
        email: "harshit@example.edu",
        unavailableReason: "declined-this-round",
      },
      {
        id: "u-assigned",
        name: "Hana",
        handle: "hana",
        email: "hana@example.edu",
        unavailableReason: "already-assigned",
      },
      {
        id: "u-open",
        name: "Hira",
        handle: "hira",
        email: "hira@example.edu",
      },
    ]);
  });
});
