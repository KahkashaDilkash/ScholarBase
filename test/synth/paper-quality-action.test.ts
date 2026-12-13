import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, resetFakeDb } from "../fake-prisma";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

vi.mock("@/lib/auth", () => ({
  getActiveUser: vi.fn(async () => ({
    user: { id: "user-1" },
    frozen: false,
  })),
}));

vi.mock("@/lib/synth/access", () => ({
  assertProjectRole: vi.fn(async () => "OWNER"),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { updatePaperQualityAction } from "@/app/actions/synth";

describe("updatePaperQualityAction", () => {
  beforeEach(() => {
    resetFakeDb();
    fakeDb.seed("reviewPaper", [
      { id: "rp-1", projectId: "proj-1", qualityScore: null, qualityNotes: null },
    ]);
  });

  it("persists the star rating and returns the updated row", async () => {
    const res = await updatePaperQualityAction({
      projectId: "proj-1",
      reviewPaperId: "rp-1",
      qualityScore: 3,
    });

    expect(res).toEqual({
      success: true,
      data: { id: "rp-1", qualityScore: 3 },
    });
    const stored = fakeDb.rows("reviewPaper").find((r) => r.id === "rp-1");
    expect(stored?.qualityScore).toBe(3);
  });

  it("clears the rating when the same star is toggled off", async () => {
    fakeDb.seed("reviewPaper", [
      { id: "rp-2", projectId: "proj-1", qualityScore: 4, qualityNotes: null },
    ]);

    const res = await updatePaperQualityAction({
      projectId: "proj-1",
      reviewPaperId: "rp-2",
      qualityScore: null,
    });

    expect(res.success).toBe(true);
    const stored = fakeDb.rows("reviewPaper").find((r) => r.id === "rp-2");
    expect(stored?.qualityScore).toBeNull();
  });

  it("rejects a rating outside 1-5 at the boundary", async () => {
    const res = await updatePaperQualityAction({
      projectId: "proj-1",
      reviewPaperId: "rp-1",
      qualityScore: 9,
    });
    expect(res).toEqual({
      success: false,
      error: "Invalid quality appraisal input.",
    });
  });
});
