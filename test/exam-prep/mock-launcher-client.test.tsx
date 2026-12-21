/**
 * @vitest-environment jsdom
 *
 * The CBT Mocks paper list used to render one capped batch with no search or
 * subject filter. It now shares the Question Bank toolbar and pages 10 at a
 * time, passing the applied search/filter to the server action.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MockLauncherClient } from "@/components/exam-prep/MockLauncherClient";
import { EXAM_LIST_PAGE_SIZE } from "@/lib/exam-prep/pagination";
import { ToastProvider } from "@/components/ui/Toast";

const getExamPaperPage = vi.hoisted(() => vi.fn());

vi.mock("@/app/actions/exam-prep", () => ({ getExamPaperPage }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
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

const subjects = [
  {
    id: "s1",
    name: "General Paper",
    slug: "general",
    examType: "UGC_NET",
    units: [],
  },
  {
    id: "s2",
    name: "Commerce",
    slug: "commerce",
    examType: "UGC_NET",
    units: [],
  },
];

const papers = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    slug: `paper-${index}`,
    title: `Paper ${index}`,
    year: 2025,
    session: "June",
    shift: "Shift 1",
    durationMinutes: 120,
    totalMarks: 200,
    attemptCount: 0,
    subject: { name: "Commerce", slug: "commerce" },
  }));

describe("MockLauncherClient paper discovery", () => {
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
    window.history.replaceState({}, "", "/learn?tab=mocks");

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    getExamPaperPage.mockReset();
    getExamPaperPage.mockResolvedValue({ items: [], hasMore: false });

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

  it("renders the shared search bar and subject filter", () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <MockLauncherClient
              subjects={subjects}
              papers={papers(EXAM_LIST_PAGE_SIZE)}
              initialFilterValues={{ subject: ["commerce"] }}
            />
          </ToastProvider>
        </QueryClientProvider>,
      );
    });

    const search = container.querySelector<HTMLInputElement>(
      'input[placeholder="Search papers by title, year, session, or subject..."]',
    );
    expect(search).not.toBeNull();
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.some((button) => button.textContent?.includes("Subject"))).toBe(
      true,
    );
    expect(buttons.some((button) => button.textContent?.includes("Clear all"))).toBe(
      true,
    );
  });

  it("bounds the drill select grid to one column on narrow viewports", () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <MockLauncherClient
              subjects={subjects}
              papers={papers(EXAM_LIST_PAGE_SIZE)}
              initialFilterValues={{}}
            />
          </ToastProvider>
        </QueryClientProvider>,
      );
    });

    const selects = Array.from(
      container.querySelectorAll<HTMLSelectElement>('select[name], select'),
    );
    const drillGrid = selects[0]?.closest("form")?.querySelector("div.grid");
    expect(drillGrid).not.toBeNull();
    expect(drillGrid?.className).toContain("grid-cols-1");
    expect(drillGrid?.className).toContain("sm:grid-cols-3");
  });

  it("loads the next page with the active subject filter and a cursor", async () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <MockLauncherClient
              subjects={subjects}
              papers={papers(EXAM_LIST_PAGE_SIZE)}
              initialFilterValues={{ subject: ["commerce"] }}
            />
          </ToastProvider>
        </QueryClientProvider>,
      );
    });

    expect(MockIntersectionObserver.latest).not.toBeNull();
    act(() => MockIntersectionObserver.latest!.trigger());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getExamPaperPage).toHaveBeenCalledWith({
      q: "",
      subjectSlug: "commerce",
      limit: EXAM_LIST_PAGE_SIZE,
      cursor: `p${EXAM_LIST_PAGE_SIZE - 1}`,
    });
  });
});
