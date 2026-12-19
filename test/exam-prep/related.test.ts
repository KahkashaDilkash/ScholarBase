import { beforeEach, describe, expect, it, vi } from "vitest";

const semantic = vi.hoisted(() => ({ getRelatedContent: vi.fn() }));
const loader = vi.hoisted(() => ({ loadContentPage: vi.fn() }));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/semantic/related", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/semantic/related")>();
  return { ...actual, getRelatedContent: semantic.getRelatedContent };
});
vi.mock("@/lib/tri-split/modules/registry", () => ({
  loadContentPage: loader.loadContentPage,
}));

import { getRelatedExamQuestions } from "@/lib/exam-prep/related";

const source = {
  id: "q1",
  subject: { slug: "general" },
  unit: { slug: "unit-1" },
  paper: { slug: "paper-1" },
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "q2",
    slug: "q2-slug",
    stem: "<p>Study the table</p>",
    topic: "Data Interpretation",
    author: { name: "Ada", handle: "ada", avatarUrl: "https://cdn/ada.png" },
    paper: { title: "UGC NET Paper 1" },
    ...overrides,
  };
}

describe("related exam questions", () => {
  beforeEach(() => {
    semantic.getRelatedContent.mockReset();
    loader.loadContentPage.mockReset();
  });

  it("returns semantic matches without touching the list loader", async () => {
    const items = [
      {
        id: "q9",
        href: "/learn/questions/q9",
        title: "Near",
        similarity: 0.9,
      },
    ];
    semantic.getRelatedContent.mockResolvedValue(items);

    await expect(getRelatedExamQuestions(source)).resolves.toBe(items);
    expect(loader.loadContentPage).not.toHaveBeenCalled();
  });

  it("falls back to the same paper and maps rows for the sidebar", async () => {
    semantic.getRelatedContent.mockResolvedValue([]);
    loader.loadContentPage.mockResolvedValue([
      row(),
      row({ id: "q1", slug: "source" }),
      row({ id: "q3", slug: "q3-slug" }),
    ]);

    const items = await getRelatedExamQuestions(source);

    expect(loader.loadContentPage).toHaveBeenCalledWith(
      "EXAM_QUESTION",
      expect.objectContaining({ paperSlug: "paper-1", pageSize: 6 }),
    );
    expect(items.map((item) => item.id)).toEqual(["q2", "q3"]);
    expect(items[0]).toMatchObject({
      href: "/learn/questions/q2-slug",
      title: "Study the table",
      subtitle: "Data Interpretation",
      authorName: "Ada",
      authorHandle: "ada",
      avatarUrl: "https://cdn/ada.png",
      similarity: 0,
    });
  });

  it("prefers the unit, then the subject, when there is no paper", async () => {
    semantic.getRelatedContent.mockResolvedValue([]);
    loader.loadContentPage.mockResolvedValue([]);

    await getRelatedExamQuestions({
      id: "q1",
      subject: { slug: "general" },
      unit: { slug: "unit-1" },
    });
    expect(loader.loadContentPage).toHaveBeenLastCalledWith(
      "EXAM_QUESTION",
      expect.objectContaining({ unitSlug: "unit-1" }),
    );

    await getRelatedExamQuestions({ id: "q1", subject: { slug: "general" } });
    expect(loader.loadContentPage).toHaveBeenLastCalledWith(
      "EXAM_QUESTION",
      expect.objectContaining({ subjectSlug: "general" }),
    );
  });

  it("stays empty instead of failing the page when the fallback throws", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    semantic.getRelatedContent.mockResolvedValue([]);
    loader.loadContentPage.mockRejectedValue(new Error("redis down"));

    await expect(getRelatedExamQuestions(source)).resolves.toEqual([]);
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
