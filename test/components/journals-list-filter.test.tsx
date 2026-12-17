/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const getJournals = vi.hoisted(() => vi.fn(async () => []));
const getJournalCardsByIds = vi.hoisted(() => vi.fn(async () => []));

vi.mock("@tanstack/react-query", () => ({
  useIsFetching: () => 0,
  useQueryClient: () => ({}),
}));

vi.mock("@/app/actions/journals", () => ({
  getJournals,
  getJournalCardsByIds,
}));

vi.mock("@/hooks/useUser", () => ({
  useUser: () => ({ user: { id: "user-1" }, isLoading: false }),
}));

vi.mock("@/components/interactions/AuthModal", () => ({
  useAuthModal: () => ({ openAuthModal: vi.fn() }),
}));

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/layout/CacheBackedList", () => ({
  CacheBackedList: ({
    queryKey,
  }: {
    queryKey: readonly unknown[];
  }) => <div data-testid="catalogue-list" data-query-key={JSON.stringify(queryKey)} />,
}));

vi.mock("@/components/journals/JournalCard", () => ({
  JournalCard: ({ journal }: { journal: { id: string; title: string } }) => (
    <div data-testid="journal-card">{journal.title}</div>
  ),
}));

import { JournalFinder } from "@/components/journals/JournalFinder";
import { JournalFinderResultsProvider } from "@/components/journals/JournalFinderResultsContext";
import { JournalsList } from "@/components/journals/JournalsList";

describe("Journal Finder split filters", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    getJournals.mockClear();
    getJournalCardsByIds.mockClear();
    window.history.replaceState(null, "", "/journal-finder");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const renderPage = async () => {
    await act(async () => {
      root.render(
        <JournalFinderResultsProvider>
          <JournalFinder />
          <JournalsList
            journals={[]}
            currentUserId="user-1"
            initialQuery=""
            initialFilters={{}}
          />
        </JournalFinderResultsProvider>,
      );
    });
  };

  it("places Find journals inline with the abstract matcher filter and a separate filter below the catalogue search bar", async () => {
    await renderPage();

    const filterGroups = Array.from(
      container.querySelectorAll('[role="group"][aria-label="Filters"]'),
    );
    expect(filterGroups).toHaveLength(2);

    const [matcherFilter, catalogueFilter] = filterGroups;
    const findButton = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "Find journals",
    )!;
    const searchInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="Search by title or ISSN..."]',
    )!;
    const catalogueList = container.querySelector('[data-testid="catalogue-list"]')!;

    // Matcher filter shares the same non-wrapping desktop row as Find journals.
    expect(matcherFilter.contains(findButton)).toBe(true);
    expect(matcherFilter.className).toContain("sm:flex-nowrap");

    // Catalogue filter sits directly below the search input and above the list.
    expect(
      searchInput.compareDocumentPosition(catalogueFilter) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      catalogueFilter.compareDocumentPosition(catalogueList) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps the abstract matcher filter and catalogue search filter completely independent", async () => {
    vi.useFakeTimers();
    await renderPage();

    const [matcherFilter, catalogueFilter] = Array.from(
      container.querySelectorAll('[role="group"][aria-label="Filters"]'),
    );

    // Toggle "Scopus" -> "Indexed" in the catalogue filter below the search bar.
    const catalogueScopus = Array.from(catalogueFilter.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("Scopus"),
    )!;
    await act(async () => catalogueScopus.click());
    const catalogueCheckbox = Array.from(
      catalogueFilter.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find((input) => input.closest("label")?.textContent?.includes("Indexed"))!;
    await act(async () => catalogueCheckbox.click());

    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    // Catalogue query key updates and URL reflects the catalogue filter,
    // while the matcher filter stays untouched (no active count badges).
    expect(
      container.querySelector('[data-testid="catalogue-list"]')?.getAttribute(
        "data-query-key",
      ),
    ).toContain("scopus:VERIFIED");
    expect(window.location.search).toContain("scopus=VERIFIED");
    expect(matcherFilter.textContent).not.toContain("Clear all");

    // Toggle "ABDC" -> "A*" in the matcher filter.
    const matcherAbdc = Array.from(matcherFilter.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("ABDC"),
    )!;
    await act(async () => matcherAbdc.click());
    const matcherCheckbox = Array.from(
      matcherFilter.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find((input) => input.closest("label")?.textContent?.includes("A*"))!;
    await act(async () => matcherCheckbox.click());

    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    // Matcher filter has its own Clear all, and catalogue query key & URL did not pick up ABDC.
    expect(matcherFilter.textContent).toContain("Clear all");
    expect(
      container.querySelector('[data-testid="catalogue-list"]')?.getAttribute(
        "data-query-key",
      ),
    ).not.toContain("abdc");
    expect(window.location.search).not.toContain("abdc");
  });
});
