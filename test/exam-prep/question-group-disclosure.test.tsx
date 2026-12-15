/**
 * @vitest-environment jsdom
 *
 * Passage / DI questions must let the reader expand the stimulus on the list
 * card instead of navigating to the detail page. Native `<details>` keeps it
 * collapsed until asked for.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { QuestionGroupDisclosure } from "@/components/exam-prep/QuestionGroupDisclosure";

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

const draw = (props: Parameters<typeof QuestionGroupDisclosure>[0]) =>
  act(() => {
    root.render(<QuestionGroupDisclosure {...props} />);
  });

it("renders a collapsed native disclosure with the stimulus", () => {
  draw({ title: "Passage", stimulusText: "Read this carefully." });

  const details = container.querySelector("details");
  expect(details).not.toBeNull();
  expect(details!.open).toBe(false);
  expect(container.querySelector("summary")!.textContent).toContain("Passage");
  // Book icon + the explicit expand chevron.
  expect(container.querySelectorAll("summary svg")).toHaveLength(2);
  expect(container.textContent).toContain("Read this carefully.");
});

it("renders nothing when the group has no stimulus or image", () => {
  draw({ title: "Empty group" });

  expect(container.querySelector("details")).toBeNull();
});
