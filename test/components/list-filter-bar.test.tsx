/**
 * @vitest-environment jsdom
 *
 * The filter bar is the shared UI every list module reuses: one chip per
 * declared filter, a count on the chip, a multi-select panel, and a clear-all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import type { FilterValues } from "@/lib/list-filters/types";

describe("ListFilterBar", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const draw = (
    values: FilterValues,
    handlers: {
      onToggle?: (key: string, value: string) => void;
      onClearAll?: () => void;
    } = {},
  ) =>
    act(() => {
      root.render(
        <ListFilterBar
          spec={JOURNAL_FILTER_SPEC}
          values={values}
          onToggle={handlers.onToggle ?? (() => {})}
          onClearAll={handlers.onClearAll ?? (() => {})}
        />,
      );
    });

  const chip = (label: string) =>
    Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.startsWith(label),
    )!;

  const trigger = () => chip("Web of Science");

  it("renders one chip per declared filter", () => {
    draw({});

    expect(container.textContent).toContain("Scopus");
    expect(container.textContent).toContain("Web of Science");
    expect(container.textContent).toContain("ABDC");
  });

  it("opens a multi-select panel and reports toggles", () => {
    const onToggle = vi.fn();
    draw({}, { onToggle });

    act(() => trigger().click());
    const checkboxes =
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(1);

    act(() => checkboxes[0].click());
    expect(onToggle).toHaveBeenCalledWith("wos", "INDEXED");
  });

  it("shows the selected count and clears everything", () => {
    const onClearAll = vi.fn();
    draw({ wos: ["INDEXED"], abdc: ["A"] }, { onClearAll });

    expect(container.textContent).toContain("Web of Science1");
    expect(container.textContent).toContain("ABDC1");
    const clear = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Clear all",
    )!;
    act(() => clear.click());
    expect(onClearAll).toHaveBeenCalled();
  });

  it("closes the panel on Escape and returns focus to the chip", () => {
    draw({});
    act(() => trigger().click());
    expect(container.querySelector('input[type="checkbox"]')).not.toBeNull();

    act(() => {
      trigger().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("closes the panel from an outside click and the Done button", () => {
    draw({});
    act(() => trigger().click());

    act(() => {
      document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();

    act(() => trigger().click());
    const done = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Done",
    )!;
    act(() => done.click());
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("locks page scroll while the sheet is open on a phone", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    try {
      draw({});
      act(() => trigger().click());
      expect(document.body.style.overflow).toBe("hidden");

      act(() => trigger().click());
      expect(document.body.style.overflow).toBe("");
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("renders the sort control and reports changes", () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <ListFilterBar
          spec={[]}
          values={{}}
          onToggle={() => {}}
          onClearAll={() => {}}
          sort={{
            options: [
              { value: "newest", label: "Newest" },
              { value: "deadline", label: "Deadline" },
            ],
            value: "newest",
            onChange,
          }}
        />,
      );
    });

    expect(container.textContent).toContain("Sort");
    const select = container.querySelector("select")!;
    act(() => {
      select.value = "deadline";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("deadline");
  });

  it("hides a dependent field that has no options yet", () => {
    act(() => {
      root.render(
        <ListFilterBar
          spec={[
            {
              key: "subject",
              label: "Subject",
              column: "subjectId",
              options: [{ value: "general", label: "General" }],
            },
            { key: "unit", label: "Unit", column: "unitId", options: [] },
          ]}
          values={{}}
          onToggle={() => {}}
          onClearAll={() => {}}
        />,
      );
    });

    expect(container.textContent).toContain("Subject");
    expect(container.textContent).not.toContain("Unit");
  });

  it("renders trailing content at the end of the row", () => {
    act(() => {
      root.render(
        <ListFilterBar
          spec={[]}
          values={{}}
          onToggle={() => {}}
          onClearAll={() => {}}
          trailing={<span>Syllabus Hub →</span>}
        />,
      );
    });

    expect(container.textContent).toContain("Syllabus Hub →");
  });
});
