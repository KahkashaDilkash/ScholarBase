/**
 * @vitest-environment jsdom
 *
 * Option labels come from the exam importer as plain text with `$...$` LaTeX.
 * `MathText` must typeset the math without eating ordinary dollar signs.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { MathText } from "@/components/content/MathText";

describe("MathText", () => {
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

  const draw = (text: string) =>
    act(() => {
      root.render(<MathText text={text} />);
    });

  it("typesets every inline expression and removes the delimiters", () => {
    draw("If $x^2 = 16$ then $x = 4$");

    expect(container.querySelectorAll(".katex")).toHaveLength(2);
    expect(container.textContent).not.toContain("$");
  });

  it("leaves plain text untouched", () => {
    draw("No math here, just 50% text");

    expect(container.querySelector(".katex")).toBeNull();
    expect(container.textContent).toBe("No math here, just 50% text");
  });

  it("keeps an unmatched dollar sign as text", () => {
    draw("Costs $100 total");

    expect(container.querySelector(".katex")).toBeNull();
    expect(container.textContent).toBe("Costs $100 total");
  });
});
