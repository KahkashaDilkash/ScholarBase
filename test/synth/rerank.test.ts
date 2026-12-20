import { describe, expect, it, vi } from "vitest";

const findUniqueMock = vi.fn();
const embedTextsMock = vi.fn();
const assertProjectRoleMock = vi.fn();

vi.mock("@/lib/db", () => ({
  default: { reviewProject: { findUnique: (...args: unknown[]) => findUniqueMock(...args) } },
}));

vi.mock("@/lib/semantic/model", () => ({
  embedTexts: (...args: unknown[]) => embedTextsMock(...args),
}));

vi.mock("@/lib/synth/access", () => ({
  assertProjectRole: (...args: unknown[]) => assertProjectRoleMock(...args),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
}));

import { rerankProjectQueue } from "@/lib/synth/rerank";

describe("Scholar Synth semantic reranking", () => {
  it("does not treat unresolved full-text papers as positive seeds", async () => {
    assertProjectRoleMock.mockResolvedValue("REVIEWER");
    findUniqueMock.mockResolvedValue({
      title: "Review",
      researchQuestion: "",
      papers: [
        {
          id: "full-text-pending",
          stage: "FULL_TEXT",
          finalStatus: "PENDING",
          work: { id: "w1", title: "Pending study", abstract: "pending" },
        },
        {
          id: "queue",
          stage: "TITLE_ABSTRACT",
          finalStatus: "PENDING",
          work: { id: "w2", title: "Queue study", abstract: "queue" },
        },
      ],
    });
    embedTextsMock.mockResolvedValue([[1, 0], [0, 1], [1, 1]]);

    const result = await rerankProjectQueue({ projectId: "p1", userId: "u1" });

    expect(result.positiveSeeds).toBe(0);
    expect(result.scores.queue).toBeDefined();
    expect(embedTextsMock).toHaveBeenCalledWith(["Review"]);
  });
});
