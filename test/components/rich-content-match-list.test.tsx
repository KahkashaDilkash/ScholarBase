/**
 * @vitest-environment jsdom
 *
 * Flat match-list stems already in the database are rendered as a two-column
 * table when the exam surface opts into `normalizeExamContent`.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { RichContent } from "@/components/content/RichContent";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const FLAT_MATCH_LIST = [
  "Match List I with List II",
  "List I (File)",
  "List II (File Format)",
  "(A) Video",
  "(I) .xlsx",
  "(B) Podcast",
  "(II) .jpeg",
].join("\n");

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

it("renders a flat match list as a two-column table when enabled", () => {
  act(() => {
    root.render(
      <RichContent
        content={FLAT_MATCH_LIST}
        preserveLineBreaks
        normalizeExamContent
      />,
    );
  });

  const table = container.querySelector("table");
  expect(table).not.toBeNull();
  expect(table?.querySelectorAll("thead th")).toHaveLength(2);
  expect(container.textContent).toContain("List I (File)");
  expect(container.textContent).toContain("List II (File Format)");
});

it("leaves the same text as lines when the opt-in is absent", () => {
  act(() => {
    root.render(<RichContent content={FLAT_MATCH_LIST} preserveLineBreaks />);
  });

  expect(container.querySelector("table")).toBeNull();
  expect(container.textContent).toContain("List I (File)");
});
