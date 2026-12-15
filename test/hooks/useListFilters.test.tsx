/**
 * @vitest-environment jsdom
 *
 * `useListFilters` is the one place the Journal Finder page reads/writes
 * structured filters. Chips update immediately, the list fetch waits for the
 * debounce, and the URL mirrors the applied set with a shallow replaceState so
 * the view stays shareable without an RSC navigation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { useListFilters } from "@/hooks/useListFilters";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { serializeFilterValues } from "@/lib/list-filters/parse";
import type { FilterSpec, FilterValues } from "@/lib/list-filters/types";

function Host({ initialValues }: { initialValues?: FilterValues }) {
  const { values, appliedValues, activeCount, toggle, clearAll, clearField } =
    useListFilters(JOURNAL_FILTER_SPEC, "/journal-finder", initialValues);

  return (
    <>
      <button id="wos-indexed" onClick={() => toggle("wos", "INDEXED")}>
        wos
      </button>
      <button id="abdc-a" onClick={() => toggle("abdc", "A")}>
        abdc a
      </button>
      <button id="abdc-a-star" onClick={() => toggle("abdc", "A_STAR")}>
        abdc a*
      </button>
      <button id="scopus-stale" onClick={() => toggle("scopus", "STALE")}>
        scopus formerly
      </button>
      <button id="scopus-verified" onClick={() => toggle("scopus", "VERIFIED")}>
        scopus indexed
      </button>
      <button id="clear-wos" onClick={() => clearField("wos")}>
        clear wos
      </button>
      <button id="clear-all" onClick={clearAll}>
        clear all
      </button>
      <span data-testid="state">
        {`${serializeFilterValues(values)}|${serializeFilterValues(appliedValues)}|${activeCount}`}
      </span>
    </>
  );
}

describe("useListFilters", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/journal-finder?tab=latest");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    window.history.replaceState({}, "", "/");
  });

  const draw = (initialValues?: FilterValues) =>
    act(() => {
      root.render(<Host initialValues={initialValues} />);
    });

  const state = () =>
    container.querySelector('[data-testid="state"]')!.textContent;

  const click = (selector: string) =>
    act(() => {
      container
        .querySelector(selector)!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
    });

  const waitDebounce = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

  it("starts from the values the server rendered", () => {
    draw({ wos: ["INDEXED"] });

    expect(state()).toBe("wos:INDEXED|wos:INDEXED|1");
  });

  it("updates the chips immediately but the fetch values after the debounce", async () => {
    draw();
    click("#wos-indexed");

    expect(state()).toBe("wos:INDEXED||1");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(249);
    });
    expect(state()).toBe("wos:INDEXED||1");

    await waitDebounce();
    expect(state()).toBe("wos:INDEXED|wos:INDEXED|1");
  });

  it("orders selections by the spec regardless of click order", async () => {
    draw();
    click("#abdc-a");
    click("#abdc-a-star");
    await waitDebounce();

    expect(state()).toBe("abdc:A_STAR,A|abdc:A_STAR,A|2");
  });

  it("toggling a selected option removes it", async () => {
    draw({ wos: ["INDEXED"] });
    click("#wos-indexed");
    await waitDebounce();

    expect(state()).toBe("||0");
  });

  it("allows both Scopus statuses together", async () => {
    draw();
    click("#scopus-verified");
    click("#scopus-stale");
    await waitDebounce();

    expect(state()).toBe("scopus:VERIFIED,STALE|scopus:VERIFIED,STALE|2");
  });

  it("clears one field or everything", async () => {
    draw({ wos: ["INDEXED"], abdc: ["A"] });

    click("#clear-wos");
    await waitDebounce();
    expect(state()).toBe("abdc:A|abdc:A|1");

    click("#clear-all");
    await waitDebounce();
    expect(state()).toBe("||0");
  });

  it("mirrors applied filters into the URL, preserving other params", async () => {
    draw();
    click("#abdc-a");
    await waitDebounce();

    expect(window.location.search).toBe("?tab=latest&abdc=A");
    expect(window.location.pathname).toBe("/journal-finder");
  });
});

function SortHost({ initialSort }: { initialSort?: string }) {
  const { sort, setSort } = useListFilters(
    JOURNAL_FILTER_SPEC,
    "/grants",
    {},
    {
      sorts: [
        { value: "newest", label: "Newest" },
        {
          value: "deadline",
          label: "Deadline",
          orderBy: [{ deadline: "asc" }],
        },
      ],
      initialSort,
    },
  );

  return (
    <>
      <button id="sort-deadline" onClick={() => setSort("deadline")}>
        deadline
      </button>
      <button id="sort-newest" onClick={() => setSort("newest")}>
        newest
      </button>
      <span data-testid="sort">{sort}</span>
    </>
  );
}

describe("useListFilters sort", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    window.history.replaceState({}, "", "/grants?tab=latest");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.history.replaceState({}, "", "/");
  });

  const draw = (initialSort?: string) =>
    act(() => {
      root.render(<SortHost initialSort={initialSort} />);
    });
  const sort = () => container.querySelector('[data-testid="sort"]')!.textContent;
  const click = (selector: string) =>
    act(() => {
      container
        .querySelector(selector)!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
    });

  it("defaults to newest and ignores an unknown sort", () => {
    draw();
    expect(sort()).toBe("newest");

    draw("not-a-sort");
    expect(sort()).toBe("newest");
  });

  it("honours a known initial sort", () => {
    draw("deadline");
    expect(sort()).toBe("deadline");
  });

  it("writes the selected sort to the URL and removes it on newest", () => {
    draw();
    click("#sort-deadline");
    expect(window.location.search).toBe("?tab=latest&sort=deadline");

    click("#sort-newest");
    expect(window.location.search).toBe("?tab=latest");
  });
});

const DEPENDENT_SPEC = (values: FilterValues): FilterSpec => [
  {
    key: "subject",
    label: "Subject",
    column: "subjectId",
    options: [
      { value: "general", label: "General" },
      { value: "commerce", label: "Commerce" },
    ],
  },
  {
    key: "unit",
    label: "Unit",
    column: "unitId",
    options:
      values.subject?.[0] === "commerce"
        ? [{ value: "accounting", label: "Accounting" }]
        : [],
  },
];

function SingleHost({ initialValues }: { initialValues?: FilterValues }) {
  const { values, appliedValues, toggle, clearField } = useListFilters(
    DEPENDENT_SPEC,
    "/learn",
    initialValues,
    { singleSelect: true },
  );

  const chooseSubject = (slug: string) => {
    toggle("subject", slug);
    clearField("unit");
  };

  return (
    <>
      <button id="general" onClick={() => chooseSubject("general")}>
        general
      </button>
      <button id="commerce" onClick={() => chooseSubject("commerce")}>
        commerce
      </button>
      <button id="accounting" onClick={() => toggle("unit", "accounting")}>
        accounting
      </button>
      <span data-testid="state">
        {`${serializeFilterValues(values)}|${serializeFilterValues(appliedValues)}`}
      </span>
    </>
  );
}

describe("useListFilters single-select and dependent specs", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/learn");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    window.history.replaceState({}, "", "/");
  });

  const draw = (initialValues?: FilterValues) =>
    act(() => {
      root.render(<SingleHost initialValues={initialValues} />);
    });
  const click = (selector: string) =>
    act(() => {
      container
        .querySelector(selector)!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
    });
  const waitDebounce = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

  it("replaces the selection instead of accumulating it", async () => {
    draw();
    click("#general");
    click("#commerce");
    await waitDebounce();

    expect(container.querySelector('[data-testid="state"]')!.textContent).toBe(
      "subject:commerce|subject:commerce",
    );
  });

  it("resolves the spec from the live selection", async () => {
    draw();
    click("#commerce");
    click("#accounting");
    await waitDebounce();

    expect(container.querySelector('[data-testid="state"]')!.textContent).toBe(
      "subject:commerce|unit:accounting|subject:commerce|unit:accounting",
    );
  });

  it("drops a dependent URL param once its parent is cleared", async () => {
    window.history.replaceState({}, "", "/learn?subject=commerce&unit=accounting");
    draw({ subject: ["commerce"], unit: ["accounting"] });
    click("#general");
    await waitDebounce();

    expect(window.location.search).toBe("?subject=general");
  });
});
