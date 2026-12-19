"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  addExtractionColumnAction,
  deleteExtractionColumnAction,
  updateExtractionCellManualAction,
  updatePaperQualityAction,
} from "@/app/actions/synth";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { TextField } from "@/components/ui/TextField";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { parseDocumentClientSide } from "@/lib/shield/document-parser";
import { readByokKey } from "@/lib/synth/byok";
import {
  MAX_SYNTH_COLUMN_LABEL,
  MAX_SYNTH_COLUMN_PROMPT,
  MAX_SYNTH_PAPER_TEXT,
} from "@/lib/synth/constants";
import { chunkAcademicSections } from "@/lib/synth/sections";
import type { SynthesisReport } from "@/lib/synth/types";
import { ByokKeyDialog } from "./ByokKeyDialog";
import { JournalTierBadges } from "./JournalTierBadges";
import type {
  WorkspaceCellDTO,
  WorkspacePaperDTO,
  WorkspaceProjectDTO,
} from "./workspaceTypes";

export function ExtractionMatrixTab({
  project,
  isOwner,
  onUpdated,
}: {
  project: WorkspaceProjectDTO;
  isOwner: boolean;
  onUpdated: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [byokKey, setByokKey] = useState("");
  const [showByok, setShowByok] = useState(false);

  const [showAddCol, setShowAddCol] = useState(false);
  const [colLabel, setColLabel] = useState("");
  const [colPrompt, setColPrompt] = useState("");
  const [addingCol, setAddingCol] = useState(false);

  const [extracting, setExtracting] = useState<{
    studyId: string;
    mode: "oa_pdf" | "local_pdf" | "abstract";
  } | null>(null);
  const [blockedOaIds, setBlockedOaIds] = useState<Set<string>>(() => new Set());
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const cancelBatchRef = useRef(false);
  const localPdfInputRef = useRef<HTMLInputElement | null>(null);
  const pendingPdfPaperRef = useRef<WorkspacePaperDTO | null>(null);
  const [inspectCell, setInspectCell] = useState<{
    paperId: string;
    paperTitle: string;
    colLabel: string;
    columnId: string;
    cell: WorkspaceCellDTO | null;
  } | null>(null);
  const [editValue, setEditValue] = useState("");
  // Optimistic quality scores so a slow/failed refresh cannot visually revert a click.
  const [qualityOverrides, setQualityOverrides] = useState<Record<string, number | null>>({});
  const [qualityPendingId, setQualityPendingId] = useState<string | null>(null);

  // Contradiction & Gap Synthesis
  const [selectedForSynth, setSelectedForSynth] = useState<Set<string>>(new Set());
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthesisReport, setSynthesisReport] = useState<SynthesisReport | null>(
    null,
  );

  useEffect(() => {
    setByokKey(readByokKey());
  }, []);

  const includedPapers = useMemo(
    () =>
      project.papers.filter(
        (p) =>
          (p.stage === "INCLUDED" && p.finalStatus === "INCLUDED") ||
          p.cells.length > 0,
      ),
    [project.papers],
  );

  const runExtraction = async (
    paper: WorkspacePaperDTO,
    sourceText: string,
    sourceBasis: "OA_URL" | "LOCAL_BROWSER_PDF" | "ABSTRACT_ONLY",
    mode: "oa_pdf" | "local_pdf" | "abstract",
  ) => {
    setExtracting({ studyId: paper.id, mode });
    try {
      const res = await fetch("/api/synth/extract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          reviewPaperId: paper.id,
          sourceText,
          sourceBasis,
          ...(byokKey.trim() ? { byokKey: byokKey.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        cells?: Array<{ value?: string }>;
      };
      if (!res.ok) {
        toast(
          data.error ||
            (res.status >= 500
              ? "The extraction service is temporarily unavailable. Please retry in a moment."
              : "Extraction failed."),
          "error",
        );
        return;
      }
      if (!Array.isArray(data.cells) || data.cells.length === 0) {
        toast(
          "The AI returned no matrix cells. Try another source or add an extraction column.",
          "error",
        );
        return;
      }
      const foundSomething = data.cells.some(
        (cell) =>
          typeof cell.value === "string" &&
          cell.value.trim() &&
          cell.value !== "Not reported in provided text",
      );
      if (!foundSomething) {
        toast(
          sourceBasis === "ABSTRACT_ONLY"
            ? "Extraction ran but found nothing in this abstract. Try Parse OA PDF or drop your Local PDF for full-text details."
            : "Extraction found no matching details for your columns in this PDF (it may be scanned or not cover those columns). Check your column prompts or PDF text.",
          "error",
        );
        await onUpdated();
        return;
      }
      toast("Grounded matrix cells extracted & quote-verified.", "success");
      await onUpdated();
    } catch {
      toast("Extraction request failed. Check your connection and try again.", "error");
    } finally {
      setExtracting(null);
    }
  };

  const handleOaPdfExtract = async (paper: WorkspacePaperDTO) => {
    if (!paper.work.oaPdfUrl) {
      toast("No Open Access PDF link is available for this study.", "error");
      return;
    }
    setExtracting({ studyId: paper.id, mode: "oa_pdf" });
    try {
      const res = await fetch("/api/synth/oa-text", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: paper.work.oaPdfUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        cleanedText?: string;
        error?: string;
      };
      if (!res.ok || !data.cleanedText) {
        setBlockedOaIds((prev) => new Set(prev).add(paper.id));
        toast(
          `${data.error || "OA PDF could not be fetched."} Open the OA link on this row in your browser, save the PDF, and upload via Local PDF.`,
          "error",
        );
        return;
      }
      setBlockedOaIds((prev) => {
        if (!prev.has(paper.id)) return prev;
        const next = new Set(prev);
        next.delete(paper.id);
        return next;
      });
      await runExtraction(paper, data.cleanedText, "OA_URL", "oa_pdf");
    } catch {
      toast("Failed to extract Open Access PDF.", "error");
    } finally {
      setExtracting(null);
    }
  };

  const handleLocalPdfUpload = async (
    paper: WorkspacePaperDTO,
    file: File | undefined,
  ) => {
    if (!file) return;
    setExtracting({ studyId: paper.id, mode: "local_pdf" });
    try {
      // 100% browser-side PDF parsing via existing ScholarBase `unpdf` engine
      const parsed = await parseDocumentClientSide(file);
      if (!parsed.text.trim()) {
        toast("No extractable text found in that file (scanned PDF?).", "error");
        return;
      }
      if (
        file.name.toLowerCase().endsWith(".pdf") &&
        (parsed.wordCount < 25 || parsed.text.trim().length < 150)
      ) {
        toast(
          `Only ${parsed.wordCount} readable words found in "${file.name}". This PDF appears scanned/image-only — run OCR or upload a searchable PDF.`,
          "error",
        );
        return;
      }
      const { cleanedText } = chunkAcademicSections(parsed.text);
      const boundedText = (cleanedText || parsed.text).slice(0, MAX_SYNTH_PAPER_TEXT);
      await runExtraction(paper, boundedText, "LOCAL_BROWSER_PDF", "local_pdf");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not parse local PDF.",
        "error",
      );
    } finally {
      setExtracting(null);
    }
  };

  const handleAddColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colLabel.trim() || !colPrompt.trim()) return;
    setAddingCol(true);
    try {
      const res = await addExtractionColumnAction({
        projectId: project.id,
        label: colLabel.trim(),
        promptInstruction: colPrompt.trim(),
        dataType: "TEXT",
      });
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      setColLabel("");
      setColPrompt("");
      setShowAddCol(false);
      await onUpdated();
    } finally {
      setAddingCol(false);
    }
  };

  const runSynthesis = async () => {
    const ids = Array.from(selectedForSynth);
    if (ids.length < 2) {
      toast("Select 2 to 15 papers below for Contradiction & Gap Synthesis.", "error");
      return;
    }
    setSynthesizing(true);
    try {
      const res = await fetch("/api/synth/synthesize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          reviewPaperIds: ids.slice(0, 15),
          ...(byokKey.trim() ? { byokKey: byokKey.trim() } : {}),
        }),
      });
      const data = (await res.json()) as {
        report?: SynthesisReport;
        error?: string;
      };
      if (!res.ok || !data.report) {
        toast(data.error || "Synthesis failed.", "error");
        return;
      }
      setSynthesisReport(data.report);
      toast("Cross-paper synthesis ready.", "success");
    } finally {
      setSynthesizing(false);
    }
  };

    const runBatchExtract = async () => {
    const pending = includedPapers
      .filter((p) => p.cells.length === 0 && (p.work.oaPdfUrl || p.work.abstract))
      .slice(0, 5);
    if (pending.length === 0) {
      toast("No pending papers with OA PDFs or abstracts left to extract.", "error");
      return;
    }

    cancelBatchRef.current = false;
    setBatchProgress({ current: 0, total: pending.length });
    let succeeded = 0;
    let failed = 0;
    let firstError: string | null = null;

    for (let i = 0; i < pending.length; i++) {
      if (cancelBatchRef.current) break;
      const paper = pending[i];
      setBatchProgress({ current: i + 1, total: pending.length });
      setExtracting({
        studyId: paper.id,
        mode: paper.work.oaPdfUrl ? "oa_pdf" : "abstract",
      });

      let sourceText = paper.work.abstract || "";
      let sourceBasis: "OA_URL" | "ABSTRACT_ONLY" = "ABSTRACT_ONLY";

      if (paper.work.oaPdfUrl) {
        try {
          const oaRes = await fetch("/api/synth/oa-text", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ url: paper.work.oaPdfUrl }),
          });
          if (oaRes.ok) {
            const oaData = (await oaRes.json()) as { cleanedText?: string };
            if (oaData.cleanedText) {
              sourceText = oaData.cleanedText;
              sourceBasis = "OA_URL";
            }
          }
        } catch {
          // Graceful fallback to abstract when OA server blocks fetch
        }
      }

      if (!sourceText.trim()) {
        failed++;
        firstError ??= "No readable OA PDF or abstract text was available.";
        continue;
      }

      const extRes = await fetch("/api/synth/extract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          reviewPaperId: paper.id,
          sourceText,
          sourceBasis,
          ...(byokKey.trim() ? { byokKey: byokKey.trim() } : {}),
        }),
      });
      if (!extRes.ok) {
        const err = (await extRes.json().catch(() => ({}))) as { error?: string };
        failed++;
        firstError ??=
          err.error ||
          (extRes.status >= 500
            ? "The extraction service is temporarily unavailable."
            : "Batch extraction failed for one paper.");
        // A quota/rate-limit response applies to the remaining requests too;
        // stop there, but keep successful extractions and report the cause.
        if (extRes.status === 429) break;
        continue;
      }
      succeeded++;
    }

    setExtracting(null);
    setBatchProgress(null);
    if (succeeded > 0) {
      toast(
        failed > 0
          ? `Extracted ${succeeded} studies; ${failed} failed. ${firstError ?? "Check the individual paper source."}`
          : `Extracted ${succeeded} studies into your matrix.`,
        failed > 0 ? "error" : "success",
      );
      await onUpdated();
    } else if (failed > 0) {
      toast(firstError ?? "Batch extraction failed.", "error");
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={localPdfInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const targetPaper = pendingPdfPaperRef.current;
          const file = e.target.files?.[0];
          pendingPdfPaperRef.current = null;
          e.currentTarget.value = "";
          if (targetPaper) {
            void handleLocalPdfUpload(targetPaper, file);
          }
        }}
      />
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white/90 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/85">
        <div>
          <h2 className="text-sm font-bold text-slate-950 sm:text-base dark:text-white">
            Grounded Literature Matrix ({includedPapers.length} studies)
          </h2>
          <p className="text-xs text-slate-500 sm:text-sm">
            Drop paywalled university PDFs locally (parsed in your browser—0 bytes uploaded) or parse legal OA PDFs.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowByok((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
          >
            <KeyRound className="h-3.5 w-3.5 text-amber-500" />
            {byokKey.trim() ? "BYOK Key Active" : "BYOK Gemini Key"}
          </button>
          <button
            type="button"
            onClick={() => setShowAddCol((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Column
          </button>
          {batchProgress ? (
            <button
              type="button"
              onClick={() => {
                cancelBatchRef.current = true;
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white sm:text-sm"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Extracting {batchProgress.current}/{batchProgress.total} (Stop)
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(extracting)}
              onClick={runBatchExtract}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 sm:text-sm"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Batch Extract (Next 5)
            </button>
          )}
          <button
            type="button"
            disabled={synthesizing || selectedForSynth.size < 2}
            onClick={runSynthesis}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
          >
            {synthesizing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Synthesize Gaps ({selectedForSynth.size})
          </button>
        </div>
      </div>

      {/* BYOK Key Dialog */}
      <ByokKeyDialog
        open={showByok}
        onClose={() => setShowByok(false)}
        onSaved={setByokKey}
      />

      {/* Add Column Form */}
      {showAddCol && (
        <form
          onSubmit={handleAddColumn}
          className="space-y-3 rounded-3xl border border-sky-500/30 bg-white p-4 dark:bg-slate-900"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              id="col-label"
              name="colLabel"
              label="Column Name"
              tip="Short header shown in the matrix and Excel export (e.g., Sample Size, Moderators)."
              maxLength={MAX_SYNTH_COLUMN_LABEL}
              value={colLabel}
              onValueChange={setColLabel}
              required
            />
            <TextField
              id="col-prompt"
              name="colPrompt"
              label="Extraction Prompt"
              tip="Exact instruction sent to Gemini for what to extract and verify."
              maxLength={MAX_SYNTH_COLUMN_PROMPT}
              value={colPrompt}
              onValueChange={setColPrompt}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddCol(false)}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 sm:text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addingCol}
              className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white dark:bg-sky-600 sm:text-sm"
            >
              {addingCol ? "Saving..." : "Save Column"}
            </button>
          </div>
        </form>
      )}

      {/* Synthesis Output Panel */}
      {synthesisReport && (
        <div className="space-y-3 rounded-3xl border border-purple-500/30 bg-white p-5 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-950 dark:text-white">
              Contradiction, Consensus &amp; Gap Synthesis
            </h3>
            <button type="button" onClick={() => setSynthesisReport(null)}>
              <X className="h-4 w-4 text-slate-500" />
            </button>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300">
            {synthesisReport.executiveSummary}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {synthesisReport.themes.map((t, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950 sm:text-sm"
              >
                <div className="font-bold text-slate-950 dark:text-white">{t.theme}</div>
                <p className="mt-1.5 text-emerald-800 dark:text-emerald-300">
                  <strong>Consensus:</strong> {t.consensus}
                </p>
                <p className="mt-1 text-amber-800 dark:text-amber-300">
                  <strong>Contradictions:</strong> {t.contradictions}
                </p>
                <p className="mt-1 text-sky-800 dark:text-sky-300">
                  <strong>Gap:</strong> {t.researchGaps}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {includedPapers.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <FileText className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            No included studies yet.
          </p>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Include papers in the Screening Cockpit to populate your extraction matrix.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Cards View (< md) */}
          <div className="space-y-3 md:hidden">
            {includedPapers.map((paper) => {
              const cellMap = new Map(paper.cells.map((c) => [c.columnId, c]));
              const activeMode =
                extracting?.studyId === paper.id ? extracting.mode : null;
              const isBusy = activeMode !== null;
              return (
                <div
                  key={paper.id}
                  className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={selectedForSynth.has(paper.id)}
                        onChange={(e) => {
                          setSelectedForSynth((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(paper.id);
                            else next.delete(paper.id);
                            return next;
                          });
                        }}
                        className="mt-1 h-4 w-4 rounded"
                      />
                      <div>
                        <p className="text-sm font-bold text-slate-950 dark:text-white">
                          {paper.work.title}
                        </p>
                        <p className="text-xs text-slate-500 sm:text-sm">
                          {paper.work.publicationYear ?? "n.d."} · {paper.work.journalName ?? "Unknown Journal"} ·{" "}
                          {paper.fullTextSource}
                        </p>
                      </div>
                    </label>
                  </div>

                  <JournalTierBadges
                    abdcRanking={paper.work.abdcSnapshot}
                    scopusQuartile={paper.work.scopusSnapshot}
                    wosIndex={paper.work.wosSnapshot}
                    compact
                  />

                  <div className="flex flex-wrap gap-1.5">
                    {paper.work.oaPdfUrl && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOaPdfExtract(paper)}
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 sm:text-sm"
                      >
                        {activeMode === "oa_pdf" && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {activeMode === "oa_pdf" ? "Extracting..." : "Parse OA PDF"}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        pendingPdfPaperRef.current = paper;
                        localPdfInputRef.current?.click();
                      }}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 dark:bg-sky-600 sm:text-sm"
                    >
                      {activeMode === "local_pdf" && (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      )}
                      Drop Library PDF
                    </button>
                    {paper.work.abstract && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          runExtraction(
                            paper,
                            paper.work.abstract!,
                            "ABSTRACT_ONLY",
                            "abstract",
                          )
                        }
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 sm:text-sm"
                      >
                        {activeMode === "abstract" && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        Extract Abstract
                      </button>
                    )}
                  </div>
                  {blockedOaIds.has(paper.id) && (paper.work.oaPdfUrl || paper.work.landingUrl) && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                      <span>Publisher blocked direct fetch. Save PDF manually &amp; upload via Local PDF:</span>
                      <SafeExternalLink
                        url={paper.work.oaPdfUrl || paper.work.landingUrl}
                        className="inline-flex items-center gap-1 font-semibold underline"
                      >
                        Open PDF Link <ExternalLink className="h-3 w-3" />
                      </SafeExternalLink>
                    </div>
                  )}

                  <div className="space-y-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                    {project.columns.map((col) => {
                      const cell = cellMap.get(col.id);
                      return (
                        <div
                          key={col.id}
                          onClick={() => {
                            setInspectCell({
                              paperId: paper.id,
                              paperTitle: paper.work.title,
                              colLabel: col.label,
                              columnId: col.id,
                              cell: cell ?? null,
                            });
                            setEditValue(cell?.value ?? "");
                          }}
                          className="cursor-pointer rounded-xl bg-slate-50 p-2.5 text-xs transition hover:bg-sky-500/5 dark:bg-slate-950 sm:text-sm"
                        >
                          <div className="flex items-center justify-between font-semibold text-slate-500">
                            <span>{col.label}</span>
                            {cell && (
                              <span
                                className={
                                  cell.isQuoteVerified
                                    ? "text-emerald-600"
                                    : "text-amber-600"
                                }
                              >
                                {cell.isQuoteVerified ? "Verified" : "Check"}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-slate-800 dark:text-slate-200">
                            {cell?.value || "—"}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Matrix Table (>= md) */}
          <div className="hidden overflow-x-auto rounded-3xl border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full min-w-230 border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 dark:border-slate-800 dark:bg-slate-950">
                  <th className="sticky left-0 z-20 w-14 min-w-14 bg-slate-50 p-3 text-center dark:bg-slate-950">Synth</th>
                  <th className="sticky left-14 z-10 w-72 min-w-72 bg-slate-50 p-3 font-bold text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                    Study &amp; Source Resolution
                  </th>
                  <th className="w-28 p-3 font-bold text-slate-800 dark:text-slate-200">
                    Quality
                  </th>
                  {project.columns.map((col) => (
                    <th
                      key={col.id}
                      className="min-w-47.5 p-3 font-bold text-slate-800 dark:text-slate-200"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>{col.label}</span>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteExtractionColumnAction(project.id, col.id);
                              await onUpdated();
                            }}
                            title="Delete column"
                            className="text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {includedPapers.map((paper) => {
                  const cellMap = new Map(paper.cells.map((c) => [c.columnId, c]));
                  const activeMode =
                    extracting?.studyId === paper.id ? extracting.mode : null;
                  const isBusy = activeMode !== null;
                  const qualityScore =
                    paper.id in qualityOverrides
                      ? qualityOverrides[paper.id]
                      : paper.qualityScore;

                  return (
                    <tr key={paper.id} className="align-top hover:bg-slate-50/50 dark:hover:bg-slate-950/40">
                      <td className="sticky left-0 z-20 w-14 min-w-14 bg-white p-3 text-center dark:bg-slate-900">
                        <input
                          type="checkbox"
                          checked={selectedForSynth.has(paper.id)}
                          onChange={(e) => {
                            setSelectedForSynth((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(paper.id);
                              else next.delete(paper.id);
                              return next;
                            });
                          }}
                          className="h-4 w-4 rounded"
                          aria-label={`Select ${paper.work.title} for synthesis`}
                        />
                      </td>
                      <td className="sticky left-14 z-10 w-72 min-w-72 space-y-2 bg-white p-3 dark:bg-slate-900">
                        <p className="font-semibold text-slate-950 dark:text-white">
                          {paper.work.title}
                        </p>
                        <p className="text-xs text-slate-500 sm:text-sm">
                          {paper.work.publicationYear ?? "n.d."} · {paper.work.journalName ?? "Unknown"}
                        </p>
                        <JournalTierBadges
                          abdcRanking={paper.work.abdcSnapshot}
                          scopusQuartile={paper.work.scopusSnapshot}
                          wosIndex={paper.work.wosSnapshot}
                          compact
                        />
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {paper.work.oaPdfUrl && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOaPdfExtract(paper)}
                              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                            >
                              {activeMode === "oa_pdf" ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              OA PDF
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              pendingPdfPaperRef.current = paper;
                              localPdfInputRef.current?.click();
                            }}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                          >
                            {activeMode === "local_pdf" ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <UploadCloud className="h-3 w-3" />
                            )}
                            Local PDF
                          </button>
                          {paper.work.abstract && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runExtraction(
                                  paper,
                                  paper.work.abstract!,
                                  "ABSTRACT_ONLY",
                                  "abstract",
                                )
                              }
                              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              {activeMode === "abstract" && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              Abstract
                            </button>
                          )}
                        </div>
                        {blockedOaIds.has(paper.id) && (paper.work.oaPdfUrl || paper.work.landingUrl) && (
                          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] leading-snug text-amber-800 dark:text-amber-200">
                            Publisher blocked direct fetch.{" "}
                            <SafeExternalLink
                              url={paper.work.oaPdfUrl || paper.work.landingUrl}
                              className="inline-flex items-center gap-0.5 font-semibold underline"
                            >
                              Open PDF <ExternalLink className="h-2.5 w-2.5" />
                            </SafeExternalLink>{" "}
                            and drop via Local PDF.
                          </div>
                        )}
                      </td>

                      {/* 1-5 Risk-of-Bias / Quality Rating */}
                      <td className="p-3">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              disabled={qualityPendingId === paper.id}
                              aria-pressed={(qualityScore ?? 0) >= star}
                              onClick={async () => {
                                if (qualityPendingId) return;
                                const previous = qualityScore;
                                const next = previous === star ? null : star;
                                setQualityOverrides((prev) => ({
                                  ...prev,
                                  [paper.id]: next,
                                }));
                                setQualityPendingId(paper.id);
                                try {
                                  const res = await updatePaperQualityAction({
                                    projectId: project.id,
                                    reviewPaperId: paper.id,
                                    qualityScore: next,
                                  });
                                  if (!res.success) {
                                    setQualityOverrides((prev) => ({
                                      ...prev,
                                      [paper.id]: previous,
                                    }));
                                    toast(res.error, "error");
                                    return;
                                  }
                                  await onUpdated();
                                } finally {
                                  setQualityPendingId(null);
                                }
                              }}
                              aria-label={`Set quality ${star} of 5`}
                              className="rounded p-0.5 disabled:opacity-60"
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${
                                  (qualityScore ?? 0) >= star
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-slate-300 dark:text-slate-700"
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </td>

                      {project.columns.map((col) => {
                        const cell = cellMap.get(col.id);
                        return (
                          <td
                            key={col.id}
                            onClick={() => {
                              setInspectCell({
                                paperId: paper.id,
                                paperTitle: paper.work.title,
                                colLabel: col.label,
                                columnId: col.id,
                                cell: cell ?? null,
                              });
                              setEditValue(cell?.value ?? "");
                            }}
                            className="cursor-pointer p-3 transition hover:bg-sky-500/5"
                          >
                            {!cell ? (
                              <span className="inline-flex items-center gap-1 text-slate-400">
                                <Plus className="h-3 w-3" /> Add manually
                              </span>
                            ) : (
                              <div className="space-y-1.5">
                                <p className="line-clamp-4 text-slate-800 dark:text-slate-200">
                                  {cell.value}
                                </p>
                                <div className="flex items-center gap-1 text-xs font-semibold sm:text-sm">
                                  {cell.isQuoteVerified ? (
                                    <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Verified Quote
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                                      <ShieldAlert className="h-3 w-3" />
                                      {cell.editedByUser ? "Edited" : "Check Source"}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Verbatim Quote Inspector & Inline Editor Modal */}
      <Dialog
        open={Boolean(inspectCell)}
        onClose={() => setInspectCell(null)}
        label="Extraction cell editor"
        className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-3xl border border-slate-200 p-0 dark:border-slate-800"
      >
        {inspectCell && (
          <div className="space-y-4 bg-white p-5 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-sky-600 sm:text-sm">
                  {inspectCell.colLabel}
                </span>
                <h3 className="line-clamp-2 text-sm font-bold text-slate-950 dark:text-white">
                  {inspectCell.paperTitle}
                </h3>
              </div>
              <button type="button" onClick={() => setInspectCell(null)} aria-label="Close">
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>

            <div>
              <label
                htmlFor="matrix-cell-value"
                className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm"
              >
                Extracted Value (Editable)
              </label>
              <textarea
                id="matrix-cell-value"
                rows={3}
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                className="sb-textarea text-sm"
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="mb-1 flex items-center justify-between text-xs font-semibold sm:text-sm">
                <span className="text-slate-500">
                  Verbatim Supporting Quote
                  {inspectCell.cell?.sectionHint ? ` (${inspectCell.cell.sectionHint})` : ""}
                </span>
                {inspectCell.cell && (
                  <span
                    className={
                      inspectCell.cell.isQuoteVerified
                        ? "text-emerald-600"
                        : "text-amber-600"
                    }
                  >
                    {inspectCell.cell.isQuoteVerified
                      ? "Verified in source text"
                      : "Not exact substring"}
                  </span>
                )}
              </div>
              <p className="text-xs italic text-slate-700 dark:text-slate-300 sm:text-sm">
                {inspectCell.cell?.verbatimQuote
                  ? `"${inspectCell.cell.verbatimQuote}"`
                  : "No verbatim quote returned."}
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectCell(null)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 sm:text-sm"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await updateExtractionCellManualAction({
                    projectId: project.id,
                    reviewPaperId: inspectCell.paperId,
                    columnId: inspectCell.columnId,
                    value: editValue,
                  });
                  if (res.success) {
                    toast("Cell updated.", "success");
                    setInspectCell(null);
                    await onUpdated();
                  } else {
                    toast(res.error, "error");
                  }
                }}
                className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white dark:bg-sky-600 sm:text-sm"
              >
                Save Edit
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
