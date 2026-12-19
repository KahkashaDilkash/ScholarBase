/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TimelineNote } from "@/components/workspace/TimelineNote";

describe("TimelineNote", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders short timeline notes directly without a disclosure toggle", async () => {
    await act(async () => {
      root.render(<TimelineNote note="Moved to peer review." />);
    });
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).toContain("Moved to peer review.");
  });

  it("collapses long notes behind a native details toggle with preview", async () => {
    const longNote = "A".repeat(450);
    await act(async () => {
      root.render(<TimelineNote note={longNote} />);
    });
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.textContent).toContain("Read full note (450 characters)");
    const preview = details?.querySelector("summary span.group-open\\:hidden");
    expect(preview).not.toBeNull();
    expect(preview?.textContent).toContain("Read full note (450 characters)");
  });
});
