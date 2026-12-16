/**
 * @vitest-environment jsdom
 *
 * The Question Bank list pages 10 rows per request. `CacheBackedList` seeds
 * `hasMore` from `initialItems.length === chunkSize`, so the caller must pass a
 * matching `chunkSize`; otherwise a full first page is treated as the end and
 * the sentinel never loads page two.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ExamQuestionList } from "@/components/exam-prep/ExamQuestionList";
import { EXAM_LIST_PAGE_SIZE } from "@/lib/exam-prep/pagination";
import type { ExamQuestionCardData } from "@/components/exam-prep/ExamQuestionCard";
import { ToastProvider } from "@/components/ui/Toast";

const getExamQuestions = vi.hoisted(() => vi.fn());

vi.mock("@/app/actions/exam-prep", () => ({ getExamQuestions }));
vi.mock("@/components/exam-prep/ExamQuestionCard", () => ({
  ExamQuestionCard: ({ question }: { question: { id: string } }) => (
    <li>{question.id}</li>
  ),
}));

class MockIntersectionObserver {
  static latest: MockIntersectionObserver | null = null;
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.latest = this;
  }

  observe() {}
  unobserve() {}
  disconnect() {}

  trigger() {
    this.callback(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

const questions = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `q${index}`,
  })) as unknown as ExamQuestionCardData[];

describe("ExamQuestionList pagination", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    (
      globalThis as unknown as { IntersectionObserver: unknown }
    ).IntersectionObserver = MockIntersectionObserver;
    MockIntersectionObserver.latest = null;
    window.history.replaceState({}, "", "/learn");

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    getExamQuestions.mockReset();
    getExamQuestions.mockResolvedValue([]);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    queryClient.clear();
    delete (globalThis as unknown as { IntersectionObserver?: unknown })
      .IntersectionObserver;
    window.history.replaceState({}, "", "/");
  });

  it("keeps loading more after a full server-rendered first page", async () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <ExamQuestionList
              questions={questions(EXAM_LIST_PAGE_SIZE)}
              subjects={[]}
              initialFilterValues={{}}
            />
          </ToastProvider>
        </QueryClientProvider>,
      );
    });

    // A full first page must leave the sentinel enabled.
    expect(MockIntersectionObserver.latest).not.toBeNull();

    act(() => MockIntersectionObserver.latest!.trigger());
    await act(async () => {
      await Promise.resolve();
    });

    expect(getExamQuestions).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: `q${EXAM_LIST_PAGE_SIZE - 1}`,
        limit: EXAM_LIST_PAGE_SIZE,
      }),
    );
  });
});
