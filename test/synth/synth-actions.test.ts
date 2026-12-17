import { beforeEach, describe, expect, it, vi } from "vitest";

const getActiveUserMock = vi.fn();
const checkRateLimitMock = vi.fn();
const assertProjectRoleMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  getActiveUser: (...args: unknown[]) => getActiveUserMock(...args),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => checkRateLimitMock(...args),
  RATE_LIMIT_ERROR: "Too many requests. Please slow down.",
  RATE_LIMIT_DEGRADED_ERROR: "Rate limit unavailable.",
}));

vi.mock("@/lib/synth/access", () => ({
  assertProjectRole: (...args: unknown[]) => assertProjectRoleMock(...args),
  createSynthSlug: (title: string) => `${title.toLowerCase()}-1234`,
  loadProjectWorkspace: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import {
  createReviewProjectAction,
  inviteCollaboratorAction,
  removeCollaboratorAction,
  revertScreeningDecisionAction,
  submitScreeningDecisionAction,
} from "@/app/actions/synth";

describe("Scholar Synth server actions security & validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getActiveUserMock.mockResolvedValue({
      frozen: false,
      user: { id: "user-1", email: "scholar@uni.edu" },
    });
    checkRateLimitMock.mockResolvedValue({ allowed: true, degraded: false });
    assertProjectRoleMock.mockResolvedValue("OWNER");
  });

  it("rejects frozen accounts on createReviewProjectAction", async () => {
    getActiveUserMock.mockResolvedValue({
      frozen: true,
      message: "Account is frozen.",
    });

    const res = await createReviewProjectAction({
      title: "ESG Systematic Review",
      framework: "PICO",
      presetKey: "empirical_quant",
      isBlindScreening: false,
      inclusionCriteria: [],
      exclusionCriteria: [],
    });

    expect(res).toEqual({ success: false, error: "Account is frozen." });
  });

  it("fails closed when write rate limit is degraded or exceeded", async () => {
    checkRateLimitMock.mockResolvedValue({ allowed: false, degraded: true });

    const res = await submitScreeningDecisionAction({
      projectId: "proj-1",
      reviewPaperId: "rp-1",
      stage: "TITLE_ABSTRACT",
      decision: "INCLUDED",
    });

    expect(res).toEqual({ success: false, error: "Rate limit unavailable." });
  });

  it("rejects short project titles at the Zod boundary", async () => {
    const res = await createReviewProjectAction({
      title: "Hi",
      framework: "PICO",
      presetKey: "empirical_quant",
      isBlindScreening: false,
      inclusionCriteria: [],
      exclusionCriteria: [],
    });

    expect(res.success).toBe(false);
  });

  it("enforces owner role before removing a collaborator", async () => {
    assertProjectRoleMock.mockRejectedValue(
      new Error("You do not have permission for this Scholar Synth project."),
    );

    const res = await removeCollaboratorAction("proj-1", "collab-2");
    expect(res).toEqual({
      success: false,
      error: "You do not have permission for this Scholar Synth project.",
    });
    expect(assertProjectRoleMock).toHaveBeenCalledWith("proj-1", "user-1", "OWNER");
  });

  it("validates collaborator invite identifiers", async () => {
    const res = await inviteCollaboratorAction({
      projectId: "proj-1",
      identifier: "a",
      role: "REVIEWER",
    });
    expect(res.success).toBe(false);

    const missingBoth = await inviteCollaboratorAction({
      projectId: "proj-1",
      role: "REVIEWER",
    });
    expect(missingBoth.success).toBe(false);
  });

  it("enforces role and rate limit on revertScreeningDecisionAction", async () => {
    checkRateLimitMock.mockResolvedValue({ allowed: false, degraded: false });
    const limited = await revertScreeningDecisionAction({
      projectId: "proj-1",
      reviewPaperId: "rp-1",
      previousStage: "TITLE_ABSTRACT",
      previousStatus: "PENDING",
      stageVotedAt: "TITLE_ABSTRACT",
    });
    expect(limited.success).toBe(false);

    checkRateLimitMock.mockResolvedValue({ allowed: true, degraded: false });
    assertProjectRoleMock.mockRejectedValue(new Error("Forbidden"));
    const forbidden = await revertScreeningDecisionAction({
      projectId: "proj-1",
      reviewPaperId: "rp-1",
      previousStage: "TITLE_ABSTRACT",
      previousStatus: "PENDING",
      stageVotedAt: "TITLE_ABSTRACT",
    });
    expect(forbidden).toEqual({ success: false, error: "Forbidden" });
  });
});
