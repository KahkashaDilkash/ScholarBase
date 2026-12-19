"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Upload } from "lucide-react";

import { submitRevisionAction } from "@/app/actions/manuscripts";
import { CharacterCounter } from "@/components/ui/CharacterCounter";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { useFormDraft } from "@/hooks/useFormDraft";
import { uploadSignedManuscriptFile } from "@/lib/publishing/client-upload";
import {
  isPdfUpload,
  MAX_DECISION_NOTE,
  MAX_MANUSCRIPT_BYTES,
  MAX_MANUSCRIPT_SIZE_LABEL,
} from "@/lib/publishing/constants";
import { formatFileSize } from "@/lib/format";

/**
 * Author revision resubmission panel shown when an editor requests changes.
 *
 * Uploads the revised PDF directly to private storage via a signed ticket,
 * records a concise response to reviewers, and returns the manuscript to review.
 */
export function RevisionUploadPanel({
  manuscriptId,
  round,
}: {
  manuscriptId: string;
  round: number;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [draft, updateDraftField, resetDraft] = useFormDraft<{ responseNote: string }>(
    `draft_revision_note_${manuscriptId}_${round}`,
    { responseNote: "" },
  );
  const { responseNote } = draft;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  function handleFileChange(selected: File | null) {
    setError("");
    setSuccessMessage("");
    if (!selected) {
      setFile(null);
      return;
    }
    if (!isPdfUpload(selected)) {
      setError("The revised manuscript must be a PDF.");
      setFile(null);
      return;
    }
    if (selected.size <= 0 || selected.size > MAX_MANUSCRIPT_BYTES) {
      setError(`The PDF must be smaller than ${MAX_MANUSCRIPT_SIZE_LABEL}.`);
      setFile(null);
      return;
    }
    setFile(selected);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccessMessage("");

    if (!file) {
      setError("Choose the revised manuscript PDF first.");
      return;
    }
    if (responseNote.trim().length > MAX_DECISION_NOTE) {
      setError(`Keep the summary of changes under ${MAX_DECISION_NOTE} characters.`);
      return;
    }

    setBusy(true);
    try {
      const uploaded = await uploadSignedManuscriptFile(file, "PDF");
      if (!uploaded.ok) {
        setError(uploaded.message);
        return;
      }

      const formData = new FormData();
      formData.set("manuscriptId", manuscriptId);
      formData.set("filePath", uploaded.path);
      formData.set("fileName", file.name);
      formData.set("fileSize", String(file.size));
      formData.set("sha256", uploaded.sha256);
      formData.set("responseNote", responseNote.trim());

      const result = await submitRevisionAction(
        { success: false, message: "" },
        formData,
      );
      if (!result.success) {
        setError(result.message);
        return;
      }

      setFile(null);
      resetDraft();
      setSuccessMessage(result.message);
      router.refresh();
    } catch {
      setError("The revision upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="revision-upload-heading" className="sb-card">
      <h2
        id="revision-upload-heading"
        className="text-base font-semibold text-slate-950 dark:text-slate-50"
      >
        Submit revision (round {round + 1})
      </h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Upload the revised manuscript PDF and summarize how you addressed the
        editorial comments. Submitting moves the manuscript back into review.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <FieldLabel
            htmlFor="revision-pdf-file"
            tip="PDF only, up to 25 MB. Previous versions remain preserved in your submission record."
          >
            Revised manuscript PDF
          </FieldLabel>
          <label
            htmlFor="revision-pdf-file"
            className={`relative mt-1.5 flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-sm transition ${
              file
                ? "border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-950/20"
                : "border-dashed border-(--card-border) hover:border-slate-400 dark:hover:border-slate-500"
            } ${busy ? "pointer-events-none opacity-60" : ""}`}
          >
            <input
              id="revision-pdf-file"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => handleFileChange(event.target.files?.[0] ?? null)}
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
                  Choose revised PDF (up to {MAX_MANUSCRIPT_SIZE_LABEL})
                </span>
              </>
            )}
          </label>
        </div>

        <div>
          <FieldLabel
            htmlFor="revision-response-note"
            optional
            tip="Summarize the changes made in this revision or respond to the editor's points. Visible to the editorial team."
          >
            Summary of changes / response
          </FieldLabel>
          <textarea
            id="revision-response-note"
            value={responseNote}
            onChange={(event) => updateDraftField("responseNote", event.target.value)}
            maxLength={MAX_DECISION_NOTE}
            rows={4}
            disabled={busy}
            placeholder="Briefly summarize the edits made in response to the decision letter."
            className="sb-textarea mt-1"
          />
          <CharacterCounter value={responseNote.length} max={MAX_DECISION_NOTE} />
        </div>

        <button
          type="submit"
          disabled={busy || responseNote.length > MAX_DECISION_NOTE}
          className="sb-button-primary inline-flex items-center gap-2"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          {busy ? "Submitting revision…" : "Submit revision"}
        </button>

        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        {successMessage ? (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
            {successMessage}
          </p>
        ) : null}
      </form>
    </section>
  );
}
