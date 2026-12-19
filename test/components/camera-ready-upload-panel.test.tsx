/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
const submitCameraReady = vi.hoisted(() => vi.fn());
const approveProof = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/app/actions/manuscripts", () => ({
  createManuscriptUploadUrlAction: vi.fn(),
  submitCameraReadyAction: submitCameraReady,
  approveProofAction: approveProof,
}));

vi.mock("@/lib/publishing/client-upload", () => ({
  uploadSignedManuscriptFile: vi.fn(),
}));

import { CameraReadyUploadPanel } from "@/components/workspace/CameraReadyUploadPanel";

function selectFile(input: HTMLInputElement, file: Partial<File>) {
  Object.defineProperty(input, "files", {
    value: { 0: file, length: 1, item: () => file },
    configurable: true,
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("CameraReadyUploadPanel", () => {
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

  it("renders relative dashed dropzones and distinguishes wrong MIME type from 25 MB size error", async () => {
    await act(async () => {
      root.render(<CameraReadyUploadPanel manuscriptId="ms-1" />);
    });

    const pdfLabel = container.querySelector<HTMLLabelElement>('label.relative[for="camera-ready-pdf-ms-1"]');
    const docxLabel = container.querySelector<HTMLLabelElement>('label.relative[for="camera-ready-docx-ms-1"]');
    expect(pdfLabel).not.toBeNull();
    expect(docxLabel).not.toBeNull();

    const pdfInput = container.querySelector<HTMLInputElement>("#camera-ready-pdf-ms-1")!;
    const docxInput = container.querySelector<HTMLInputElement>("#camera-ready-docx-ms-1")!;

    // Wrong file type selected for PDF -> MIME message, NOT "smaller than 25 MB".
    await act(async () => {
      selectFile(pdfInput, { name: "image.png", type: "image/png", size: 1024 });
    });
    expect(container.textContent).toContain("The final file must be a PDF.");
    expect(container.textContent).not.toContain("smaller than 25 MB");

    // Oversized PDF -> explicit size message.
    await act(async () => {
      selectFile(pdfInput, {
        name: "huge.pdf",
        type: "application/pdf",
        size: 30 * 1024 * 1024,
      });
    });
    expect(container.textContent).toContain("The final PDF must be smaller than 25 MB.");

    // Wrong file type selected for DOCX source -> explicit DOCX type message.
    await act(async () => {
      selectFile(docxInput, { name: "notes.pdf", type: "application/pdf", size: 1024 });
    });
    expect(container.textContent).toContain("The production source must be a .docx Word document.");
  });
});
