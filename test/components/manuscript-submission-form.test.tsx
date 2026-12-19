/** @vitest-environment jsdom */
import { webcrypto } from "node:crypto";

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const uploadTicket = vi.hoisted(() => vi.fn());
const submitDirect = vi.hoisted(() => vi.fn());
const submitInvitation = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock("@/app/actions/manuscripts", () => ({
  createManuscriptUploadUrlAction: uploadTicket,
  createDirectSubmissionAction: submitDirect,
  createManuscriptSubmissionAction: submitInvitation,
}));

vi.mock("@/utils/supabase/client", () => ({
  createClient: () => ({
    storage: {
      from: () => ({
        uploadToSignedUrl: async () => ({ error: null }),
      }),
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/workspace/RorOrganizationPicker", () => ({
  RorOrganizationPicker: () => null,
}));

import { ManuscriptSubmissionForm } from "@/components/workspace/ManuscriptSubmissionForm";

function setValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

function button(container: HTMLElement, text: string) {
  return [...container.querySelectorAll("button")].find((element) =>
    element.textContent?.includes(text),
  );
}

describe("ManuscriptSubmissionForm direct submission", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("crypto", webcrypto);
    localStorage.clear();
    uploadTicket.mockReset();
    submitDirect.mockReset();
    submitInvitation.mockReset();
    push.mockReset();
    uploadTicket.mockResolvedValue({
      success: true,
      message: "Upload ready.",
      data: { path: "users/user-1/manuscripts/abc.pdf", token: "token" },
    });
    submitDirect.mockResolvedValue({
      success: true,
      message: "Submitted.",
      data: { id: "manuscript-1" },
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("submits the edition chosen on step 1 from the review step", async () => {
    await act(async () => {
      root.render(
        <ManuscriptSubmissionForm
          kind="direct"
          venueSlug="second26"
          venueName="second26"
          venueType="CONFERENCE"
          editions={[{ id: "edition-1", label: "2026", slug: "2026", volume: null }]}
          defaultAuthor={{ name: "Ada Author", email: "ada@example.com", orcid: null }}
          initialCorrespondingAuthor={null}
        />,
      );
    });

    await act(async () => {
      setValue(container.querySelector<HTMLSelectElement>("#submission-edition")!, "edition-1");
      setValue(container.querySelector<HTMLInputElement>("#manuscript-title")!, "A paper");
      setValue(container.querySelector<HTMLTextAreaElement>("#manuscript-abstract")!, "An abstract");
    });

    for (let step = 1; step <= 4; step += 1) {
      await act(async () => {
        if (step === 4) {
          const file = {
            name: "paper.pdf",
            type: "application/pdf",
            size: 3,
            arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
          } as unknown as File;
          const input = container.querySelector<HTMLInputElement>("#manuscript-file")!;
          Object.defineProperty(input, "files", {
            value: { 0: file, length: 1, item: () => file },
            configurable: true,
          });
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        button(container, "Continue")!.click();
      });
    }

    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => {
      expect(submitDirect).toHaveBeenCalledTimes(1);
    });
    const formData = submitDirect.mock.calls[0][1] as FormData;
    expect(formData.get("venueSlug")).toBe("second26");
    expect(formData.get("editionId")).toBe("edition-1");
  });

  it("shows the PDF as chosen instead of an empty drop target", async () => {
    await act(async () => {
      root.render(
        <ManuscriptSubmissionForm
          kind="direct"
          venueSlug="second26"
          venueName="second26"
          venueType="CONFERENCE"
          editions={[{ id: "edition-1", label: "2026", slug: "2026", volume: null }]}
          defaultAuthor={{ name: "Ada Author", email: "ada@example.com", orcid: null }}
          initialCorrespondingAuthor={null}
        />,
      );
    });

    await act(async () => {
      setValue(container.querySelector<HTMLSelectElement>("#submission-edition")!, "edition-1");
      setValue(container.querySelector<HTMLInputElement>("#manuscript-title")!, "A paper");
      setValue(container.querySelector<HTMLTextAreaElement>("#manuscript-abstract")!, "An abstract");
    });

    // Advance to the upload step without choosing a file.
    for (let step = 1; step <= 3; step += 1) {
      await act(async () => {
        button(container, "Continue")!.click();
      });
    }

    const dropzone = () =>
      container.querySelector<HTMLLabelElement>('label[for="manuscript-file"]')!;
    expect(dropzone().textContent).toContain("Drop your PDF here, or browse");
    expect(dropzone().className).toContain("border-dashed");
    expect(dropzone().className).toContain("relative");

    await act(async () => {
      const file = {
        name: "paper.pdf",
        type: "application/pdf",
        size: 3,
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      } as unknown as File;
      const input = container.querySelector<HTMLInputElement>("#manuscript-file")!;
      Object.defineProperty(input, "files", {
        value: { 0: file, length: 1, item: () => file },
        configurable: true,
      });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(dropzone().textContent).toContain("paper.pdf");
    expect(dropzone().textContent).toContain("PDF selected");
    expect(dropzone().textContent).toContain("Choose a different PDF");
    expect(dropzone().textContent).not.toContain("Drop your PDF here");
    expect(dropzone().className).toContain("border-solid");
  });

  it("places Back between Cancel and Continue and blocks Enter from auto-submitting early", async () => {
    await act(async () => {
      root.render(
        <ManuscriptSubmissionForm
          kind="direct"
          venueSlug="second26"
          venueName="second26"
          venueType="CONFERENCE"
          editions={[{ id: "edition-1", label: "2026", slug: "2026", volume: null }]}
          defaultAuthor={{ name: "Ada Author", email: "ada@example.com", orcid: null }}
          initialCorrespondingAuthor={null}
        />,
      );
    });

    await act(async () => {
      setValue(container.querySelector<HTMLSelectElement>("#submission-edition")!, "edition-1");
      const titleInput = container.querySelector<HTMLInputElement>("#manuscript-title")!;
      setValue(titleInput, "A paper");
      setValue(container.querySelector<HTMLTextAreaElement>("#manuscript-abstract")!, "An abstract");
      titleInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(submitDirect).not.toHaveBeenCalled();

    await act(async () => {
      button(container, "Continue")!.click();
    });

    const footerButtons = [...container.querySelectorAll("form > div:last-child a, form > div:last-child button")].map(
      (element) => element.textContent?.trim(),
    );
    expect(footerButtons).toEqual(["Cancel", "Back", "Continue"]);
  });

  it("validates individual keyword length on step 1 before advancing to later steps", async () => {
    await act(async () => {
      root.render(
        <ManuscriptSubmissionForm
          kind="direct"
          venueSlug="journal-optics"
          venueName="Journal of Optics"
          venueType="JOURNAL"
          defaultAuthor={{ name: "Ada Author", email: "ada@example.com", orcid: null }}
          initialCorrespondingAuthor={null}
        />,
      );
    });

    await act(async () => {
      setValue(container.querySelector<HTMLInputElement>("#manuscript-title")!, "A valid title");
      setValue(container.querySelector<HTMLTextAreaElement>("#manuscript-abstract")!, "A valid abstract.");
      setValue(
        container.querySelector<HTMLInputElement>("#manuscript-keywords")!,
        "longitudinal study on automated reasoning, optics",
      );
    });

    expect(container.textContent).toContain("Each keyword must be 24 characters or fewer.");

    await act(async () => {
      button(container, "Continue")!.click();
    });

    // Must remain on step 1 rather than allowing the user to reach step 5 before failing.
    expect(container.querySelector("#manuscript-keywords")).not.toBeNull();
  });
});
