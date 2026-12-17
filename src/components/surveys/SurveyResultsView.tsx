"use client";

import { reportError } from "@/lib/report-error";

import { useEffect, useState } from "react";
import { ChevronDown, Download, Loader2 } from "lucide-react";
import type { QuestionResult, SurveyResults } from "@/types/survey";
import { useToast } from "@/components/ui/Toast";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { useUser } from "@/hooks/useUser";

type ExportFormat = "xlsx" | "csv";
type ExportStatus = "QUEUED" | "RUNNING" | "DONE" | "FAILED";
type StoredExportJob = { jobId: string; surveyId: string; format: ExportFormat };

const exportStorageKey = (surveyId: string) => `scholarbase:survey-export:${surveyId}`;

function mapValueToLabel(q: QuestionResult, value: unknown): string {
  // If Prisma already returned an array, handle it directly
  if (Array.isArray(value)) {
    return value
      .map((v: string) => {
        const opt = q.options.find((o) => o.value === v);
        return opt?.label || v;
      })
      .join(", ");
  }

  // If it's still a string, try parsing it just in case
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed
          .map((v: string) => {
            const opt = q.options.find((o) => o.value === v);
            return opt?.label || v;
          })
          .join(", ");
      }
    } catch {}
  }

  // Fallback for single choice / dropdown / raw string
  const opt = q.options.find((o) => o.value === String(value));
  return opt?.label || String(value);
}

