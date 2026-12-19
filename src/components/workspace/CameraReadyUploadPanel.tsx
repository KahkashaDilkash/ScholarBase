"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileText, Loader2, Upload } from "lucide-react";

import {
  approveProofAction,
  submitCameraReadyAction,
  type ManuscriptActionResult,
} from "@/app/actions/manuscripts";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { LocalDate } from "@/components/ui/LocalDate";
import { SubmitBtn } from "@/components/ui/SubmitBtn";
import { ActionResultMessage } from "@/components/workspace/ActionResultMessage";
import { formatFileSize } from "@/lib/format";
import { uploadSignedManuscriptFile } from "@/lib/publishing/client-upload";
import {
  isPdfUpload,
  MANUSCRIPT_DOCX_MIME,
  MAX_MANUSCRIPT_BYTES,
  MAX_MANUSCRIPT_SIZE_LABEL,
  MAX_MANUSCRIPT_SOURCE_BYTES,
} from "@/lib/publishing/constants";

const EMPTY_PROOF: ManuscriptActionResult = { success: false, message: "" };

function validatePdfSelection(file: File | null): string | null {
  if (!file) return null;
  if (!isPdfUpload(file)) return "The final file must be a PDF.";
  if (file.size <= 0 || file.size > MAX_MANUSCRIPT_BYTES) {
    return `The final PDF must be smaller than ${MAX_MANUSCRIPT_SIZE_LABEL}.`;
  }
  return null;
}

function validateDocxSelection(file: File | null): string | null {
  if (!file) return null;
  const isDocx =
    file.name.toLowerCase().endsWith(".docx") &&
    (!file.type || file.type === MANUSCRIPT_DOCX_MIME);
  if (!isDocx) return "The production source must be a .docx Word document.";
  if (file.size <= 0 || file.size > MAX_MANUSCRIPT_SOURCE_BYTES) {
    return `The DOCX production source must be smaller than ${MAX_MANUSCRIPT_SIZE_LABEL}.`;
  }
  return null;
}

