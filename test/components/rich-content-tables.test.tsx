/**
 * @vitest-environment jsdom
 *
 * Pipe tables are split out of the markdown before `ReactMarkdown` runs (the
 * pipeline has no GFM table plugin). Each cell must still get the inline
 * renderer, otherwise exam tables show literal `$111^6$` and `**LIST-I**`.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { RichContent } from "@/components/content/RichContent";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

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

it("renders inline markdown and math inside table cells", () => {
  const content = [
    "| **LIST-I** | LIST-II |",
    "| --- | --- |",
    "| A. Total population | $111^6$ |",
    "| B. After 2 years | $111^3 \\times 10$ |",
  ].join("\n");

  act(() => {
    root.render(<RichContent content={content} />);
  });

  expect(container.querySelector("th strong")?.textContent).toBe("LIST-I");
  expect(container.querySelectorAll("td .katex")).toHaveLength(2);
  expect(container.textContent).not.toContain("$111");
});