export function SurveyResultsView({
  survey,
  surveyId,
}: {
  survey: SurveyResults | null;
  surveyId?: string;
}) {
  const [activeQuestion, setActiveQuestion] = useState<string | null>(null);
  const [exportJob, setExportJob] = useState<StoredExportJob | null>(null);
  const [startingFormat, setStartingFormat] = useState<ExportFormat | null>(null);
  const [exportStatus, setExportStatus] = useState<ExportStatus | null>(null);
  const [exportDownloadUrl, setExportDownloadUrl] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const { toast } = useToast();
  const { openAuthModal } = useAuthModal();
  const { user, loading: authLoading } = useUser();

  useEffect(() => {
    if (!surveyId) return;
    const raw = window.localStorage.getItem(exportStorageKey(surveyId));
    if (!raw) return;
    try {
      const stored = JSON.parse(raw) as StoredExportJob;
      if (stored.surveyId === surveyId && stored.jobId && stored.format) {
        setExportJob(stored);
        setExportStatus("QUEUED");
      }
    } catch {
      window.localStorage.removeItem(exportStorageKey(surveyId));
    }
  }, [surveyId]);

  useEffect(() => {
    if (!exportJob) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const response = await fetch(`/api/exports/${exportJob.jobId}`, { cache: "no-store" });
        if (!response.ok) {
          const body = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(body?.error ?? "Export status check failed");
        }
        const status = await response.json() as {
          status: ExportStatus;
          downloadUrl?: string;
          error?: string | null;
        };
        if (cancelled) return;
        setExportStatus(status.status);
        if (status.status === "DONE" && status.downloadUrl) {
          setExportDownloadUrl(status.downloadUrl);
          return;
        }
        if (status.status === "FAILED") {
          setExportError(status.error ?? "Export failed. Please try again.");
          window.localStorage.removeItem(exportStorageKey(exportJob.surveyId));
          return;
        }
        timer = setTimeout(poll, 2000);
      } catch (error) {
        if (cancelled) return;
        setExportError(error instanceof Error ? error.message : "Could not check export status.");
        setExportStatus("FAILED");
        window.localStorage.removeItem(exportStorageKey(exportJob.surveyId));
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [exportJob]);

  if (!survey) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:bg-slate-900 dark:border-slate-700">
        <p className="text-slate-500 dark:text-slate-300">No results available yet.</p>
      </div>
    );
  }

  const totalResponses = survey.totalResponses;

  function safeParse(str: string) {
    try {
      return JSON.parse(str);
    } catch {
      return [str];
    }
  }

  const handleDownload = async (format: ExportFormat) => {
    if (!surveyId) return;
    if (authLoading) return;
    if (!user) {
      openAuthModal();
      return;
    }

    if (exportJob?.format === format) {
      if (exportStatus === "FAILED") {
        window.localStorage.removeItem(exportStorageKey(surveyId));
        setExportJob(null);
        setExportStatus(null);
        setExportError(null);
        setExportDownloadUrl(null);
      } else {
      if (exportStatus === "DONE" && exportDownloadUrl) {
        const tempLink = document.createElement("a");
        tempLink.href = exportDownloadUrl;
        tempLink.download = `ScholarBase_${survey.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.${format}`;
        document.body.appendChild(tempLink);
        tempLink.click();
        document.body.removeChild(tempLink);
        window.localStorage.removeItem(exportStorageKey(surveyId));
        setExportJob(null);
        setExportStatus(null);
        setExportDownloadUrl(null);
        toast(`${format.toUpperCase()} response sheet downloaded.`, "success");
      }
      return;
      }
    }
    if (exportJob && exportStatus !== "FAILED") return;
    if (startingFormat) return;

    try {
      setStartingFormat(format);
      setExportError(null);
      const trigger = await fetch(`/api/surveys/${surveyId}/export?format=${format}`);
      if (!trigger.ok) {
        if (trigger.status === 401) {
            setStartingFormat(null);
          openAuthModal();
          return;
        }
        const body = await trigger.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "Failed to queue export");
      }
      const { jobId } = await trigger.json() as { jobId: string };
      const stored = { jobId, surveyId, format } satisfies StoredExportJob;
      window.localStorage.setItem(exportStorageKey(surveyId), JSON.stringify(stored));
      setExportJob(stored);
      setExportStatus("QUEUED");
      setStartingFormat(null);
      toast(`${format.toUpperCase()} is being prepared. You can leave this page and return later.`, "success");
    } catch (error) {
      setStartingFormat(null);
      reportError("Download failed:", error);
      toast(error instanceof Error ? error.message : "Could not start the response export.", "error");
    }
  };

  const exportInProgress =
    !!exportJob && (exportStatus === "QUEUED" || exportStatus === "RUNNING");
  const exportReady = !!exportJob && exportStatus === "DONE" && !!exportDownloadUrl;
  const exportStarting = !!startingFormat;

  const getQuestionStats = (q: QuestionResult) => {
    const answers = q.answers.map((a) => a.value);
    const total = answers.length;

    if (q.type === "RATING" || q.type === "LINEAR_SCALE") {
      const numericValues = answers.map(Number).filter((n) => !isNaN(n));
      const avg =
        numericValues.length > 0
          ? numericValues.reduce((a, b) => a + b, 0) / numericValues.length
          : 0;
      const distribution: Record<string, number> = {};
      numericValues.forEach((v) => {
        distribution[v] = (distribution[v] || 0) + 1;
      });

      return { total, avg: avg.toFixed(1), distribution };
    }

    if (q.type === "MULTIPLE_CHOICE" || q.type === "DROPDOWN") {
      const counts: Record<string, number> = {};
      answers.forEach((a) => {
        const label = mapValueToLabel(q, a);
        counts[label] = (counts[label] || 0) + 1;
      });
      return { total, counts };
    }

    if (q.type === "CHECKBOXES") {
      const counts: Record<string, number> = {};
      answers.forEach((a) => {
        const vals = Array.isArray(a)
          ? a
          : typeof a === "string"
          ? safeParse(a)
          : [a];

        if (Array.isArray(vals)) {
          vals.forEach((v: string) => {
            const label = mapValueToLabel(q, v);
            counts[label] = (counts[label] || 0) + 1;
          });
        }
      });
      return { total, counts };
    }

    if (q.type === "LIKERT_SCALE") {
      const counts: Record<string, number> = {};
      answers.forEach((a) => {
        const key = String(a);
        counts[key] = (counts[key] || 0) + 1;
      });
      const orderedCounts: Record<string, number> = {};
      q.options.forEach((opt) => {
        orderedCounts[opt.label] = counts[opt.value] || 0;
      });
      return { total, counts: orderedCounts };
    }

    if (q.type === "MATRIX_LIKERT") {
      const columns = q.columnLabels ?? [];
      const rows = q.options.map((row) => {
        const counts: Record<string, number> = {};
        columns.forEach((col) => {
          counts[col] = 0;
        });
        let answered = 0;
        answers.forEach((a) => {
          const obj =
            a && typeof a === "object" && !Array.isArray(a)
              ? (a as Record<string, unknown>)
              : null;
          if (!obj) return;
          const idx = Number(obj[row.value]);
          if (Number.isInteger(idx) && idx >= 1 && idx <= columns.length) {
            counts[columns[idx - 1]] += 1;
            answered += 1;
          }
        });
        return { label: row.label, counts, answered };
      });
      return { total, rows };
    }

    return { total, answers: answers.filter((a) => a) };
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 flex min-w-0 max-w-full flex-col gap-4 overflow-hidden lg:flex-row lg:items-center lg:justify-between dark:bg-slate-900 dark:border-slate-700">
        <div className="min-w-0 max-w-full flex-1">
          <h2 className="mb-2 wrap-break-word text-lg font-semibold text-slate-800 dark:text-white">
            {survey.title}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-300">
            Total Responses:{" "}
            <strong className="text-slate-800 dark:text-white">
              {totalResponses}
            </strong>
          </p>
        </div>
        <div className="flex w-full max-w-full min-w-0 flex-col gap-2 min-[420px]:flex-row min-[420px]:flex-wrap lg:w-auto lg:max-w-none lg:shrink-0 lg:flex-nowrap">
          {surveyId && (
            <>
              <button
                type="button"
                onClick={() => handleDownload("xlsx")}
                disabled={authLoading || exportStarting || exportInProgress || (!!exportJob && exportJob.format !== "xlsx")}
                className="sb-button-soft text-sm inline-flex w-full min-w-0 max-w-full items-center justify-center gap-2.5 text-center disabled:opacity-50 min-[420px]:w-auto min-[420px]:min-w-45 min-[420px]:flex-1 lg:w-auto lg:min-w-0 lg:max-w-none lg:flex-none lg:whitespace-nowrap"
              >
                {startingFormat === "xlsx" || (exportJob?.format === "xlsx" && exportInProgress) ? (
                  <Loader2 className="h-8 w-8 shrink-0 animate-spin" />
                ) : (
                  <Download className="h-8 w-8 shrink-0" />
                )}
                <span className="flex min-w-0 flex-col items-center leading-tight">
                  {startingFormat === "xlsx" || (exportJob?.format === "xlsx" && exportInProgress) ? (
                    <span className="font-medium">Starting XLSX...</span>
                  ) : exportJob?.format === "xlsx" && exportReady ? (
                    <span className="font-medium">Download XLSX</span>
                  ) : (
                    <>
                      <span className="font-semibold">XLSX</span>
                      <span className="text-[11px] font-normal wrap-break-word opacity-80">
                        (Codebook + Data)
                      </span>
                    </>
                  )}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleDownload("csv")}
                disabled={authLoading || exportStarting || exportInProgress || (!!exportJob && exportJob.format !== "csv")}
                className="sb-button-soft text-sm inline-flex w-full min-w-0 max-w-full items-center justify-center gap-2.5 text-center disabled:opacity-50 min-[420px]:w-auto min-[420px]:min-w-45 min-[420px]:flex-1 lg:w-auto lg:min-w-0 lg:max-w-none lg:flex-none lg:whitespace-nowrap"
              >
                {startingFormat === "csv" || (exportJob?.format === "csv" && exportInProgress) ? (
                  <Loader2 className="h-8 w-8 shrink-0 animate-spin" />
                ) : (
                  <Download className="h-8 w-8 shrink-0" />
                )}
                <span className="flex min-w-0 flex-col items-center leading-tight">
                  {startingFormat === "csv" || (exportJob?.format === "csv" && exportInProgress) ? (
                    <span className="font-medium">Starting CSV...</span>
                  ) : exportJob?.format === "csv" && exportReady ? (
                    <span className="font-medium">Download CSV</span>
                  ) : (
                    <>
                      <span className="font-semibold">CSV</span>
                      <span className="text-[11px] font-normal wrap-break-word opacity-80">
                        (R / Python / Stata)
                      </span>
                    </>
                  )}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {exportJob && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100" role="status">
          {exportInProgress && (
            <>
              <p className="font-semibold">Preparing your {exportJob.format.toUpperCase()} response sheet</p>
              <p className="mt-1">This can take longer for large surveys. You can leave this page; the export will continue and resume when you return.</p>
            </>
          )}
          {exportReady && <p className="font-semibold">Your {exportJob.format.toUpperCase()} response sheet is ready. Click the button above to download it.</p>}
          {exportStatus === "FAILED" && (
            <p className="font-semibold text-red-700 dark:text-red-300">{exportError ?? "The export failed. Click the export button to try again."}</p>
          )}
        </div>
      )}

      {startingFormat && !exportJob && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100" role="status">
          Starting your {startingFormat.toUpperCase()} response sheet…
        </div>
      )}

      {survey.questions.map((q, idx) => {
        const stats = getQuestionStats(q);
        const isExpanded = activeQuestion === q.id;

        return (
          <div
            key={q.id}
            className="rounded-2xl border border-slate-200 bg-white overflow-hidden dark:bg-slate-900 dark:border-slate-700"
          >
            <button
              onClick={() => setActiveQuestion(isExpanded ? null : q.id)}
              className="flex w-full items-center justify-between p-6 text-left hover:bg-slate-50 dark:hover:bg-slate-700 transition"
            >
              <div className="min-w-0">
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  Q{idx + 1} • {q.type.replace(/_/g, " ").toLowerCase()}
                </span>
                <h3 className="wrap-break-word whitespace-pre-wrap text-sm font-semibold text-slate-800 mt-1 dark:text-white">
                  {q.title}
                  {q.archivedAt ? " (archived)" : ""}
                </h3>
                <p className="text-xs text-slate-400 mt-1 dark:text-slate-300">
                  {stats.total} response{stats.total !== 1 ? "s" : ""}
                  {"avg" in stats && ` • Avg: ${stats.avg}`}
                </p>
              </div>
              <ChevronDown
                className={`h-5 w-5 text-slate-400 transition-transform ${
                  isExpanded ? "rotate-180" : ""
                }`}
              />
            </button>

            {isExpanded && (
              <div className="border-t border-slate-100 p-6 dark:border-slate-700">
                {"rows" in stats && stats.rows && (
                  <div className="space-y-4">
                    {stats.rows.map((row) => (
                      <div key={row.label}>
                        <p className="mb-1 wrap-break-word text-sm font-semibold text-slate-700 dark:text-slate-300">
                          {row.label}
                        </p>
                        <div className="space-y-1">
                          {Object.entries(row.counts).map(([col, count]) => {
                            const pct =
                              row.answered > 0
                                ? ((count / row.answered) * 100).toFixed(0)
                                : "0";
                            return (
                              <div key={col} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-slate-600 dark:text-slate-300">
                                    {col}
                                  </span>
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {count} ({pct}%)
                                  </span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-700">
                                  <div
                                    className="h-1.5 rounded-full bg-indigo-500 transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {"counts" in stats && stats.counts && (
                  <div className="space-y-2">
                    {Object.entries(stats.counts).map(([option, count]) => {
                      const pct =
                        stats.total > 0
                          ? ((count / stats.total) * 100).toFixed(0)
                          : "0";
                      return (
                        <div key={option} className="min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <span className="wrap-break-word font-medium text-slate-700 dark:text-slate-300">
                              {option}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-700">
                            <div
                              className="h-2 rounded-full bg-blue-500 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {"distribution" in stats && stats.distribution && (
                  <div className="space-y-2">
                    {Object.entries(stats.distribution)
                      .sort(([a], [b]) => Number(a) - Number(b))
                      .map(([value, count]) => {
                        const pct =
                          stats.total > 0
                            ? ((count / stats.total) * 100).toFixed(0)
                            : "0";
                        return (
                          <div key={value} className="space-y-1">
                            <div className="flex items-center justify-between text-sm">
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {value} {count > 1 ? "stars" : "star"}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-700">
                              <div
                                className="h-2 rounded-full bg-amber-400 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}

                {"answers" in stats && stats.answers && (
                  <div className="space-y-2">
                    {stats.answers.length > 0 ? (
                      stats.answers.map((answer, i: number) => {
                        const text =
                          typeof answer === "string" ? answer : String(answer);
                        return (
                          <div
                            key={i}
                            className="wrap-break-word rounded-lg bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-700 dark:text-slate-300"
                          >
                            {text}
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-sm text-slate-400 italic">
                        No text responses yet.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
