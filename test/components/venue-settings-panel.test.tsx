/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/publishing", () => ({
  updateVenueSettingsAction: vi.fn(async () => ({ success: true, message: "Saved." })),
  createJournalIssueAction: vi.fn(async () => ({ success: true, message: "Created." })),
  updateJournalIssueAction: vi.fn(async () => ({ success: true, message: "Updated." })),
  createConferenceEditionAction: vi.fn(async () => ({ success: true, message: "Created." })),
  updateConferenceEditionAction: vi.fn(async () => ({ success: true, message: "Updated." })),
  createConferenceProgramItemAction: vi.fn(async () => ({ success: true, message: "Created." })),
}));

vi.mock("@/components/ui/Editor", () => ({
  Editor: ({ value }: { value: string }) => <textarea readOnly value={value} />,
}));

vi.mock("@/components/upload/ContentImageUploadField", () => ({
  ContentImageUploadField: () => <div />,
}));

import { VenueSettingsPanel, type VenueSettingsValues } from "@/components/workspace/VenueSettingsForm";
import { ToastProvider } from "@/components/ui/Toast";

const VENUES: VenueSettingsValues[] = [
  {
    id: "v-1",
    name: "First Journal",
    type: "JOURNAL",
    coverImageUrl: null,
    editorName: "Editor One",
    editorAffiliation: "Uni A",
    frequency: "Quarterly",
    contactEmail: "e1@example.com",
    publisherLocation: "New Delhi, India",
    country: "India",
    language: "English",
    subjectArea: "Computer Science",
    medium: "Online",
    reviewModel: "DOUBLE_BLIND",
    aimsAndScope: "",
    authorGuidelines: "",
    peerReviewPolicy: "",
    ethicsPolicy: "",
    board: [{ name: "Board A", roleTitle: "Associate Editor", affiliation: "Uni A", country: "India", orcid: "" }],
    journalIssues: [],
  },
  {
    id: "v-2",
    name: "Second Conference",
    type: "CONFERENCE",
    coverImageUrl: null,
    editorName: "Chair Two",
    editorAffiliation: "Uni B",
    frequency: "Annual",
    contactEmail: "e2@example.com",
    publisherLocation: "New Delhi, India",
    country: "India",
    language: "English",
    subjectArea: "Computer Science",
    medium: "Online",
    reviewModel: "DOUBLE_BLIND",
    aimsAndScope: "",
    authorGuidelines: "",
    peerReviewPolicy: "",
    ethicsPolicy: "",
    board: [{ name: "Board B", roleTitle: "Track Chair", affiliation: "Uni B", country: "India", orcid: "" }],
    editions: [],
  },
];

describe("VenueSettingsPanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    window.history.replaceState(null, "", "/workspace/editorial/settings");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("syncs the selected venue to the URL query parameter so browser refresh preserves selection", async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <VenueSettingsPanel venues={VENUES} />
        </ToastProvider>,
      );
    });

    const select = container.querySelector<HTMLSelectElement>("#venue-settings-select")!;
    expect(select.value).toBe("v-1");

    await act(async () => {
      select.value = "v-2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(window.location.search).toContain("venue=v-2");
    expect(container.textContent).toContain("Second Conference");
  });

  it("preserves the selected settings section in the URL across a remount", async () => {
    await act(async () => {
      root.render(<ToastProvider><VenueSettingsPanel venues={VENUES} /></ToastProvider>);
    });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("nav[aria-label=\"Setup progress\"] button")).find((button) => button.textContent?.includes("Policies"))?.click();
    });
    expect(window.location.search).toContain("section=");
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(<ToastProvider><VenueSettingsPanel venues={VENUES} /></ToastProvider>);
    });
    expect(window.location.search).toContain("section=");
  });

  it("offers save and save-and-continue actions and forwards emailSignature in policies", async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <VenueSettingsPanel venues={VENUES} />
        </ToastProvider>,
      );
    });

    const buttons = Array.from(container.querySelectorAll("form button")).map((b) =>
      b.textContent?.trim(),
    );
    const saveContinueIdx = buttons.indexOf("Save & continue");
    const saveIdx = buttons.indexOf("Save profile & board");
    expect(buttons).not.toContain("Skip to policies");
    expect(saveContinueIdx).toBeGreaterThan(-1);
    expect(saveIdx).toBeGreaterThan(saveContinueIdx);

    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("nav[aria-label=\"Setup progress\"] button"))
        .find((button) => button.textContent?.includes("Policies"))
        ?.click();
    });

    expect(
      container.querySelector<HTMLInputElement>('input[type="hidden"][name="emailSignature"]'),
    ).not.toBeNull();
  });
});
