import { describe, expect, it, vi } from "vitest";

/**
 * `createContentList` merges the shared card relations into every module
 * projection. Without this, the All tab and the Trending tab read the same
 * relation from two definitions and a relation-backed chip can disappear on
 * one of them.
 */
const captured: Record<string, unknown>[] = [];
vi.mock("@/lib/tri-split/factory", () => ({
  createTriSplitList: (args: Record<string, unknown>) => {
    captured.push(args);
    return { fetchPage: async () => ({}), revalidate: () => {} };
  },
}));

const { createContentList } = await import("@/lib/tri-split/content");
const { cardRelationsFor } = await import("@/lib/tri-split/card-relations");

describe("createContentList card relations", () => {
  it("merges the shared author and module relations into the select", () => {
    createContentList({
      module: "CALL_FOR_PAPER",
      tag: "callForPapers-public",
      where: { isDeleted: false },
      select: { id: true, title: true },
    });

    const select = captured[0]!.select as Record<string, unknown>;
    expect(select).toMatchObject(cardRelationsFor("CALL_FOR_PAPER"));
    expect(select).toMatchObject({
      journal: { select: { id: true, title: true } },
      author: { select: expect.objectContaining({ id: true, name: true }) },
      id: true,
      title: true,
    });
  });

  it("keeps exam question taxonomy relations on the list projection too", () => {
    createContentList({
      module: "EXAM_QUESTION",
      tag: "exam-questions-public",
      where: { isDeleted: false },
      select: { id: true, stem: true },
    });

    const select = captured[1]!.select as Record<string, unknown>;
    expect(select).toMatchObject(cardRelationsFor("EXAM_QUESTION"));
    expect(select).toMatchObject({
      subject: { select: expect.objectContaining({ name: true }) },
      unit: { select: expect.objectContaining({ title: true }) },
      paper: { select: expect.objectContaining({ year: true }) },
      questionGroup: { select: expect.objectContaining({ stimulusText: true }) },
    });
  });

  it("lets a module's own author projection win over the shared default", () => {
    createContentList({
      module: "SOCIAL_POST",
      tag: "feed-public",
      where: { isDeleted: false },
      select: {
        id: true,
        author: { select: { id: true, name: true, handle: true, bio: true } },
      },
    });

    const select = captured[2]!.select as {
      author: { select: Record<string, unknown> };
    };
    expect(select.author.select).toEqual({
      id: true,
      name: true,
      handle: true,
      bio: true,
    });
  });
});
