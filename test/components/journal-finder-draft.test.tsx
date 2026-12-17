/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const getJournalCardsByIds = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({
  user: { id: "user-1" } as { id: string } | null,
  openAuthModal: vi.fn(),
}));

vi.mock("@/app/actions/journals", () => ({
  getJournalCardsByIds,
}));

vi.mock("@/hooks/useUser", () => ({
  useUser: () => ({ user: auth.user, loading: false }),
}));

vi.mock("@/components/interactions/AuthModal", () => ({
  useAuthModal: () => ({ openAuthModal: auth.openAuthModal }),
}));

import { JournalFinder } from "@/components/journals/JournalFinder";
import {
  JournalFinderResultsProvider,
  useJournalFinderResults,
} from "@/components/journals/JournalFinderResultsContext";
import { JournalFinderTabs } from "@/components/journals/JournalFinderTabs";

const DRAFT_KEY = "journal-finder-abstract-v1";

function ResultsProbe() {
  const { results } = useJournalFinderResults();
  return results ? <p data-testid="match-count">{results.length}</p> : null;
}

describe("Journal Finder abstract draft", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    getJournalCardsByIds.mockReset();
    auth.user = { id: "user-1" };
    auth.openAuthModal.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  const renderFinder = async () => {
    await act(async () => {
      root.render(
        <JournalFinderResultsProvider>
          <JournalFinderTabs />
          <JournalFinder />
          <ResultsProbe />
        </JournalFinderResultsProvider>,
      );
    });
  };

  it("saves the abstract locally and restores it after remount", async () => {
    await renderFinder();
    const textarea = container.querySelector<HTMLTextAreaElement>(
      "#journal-finder-abstract",
    );
    expect(textarea).toBeTruthy();

    const draft =
      "A research abstract that should stay available after refreshing the finder.";
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    await act(async () => {
      setValue.call(textarea!, draft);
      textarea!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(localStorage.getItem(DRAFT_KEY)).toContain(draft);

    act(() => root.unmount());
    root = createRoot(container);
    await renderFinder();

    expect(
      container.querySelector<HTMLTextAreaElement>(
        "#journal-finder-abstract",
      )?.value,
    ).toBe(draft);
    expect(container.textContent).toContain("Draft saved in this browser until cleared.");

    const clearButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Clear draft",
    );
    expect(clearButton).toBeTruthy();
    await act(async () => clearButton?.click());
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(
      container.querySelector<HTMLTextAreaElement>(
        "#journal-finder-abstract",
      )?.value,
    ).toBe("");
  });

  it("opens the auth modal instead of matching when the visitor is signed out", async () => {
    auth.user = null;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await renderFinder();
    const textarea = container.querySelector<HTMLTextAreaElement>(
      "#journal-finder-abstract",
    )!;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;

    await act(async () => {
      setValue.call(
        textarea,
        "A sufficiently long abstract for matching.".repeat(4),
      );
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(auth.openAuthModal).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getJournalCardsByIds).not.toHaveBeenCalled();
  });

  it("publishes matches for the catalogue list instead of rendering a separate card stack", async () => {
    getJournalCardsByIds.mockResolvedValue([
      {
        id: "journal-1",
        title: "Journal of Research",
      },
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          results: [
            {
              id: "journal-1",
              title: "Journal of Research",
              publisher: "ScholarBase Press",
              website: null,
              about: "A broad research journal.",
              subjectArea: "Research",
              openAlexDoajListed: false,
              doajSubjects: null,
              doajKeywords: null,
              doajHasApc: null,
              doajApcAmount: null,
              scopusIndexStatus: "NONE",
              scopusDataVersion: null,
              scopusSubjectAreas: [],
              abdcRanking: "NONE",
              abdcYear: null,
              jcrImpactFactor: null,
              jcrYear: null,
              jcrQuartile: "NONE",
              jcrDisciplines: [],
              sjrScore: null,
              sjrYear: null,
              sjrQuartile: "NONE",
              scimagoCategories: [],
              scimagoAreas: [],
            },
          ],
        }),
      }),
    );

    await renderFinder();
    const textarea = container.querySelector<HTMLTextAreaElement>(
      "#journal-finder-abstract",
    )!;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;

    await act(async () => {
      setValue.call(textarea, "A sufficiently long abstract for matching.".repeat(4));
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="match-count"]')?.textContent).toBe(
      "1",
    );
    expect(container.textContent).not.toContain("Trending");
    expect(getJournalCardsByIds).toHaveBeenCalledWith(["journal-1"]);
    expect(container.textContent).not.toContain("Potential journal matches");
  });

  it("renders the Find journals button inline in the matcher filter row", async () => {
    await renderFinder();

    const filterGroup = container.querySelector('[role="group"][aria-label="Filters"]');
    const submitButton = container.querySelector('button[type="submit"]');
    expect(filterGroup).toBeTruthy();
    expect(submitButton).toBeTruthy();
    expect(container.querySelector("form")?.contains(filterGroup)).toBe(true);
    expect(filterGroup!.contains(submitButton)).toBe(true);
    expect(filterGroup!.className).toContain("sm:flex-nowrap");
  });

  it("sends matcher filter selections independently without mutating the page URL", async () => {
    getJournalCardsByIds.mockResolvedValue([{ id: "journal-1", title: "Journal of Research" }]);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        results: [{ id: "journal-1" }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const initialSearch = window.location.search;
    await renderFinder();

    const scopusChip = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("Scopus"),
    );
    expect(scopusChip).toBeTruthy();
    await act(async () => scopusChip!.click());

    const indexedCheckbox = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find((input) => input.closest("label")?.textContent?.includes("Indexed"));
    expect(indexedCheckbox).toBeTruthy();
    await act(async () => indexedCheckbox!.click());

    expect(window.location.search).toBe(initialSearch);

    const textarea = container.querySelector<HTMLTextAreaElement>(
      "#journal-finder-abstract",
    )!;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    await act(async () => {
      setValue.call(textarea, "A sufficiently long abstract for matching.".repeat(4));
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.filters).toEqual({ scopus: ["VERIFIED"] });
  });
});
