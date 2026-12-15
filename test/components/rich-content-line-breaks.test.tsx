/**
 * @vitest-environment jsdom
 *
 * Imported exam stems keep "A. …\nB. …\nC. …" as single newlines. CommonMark
 * collapses those to spaces, so exam content opts into `preserveLineBreaks`.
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

const draw = (content: string, preserveLineBreaks: boolean) =>
  act(() => {
    root.render(
      <RichContent content={content} preserveLineBreaks={preserveLineBreaks} />,
    );
  });

it("keeps single newlines as line breaks when asked", () => {
  draw("A. First\nB. Second\nC. Third", true);

  expect(container.querySelectorAll("br")).toHaveLength(2);
});

it("collapses them to spaces by default", () => {
  draw("A. First\nB. Second\nC. Third", false);

  expect(container.querySelector("br")).toBeNull();
  expect(container.textContent).toContain("A. First\nB. Second\nC. Third");
});
