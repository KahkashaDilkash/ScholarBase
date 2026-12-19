/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BackLink } from "@/components/ui/BackLink";
import {
  practiceStorageKey,
  readPracticeStatus,
  writePracticeStatus,
} from "@/lib/exam-prep/local-progress";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

describe("Learning Zone QA primitives (BackLink & local-progress)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders the canonical BackLink with href and label", () => {
    act(() => {
      root.render(
        <BackLink href="/learn?tab=questions" label="Back to Question Bank" />,
      );
    });
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/learn?tab=questions");
    expect(container.textContent).toContain("Back to Question Bank");
  });

  it("reads, writes, and clears browser-local practice status per user and question", () => {
    const key = practiceStorageKey("user-42");
    expect(readPracticeStatus(key, "q-1")).toBeNull();

    writePracticeStatus(key, "q-1", "attempted");
    expect(readPracticeStatus(key, "q-1")).toBe("attempted");

    writePracticeStatus(key, "q-1", "solved");
    expect(readPracticeStatus(key, "q-1")).toBe("solved");

    writePracticeStatus(key, "q-1", null);
    expect(readPracticeStatus(key, "q-1")).toBeNull();
  });
});