export function CameraReadyUploadPanel({
  manuscriptId,
  mode = "author",
  hasCameraReady = false,
  proofApprovedAt = null,
}: {
  manuscriptId: string;
  mode?: "author" | "editor";
  hasCameraReady?: boolean;
  proofApprovedAt?: Date | string | null;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [proofState, approveAction] = useActionState(approveProofAction, EMPTY_PROOF);

  function handlePdfChange(selected: File | null) {
    setIsError(false);
    setMessage("");
    const err = validatePdfSelection(selected);
    if (err) {
      setIsError(true);
      setMessage(err);
      setFile(null);
      return;
    }
    setFile(selected);
  }

  function handleDocxChange(selected: File | null) {
    setIsError(false);
    setMessage("");
    const err = validateDocxSelection(selected);
    if (err) {
      setIsError(true);
      setMessage(err);
      setSourceFile(null);
      return;
    }
    setSourceFile(selected);
  }

  async function submit() {
    if (!file || !sourceFile) {
      setIsError(true);
      return setMessage("Choose both the final PDF and the DOCX production source.");
    }
    const pdfErr = validatePdfSelection(file);
    if (pdfErr) {
      setIsError(true);
      return setMessage(pdfErr);
    }
    const docxErr = validateDocxSelection(sourceFile);
    if (docxErr) {
      setIsError(true);
      return setMessage(docxErr);
    }

    setBusy(true);
    setIsError(false);
    setMessage("");
    try {
      const [pdfUpload, docxUpload] = await Promise.all([
        uploadSignedManuscriptFile(file, "PDF"),
        uploadSignedManuscriptFile(sourceFile, "DOCX"),
      ]);
      if (!pdfUpload.ok) {
        setIsError(true);
        return setMessage(pdfUpload.message);
      }
      if (!docxUpload.ok) {
        setIsError(true);
        return setMessage(docxUpload.message);
      }
      const formData = new FormData();
      formData.set("manuscriptId", manuscriptId);
      formData.set("filePath", pdfUpload.path);
      formData.set("fileName", file.name);
      formData.set("fileSize", String(file.size));
      formData.set("sha256", pdfUpload.sha256);
      formData.set("sourceDocxPath", docxUpload.path);
      formData.set("sourceDocxName", sourceFile.name);
      formData.set("sourceDocxSize", String(sourceFile.size));
      formData.set("sourceDocxSha256", docxUpload.sha256);
      const result = await submitCameraReadyAction({ success: false, message: "" }, formData);
      setIsError(!result.success);
      setMessage(result.message);
      if (result.success) {
        setFile(null);
        setSourceFile(null);
        router.refresh();
      }
    } catch {
      setIsError(true);
      setMessage("The camera-ready upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sb-card space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
          {mode === "editor" ? "Production & galley package" : "Production package"}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {mode === "editor"
            ? "Upload or replace the formatted non-anonymous galley PDF and DOCX source. Uploading resets proof approval so the author can confirm the final typeset."
            : "Upload the final non-anonymous PDF and its DOCX source. The reviewed submission remains preserved."}
        </p>
      </div>

      {proofApprovedAt ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Final proof confirmed <LocalDate date={proofApprovedAt} />
          </span>
        </div>
      ) : hasCameraReady && mode === "author" ? (
        <form
          action={approveAction}
          className="rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-950/30"
        >
          <input type="hidden" name="manuscriptId" value={manuscriptId} />
          <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
            Review the latest uploaded final PDF under Files and confirm when it is ready to publish.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <SubmitBtn className="sb-button-primary text-xs" loadingText="Confirming…">
              Approve final proof
            </SubmitBtn>
            <ActionResultMessage state={proofState} />
          </div>
        </form>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel
            htmlFor={`camera-ready-pdf-${manuscriptId}`}
            tip={`Camera-ready non-anonymous PDF up to ${MAX_MANUSCRIPT_SIZE_LABEL}.`}
          >
            Final PDF
          </FieldLabel>
          <label
            htmlFor={`camera-ready-pdf-${manuscriptId}`}
            className={`relative mt-1.5 flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-sm transition ${
              file
                ? "border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-950/20"
                : "border-dashed border-(--card-border) hover:border-slate-400 dark:hover:border-slate-500"
            } ${busy ? "pointer-events-none opacity-60" : ""}`}
          >
            <input
              id={`camera-ready-pdf-${manuscriptId}`}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => handlePdfChange(event.target.files?.[0] ?? null)}
              disabled={busy}
              className="sr-only"
            />
            {file ? (
              <>
                <FileText className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-all font-medium text-slate-900 dark:text-slate-100">
                  {file.name}
                  {formatFileSize(file.size) ? ` · ${formatFileSize(file.size)}` : ""}
                </span>
                <span className="shrink-0 text-xs font-medium text-emerald-700 underline dark:text-emerald-300">
                  Change
                </span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="text-slate-600 dark:text-slate-300">
                  Choose final PDF (up to {MAX_MANUSCRIPT_SIZE_LABEL})
                </span>
              </>
            )}
          </label>
        </div>

        <div>
          <FieldLabel
            htmlFor={`camera-ready-docx-${manuscriptId}`}
            tip={`Editable .docx Word source for typesetting and XML indexing, up to ${MAX_MANUSCRIPT_SIZE_LABEL}.`}
          >
            DOCX source
          </FieldLabel>
          <label
            htmlFor={`camera-ready-docx-${manuscriptId}`}
            className={`relative mt-1.5 flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-sm transition ${
              sourceFile
                ? "border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-950/20"
                : "border-dashed border-(--card-border) hover:border-slate-400 dark:hover:border-slate-500"
            } ${busy ? "pointer-events-none opacity-60" : ""}`}
          >
            <input
              id={`camera-ready-docx-${manuscriptId}`}
              type="file"
              accept="application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx"
              onChange={(event) => handleDocxChange(event.target.files?.[0] ?? null)}
              disabled={busy}
              className="sr-only"
            />
            {sourceFile ? (
              <>
                <FileText className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-all font-medium text-slate-900 dark:text-slate-100">
                  {sourceFile.name}
                  {formatFileSize(sourceFile.size) ? ` · ${formatFileSize(sourceFile.size)}` : ""}
                </span>
                <span className="shrink-0 text-xs font-medium text-emerald-700 underline dark:text-emerald-300">
                  Change
                </span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="text-slate-600 dark:text-slate-300">
                  Choose DOCX source (up to {MAX_MANUSCRIPT_SIZE_LABEL})
                </span>
              </>
            )}
          </label>
        </div>
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={busy}
        className="sb-button-primary inline-flex items-center gap-2"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {busy ? "Uploading…" : mode === "editor" ? "Upload galley package" : "Upload production package"}
      </button>
      {message ? (
        <p
          role={isError ? "alert" : "status"}
          className={`text-sm ${
            isError
              ? "text-red-600 dark:text-red-400"
              : "text-emerald-700 dark:text-emerald-300"
          }`}
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
