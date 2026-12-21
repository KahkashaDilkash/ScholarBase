/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/publishing", () => ({
  createVenueAction: vi.fn(),
  deleteVenueAction: vi.fn(),
  grantEditorialRoleAction: vi.fn(),
  revokeEditorialRoleAction: vi.fn(),
  setVenuePublishedAction: vi.fn(),
}));

vi.mock("@/components/upload/ContentImageUploadField", () => ({
  ContentImageUploadField: () => null,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { VenueAdminPanel, type VenueAdminRow } from "@/components/workspace/VenueAdminPanel";
import { ToastProvider } from "@/components/ui/Toast";

function setValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
  element.dispatchEvent(
    new Event(element instanceof HTMLSelectElement ? "change" : "input", {
      bubbles: true,
    }),
  );
}

const SAMPLE_VENUES: VenueAdminRow[] = [
  {
    id: "v-1",
    slug: "optics-journal",
    name: "Indian Journal of Optics",
    type: "JOURNAL",
    createdAt: new Date("2026-11-01T00:00:00Z"),
    isPublished: true,
    isDemo: false,
    issn: "1234-5678",
    eissn: null,
    editorName: "Dr Asha Rao",
    coverImageUrl: null,
    boardCount: 2,
    manuscriptCount: 3,
    missingForPublish: [],
    roles: [
      {
        id: "r-1",
        roleTitle: "EDITOR_IN_CHIEF",
        userName: "Dr Asha Rao",
        userHandle: "asharao",
        userEmail: "asha@uni.edu",
      },
    ],
  },
  {
    id: "v-2",
    slug: "icai-conf",
    name: "Applied AI Conference",
    type: "CONFERENCE",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    isPublished: false,
    isDemo: false,
    issn: null,
    eissn: null,
    editorName: "Prof Vikram",
    coverImageUrl: null,
    boardCount: 1,
    manuscriptCount: 0,
    missingForPublish: ["aims & scope"],
    roles: [],
  },
];

describe("VenueAdminPanel search and filters", () => {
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

  it("filters venues by search query, type, and publish status", async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <VenueAdminPanel venues={SAMPLE_VENUES} />
        </ToastProvider>,
      );
    });

    expect(container.textContent).toContain("Indian Journal of Optics");
    expect(container.textContent).toContain("Applied AI Conference");

    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search venues"]')!;
    await act(async () => {
      setValue(search, "@asharao".replace("@", ""));
    });
    expect(container.textContent).toContain("Indian Journal of Optics");
    expect(container.textContent).not.toContain("Applied AI Conference");

    await act(async () => {
      setValue(search, "");
    });

    const typeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Filter by venue type"]',
    )!;
    await act(async () => {
      typeTrigger.click();
    });
    const conferenceOption = [...container.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (opt) => opt.textContent?.trim() === "Conferences",
    )!;
    await act(async () => {
      conferenceOption.click();
    });
    expect(container.textContent).not.toContain("Indian Journal of Optics");
    expect(container.textContent).toContain("Applied AI Conference");

    const statusTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Filter by publish status"]',
    )!;
    await act(async () => {
      statusTrigger.click();
    });
    const publishedOption = [...container.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (opt) => opt.textContent?.trim() === "Published",
    )!;
    await act(async () => {
      publishedOption.click();
    });
    expect(container.textContent).toContain("No venues match your search or filters.");
  });

  it("asks for confirmation before publishing a venue", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => {
      root.render(
        <ToastProvider>
          <VenueAdminPanel venues={SAMPLE_VENUES} />
        </ToastProvider>,
      );
    });

    const form = [...container.querySelectorAll<HTMLFormElement>("article form")].find((item) =>
      item.querySelector<HTMLInputElement>('input[name="published"]')?.value === "true",
    )!;
    const submit = new Event("submit", { bubbles: true, cancelable: true });
    await act(async () => form.dispatchEvent(submit));

    expect(confirm).toHaveBeenCalledWith(
      "Publish Applied AI Conference? It will become visible to authors and search.",
    );
    expect(submit.defaultPrevented).toBe(true);
    confirm.mockRestore();
  });
});
