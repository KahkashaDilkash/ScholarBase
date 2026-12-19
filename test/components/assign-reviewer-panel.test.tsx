/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const assignReviewer = vi.hoisted(() => vi.fn());
const searchReviewers = vi.hoisted(() => vi.fn());

vi.mock("@/app/actions/reviews", () => ({
  assignReviewerAction: assignReviewer,
  searchReviewerCandidatesAction: searchReviewers,
}));

import { AssignReviewerPanel } from "@/components/workspace/AssignReviewerPanel";
import { ToastProvider } from "@/components/ui/Toast";

function setValue(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
    element,
    value,
  );
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("AssignReviewerPanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    assignReviewer.mockReset();
    searchReviewers.mockReset();
    searchReviewers.mockResolvedValue([]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("clears the reviewer email field after a successful assignment", async () => {
    assignReviewer.mockResolvedValue({
      success: true,
      message: "Assigned Rakib to review this manuscript.",
    });

    await act(async () => {
      root.render(
        <ToastProvider>
          <AssignReviewerPanel manuscriptId="ms-1" />
        </ToastProvider>,
      );
    });

    const input = container.querySelector<HTMLInputElement>("#assign-reviewer-email")!;
    await act(async () => {
      setValue(input, "rakib@example.edu");
    });
    expect(input.value).toBe("rakib@example.edu");

    await act(async () => {
      const form = container.querySelector("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(assignReviewer).toHaveBeenCalledTimes(1);
    expect(input.value).toBe("");
  });

  it("keeps the typed email when assignment fails", async () => {
    assignReviewer.mockResolvedValue({
      success: false,
      message: "No ScholarBase account uses that email.",
    });

    await act(async () => {
      root.render(
        <ToastProvider>
          <AssignReviewerPanel manuscriptId="ms-1" />
        </ToastProvider>,
      );
    });

    const input = container.querySelector<HTMLInputElement>("#assign-reviewer-email")!;
    await act(async () => {
      setValue(input, "missing@example.edu");
    });

    await act(async () => {
      const form = container.querySelector("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(input.value).toBe("missing@example.edu");
  });

  it("autocompletes registered scholars by prefix and does not re-query after selection", async () => {
    searchReviewers.mockResolvedValue([
      {
        id: "rev-2",
        name: "Dr. Euphoria",
        handle: "euphoria",
        email: "euphoria@example.edu",
      },
    ]);

    await act(async () => {
      root.render(
        <ToastProvider>
          <AssignReviewerPanel manuscriptId="ms-1" />
        </ToastProvider>,
      );
    });

    const input = container.querySelector<HTMLInputElement>("#assign-reviewer-email")!;
    await act(async () => {
      setValue(input, "eupho");
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    expect(searchReviewers).toHaveBeenCalledTimes(1);
    expect(searchReviewers).toHaveBeenCalledWith("eupho", "ms-1");
    const selectBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Dr. Euphoria"),
    );
    expect(selectBtn).toBeDefined();

    await act(async () => {
      selectBtn?.click();
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    expect(input.value).toBe("euphoria@example.edu");
    expect(searchReviewers).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  it("shows declined same-round scholars with a clear status label and no Select button", async () => {
    searchReviewers.mockResolvedValue([
      {
        id: "rev-declined",
        name: "Harshit Reviewer",
        handle: "harshit",
        email: "harshit@example.edu",
        unavailableReason: "declined-this-round",
      },
    ]);

    await act(async () => {
      root.render(
        <ToastProvider>
          <AssignReviewerPanel manuscriptId="ms-1" />
        </ToastProvider>,
      );
    });

    const input = container.querySelector<HTMLInputElement>("#assign-reviewer-email")!;
    await act(async () => {
      setValue(input, "harshit");
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    expect(container.textContent).toContain("Harshit Reviewer");
    expect(container.textContent).toContain("Declined this round");
    const selectBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Harshit Reviewer"),
    );
    expect(selectBtn).toBeUndefined();
  });

  it("labels prior-round quick invite cleanly for the active revision round", async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <AssignReviewerPanel
            manuscriptId="ms-1"
            currentRound={1}
            priorRoundReviewers={[
              {
                id: "rev-prev",
                name: "Prior Reviewer",
                handle: "prior",
                email: "prior@example.edu",
                lastRound: 0,
              },
            ]}
          />
        </ToastProvider>,
      );
    });

    const pickBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Select for round 1"),
    );
    expect(pickBtn).toBeDefined();

    await act(async () => {
      pickBtn?.click();
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    const input = container.querySelector<HTMLInputElement>("#assign-reviewer-email")!;
    expect(input.value).toBe("prior@example.edu");
    expect(searchReviewers).not.toHaveBeenCalled();
  });
});
