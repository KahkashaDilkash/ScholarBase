/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/publishing", () => ({
  updateConferenceEditionAction: vi.fn(),
}));
vi.mock("@/components/upload/ContentImageUploadField", () => ({
  ContentImageUploadField: () => null,
}));

import { ConferenceEditionStatusForm } from "@/components/workspace/ConferenceEditionStatusForm";

describe("ConferenceEditionStatusForm", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("moves a draft edition to CFP open when making it public", async () => {
    await act(async () => {
      root.render(
        <ConferenceEditionStatusForm editionId="edition-1" status="DRAFT" isPublished={false} />,
      );
    });

    const status = container.querySelector<HTMLSelectElement>('select[name="status"]')!;
    const publicCheckbox = container.querySelector<HTMLInputElement>('input[name="isPublished"]')!;
    await act(async () => {
      publicCheckbox.click();
    });

    expect(publicCheckbox.checked).toBe(true);
    expect(status.value).toBe("CFP_OPEN");
  });
});
