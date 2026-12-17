"use client";

import { useMemo } from "react";
import { AlertTriangle, Download, FileSpreadsheet } from "lucide-react";
import type { Prisma2020Counts } from "@/lib/synth/types";
import { PrismaDiagram } from "./PrismaDiagram";
import {
  exportCitationsBibtex,
  exportCitationsRis,
  exportWorkspaceMatrixXlsx,
  type ExportablePaperRow,
} from "./clientExports";
import type { WorkspaceProjectDTO } from "./workspaceTypes";

export function PrismaExportsTab({
  project,
  counts,
}: {
  project: WorkspaceProjectDTO;
  counts: Prisma2020Counts;
}) {
  const exportablePapers: ExportablePaperRow[] = useMemo(() => {
    const colKeyById = new Map(project.columns.map((c) => [c.id, c.key]));
    return project.papers.map((p) => {
      const cellsMap: Record<
        string,
        { value: string; verbatimQuote: string | null; isQuoteVerified: boolean }
      > = {};
      for (const cell of p.cells) {
        const key = colKeyById.get(cell.columnId);
        if (key) {
          cellsMap[key] = {
            value: cell.value,
            verbatimQuote: cell.verbatimQuote,
            isQuoteVerified: cell.isQuoteVerified,
          };
        }
      }
      return {
        title: p.work.title,
        authors: Array.isArray(p.work.authorsJson)
          ? (p.work.authorsJson as string[])
          : [],
        publicationYear: p.work.publicationYear,
        journalName: p.work.journalName,
        journalIssn: p.work.journalIssn,
        doi: p.work.doi,
        abstract: p.work.abstract,
        landingUrl: p.work.landingUrl,
        abdcRanking: p.work.abdcSnapshot,
        scopusQuartile: p.work.scopusSnapshot,
        wosIndex: p.work.wosSnapshot,
        jcrImpactFactor: p.work.jcrIfSnapshot,
        stage: p.stage,
        finalStatus: p.finalStatus,
        exclusionReason: p.exclusionReason,
        fullTextSource: p.fullTextSource,
        qualityScore: p.qualityScore,
        cells: cellsMap,
      };
    });
  }, [project]);

  const includedOnly = useMemo(
    () => exportablePapers.filter((p) => p.finalStatus === "INCLUDED"),
    [exportablePapers],
  );

  // Chapter 2 Descriptive Analytics (Publications by Year + Journal Quality)
  const yearBuckets = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of includedOnly) {
      if (p.publicationYear) {
        map.set(p.publicationYear, (map.get(p.publicationYear) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [includedOnly]);

  const maxYearCount = Math.max(1, ...yearBuckets.map(([, c]) => c));

  const tierStats = useMemo(() => {
    let abdcTop = 0;
    let scopusQ1 = 0;
    let wos = 0;
    for (const p of includedOnly) {
      if (p.abdcRanking === "A_STAR" || p.abdcRanking === "A") abdcTop++;
      if (p.scopusQuartile === "Q1") scopusQ1++;
      if (p.wosIndex && p.wosIndex !== "NONE") wos++;
    }
    return { abdcTop, scopusQ1, wos };
  }, [includedOnly]);

  const openQueueCounts = useMemo(() => {
    let pending = 0;
    let maybe = 0;
    let conflict = 0;
    for (const p of project.papers) {
      if (p.finalStatus === "PENDING") pending++;
      else if (p.finalStatus === "MAYBE") maybe++;
      else if (p.finalStatus === "CONFLICT") conflict++;
    }
    return { pending, maybe, conflict };
  }, [project.papers]);

  const hasOpenScreening =
    openQueueCounts.pending + openQueueCounts.maybe + openQueueCounts.conflict > 0;

  return (
    <div className="space-y-6">
      {/* Export Actions Card */}
      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white/90 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/85">
        <div>
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Academic Exports (100% Client-Side)
          </h2>
          <p className="text-xs text-slate-500 sm:text-sm">
            Export multi-sheet Excel matrices, Zotero/Mendeley{" "}
            <code>.ris</code>/<code>.bib</code> libraries, and PRISMA 2020 flow graphics.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              exportWorkspaceMatrixXlsx({
                projectTitle: project.title,
                counts,
                searchLogs: project.searchLogs,
                columns: project.columns.map((c) => ({ key: c.key, label: c.label })),
                papers: exportablePapers,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 sm:text-sm"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Matrix (.xlsx)
          </button>
          <button
            type="button"
            onClick={() =>
              exportCitationsBibtex(
                includedOnly.length > 0 ? includedOnly : exportablePapers,
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
          >
            <Download className="h-4 w-4" />
            BibTeX (.bib)
          </button>
          <button
            type="button"
            onClick={() =>
              exportCitationsRis(
                includedOnly.length > 0 ? includedOnly : exportablePapers,
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
          >
            <Download className="h-4 w-4" />
            RIS (.ris)
          </button>
        </div>
      </div>

      {/* PRISMA Diagram */}
      <div className="space-y-4 rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
        {hasOpenScreening && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 sm:text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Screening is still in progress (
              {[
                openQueueCounts.pending > 0 ? `${openQueueCounts.pending} awaiting decision` : null,
                openQueueCounts.maybe > 0 ? `${openQueueCounts.maybe} marked Maybe` : null,
                openQueueCounts.conflict > 0 ? `${openQueueCounts.conflict} conflicts` : null,
              ]
                .filter(Boolean)
                .join(", ")}
              ). PRISMA totals are provisional until every open record is Included or Excluded.
            </span>
          </div>
        )}
        <PrismaDiagram
          projectTitle={project.title}
          counts={counts}
          searchLogs={project.searchLogs}
        />
      </div>

      {/* Chapter-2 Descriptive Bibliometrics */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white">
            Included Studies by Publication Year ({includedOnly.length})
          </h3>
          {yearBuckets.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500 sm:text-sm">
              Include studies with publication years to render the trend chart.
            </p>
          ) : (
            <div className="mt-4 flex h-44 items-end gap-2 overflow-x-auto pb-2">
              {yearBuckets.map(([year, count]) => (
                <div key={year} className="flex min-w-8.5 flex-1 flex-col items-center gap-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 sm:text-sm">
                    {count}
                  </span>
                  <div
                    className="w-full max-w-9 rounded-t-lg bg-sky-500/80 transition-all"
                    style={{ height: `${Math.max(12, Math.round((count / maxYearCount) * 120))}px` }}
                  />
                  <span className="text-xs font-medium text-slate-500 sm:text-sm">{year}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white">
            Journal Quality Breakdown (Included Corpus)
          </h3>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-amber-500/10 p-3.5 text-center">
              <div className="text-2xl font-bold text-amber-700 dark:text-amber-300">
                {tierStats.abdcTop}
              </div>
              <div className="mt-1 text-xs font-semibold text-amber-800/80 dark:text-amber-200/80 sm:text-sm">
                ABDC A* / A
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-500/10 p-3.5 text-center">
              <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                {tierStats.scopusQ1}
              </div>
              <div className="mt-1 text-xs font-semibold text-emerald-800/80 dark:text-emerald-200/80 sm:text-sm">
                Scopus Q1
              </div>
            </div>
            <div className="rounded-2xl bg-purple-500/10 p-3.5 text-center">
              <div className="text-2xl font-bold text-purple-700 dark:text-purple-300">
                {tierStats.wos}
              </div>
              <div className="mt-1 text-xs font-semibold text-purple-800/80 dark:text-purple-200/80 sm:text-sm">
                WoS Indexed
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
