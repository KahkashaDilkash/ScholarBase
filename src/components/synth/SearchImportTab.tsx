"use client";

import { useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Database,
  History,
  Loader2,
  Plus,
  Search,
  Square,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { importPapersToProjectAction } from "@/app/actions/synth";
import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { useToast } from "@/components/ui/Toast";
import { useFormDraft } from "@/hooks/useFormDraft";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import type { FilterValues } from "@/lib/list-filters/types";
import { compileAllDatabaseQueries } from "@/lib/synth/boolean";
import { isComposing } from "@/lib/keyboard";
import { FRAMEWORK_ROLES } from "@/lib/synth/constants";
import {
  appendJournalFiltersToSearchParams,
  toggleSynthJournalFilter,
} from "@/lib/synth/filters";
import { toImportCandidatePayload } from "@/lib/synth/paper-seo";
import { deduplicateRecords, parseBibliographicFile } from "@/lib/synth/parsers";
import type {
  ConceptBlock,
  JournalTierBadge,
  PaperCandidate,
  SearchDatabaseTarget,
  SynthFramework,
} from "@/lib/synth/types";
import { JournalTierBadges } from "./JournalTierBadges";
import type { WorkspaceSearchLogDTO } from "./workspaceTypes";

const SEARCH_PAGE_SIZE = 40;
const MAX_SEARCH_PAGES = 50;

interface SearchDraft extends Record<string, unknown> {
  blocks: ConceptBlock[];
  termDrafts: Record<string, string>;
  rawQuery: string;
  journalFilters: FilterValues;
  yearFrom: string;
  yearTo: string;
  openAccessOnly: boolean;
  activeDbView: SearchDatabaseTarget;
}

export function SearchImportTab({
  projectId,
  framework,
  initialBlocks,
  searchLogs,
  existingWorkKeys,
  onImported,
}: {
  projectId: string;
  framework: string;
  initialBlocks: ConceptBlock[] | null;
  searchLogs: WorkspaceSearchLogDTO[];
  existingWorkKeys: { openAlexIds: string[]; dois: string[] };
  onImported: () => Promise<void>;
}) {
  const { toast } = useToast();
  const fw = (["PICO", "SPIDER", "PCC", "CUSTOM"].includes(framework)
    ? framework
    : "PICO") as SynthFramework;

  const defaultBlocks = useMemo(
    () =>
      initialBlocks && initialBlocks.length > 0
        ? initialBlocks
        : FRAMEWORK_ROLES[fw].map((role, idx) => ({
            id: `blk-${idx}`,
            role,
            terms: [],
          })),
    [fw, initialBlocks],
  );
  const draftKey = `scholarsynth_search_draft_${projectId}`;
  const [draft, updateDraft] = useFormDraft<SearchDraft>(draftKey, {
    blocks: defaultBlocks,
    termDrafts: {},
    rawQuery: "",
    journalFilters: {},
    yearFrom: "2018",
    yearTo: "2026",
    openAccessOnly: false,
    activeDbView: "OPENALEX",
  });
  const {
    blocks,
    termDrafts,
    rawQuery,
    journalFilters,
    yearFrom,
    yearTo,
    openAccessOnly,
    activeDbView,
  } = draft;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [searching, setSearching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState<PaperCandidate[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const existingOpenAlexIds = useMemo(
    () => new Set(existingWorkKeys.openAlexIds),
    [existingWorkKeys.openAlexIds],
  );
  const existingDois = useMemo(
    () => new Set(existingWorkKeys.dois.map((doi) => doi.toLowerCase())),
    [existingWorkKeys.dois],
  );
  const newResultIds = useMemo(
    () =>
      results
        .filter(
          (result) =>
            (!result.openAlexId || !existingOpenAlexIds.has(result.openAlexId)) &&
            (!result.doi || !existingDois.has(result.doi.toLowerCase())),
        )
        .map((result) => result.tempId),
    [results, existingDois, existingOpenAlexIds],
  );

  const compiledAll = useMemo(() => compileAllDatabaseQueries(blocks), [blocks]);
  const effectiveQuery = rawQuery.trim() || compiledAll.OPENALEX;

  const addTerm = (blockId: string) => {
    const val = (termDrafts[blockId] ?? "").trim();
    if (!val) return;
    updateDraft(
      "blocks",
      blocks.map((b) =>
        b.id === blockId && !b.terms.includes(val)
          ? { ...b, terms: [...b.terms, val] }
          : b,
      ),
    );
    updateDraft("termDrafts", { ...termDrafts, [blockId]: "" });
  };

  const hasActiveJournalFilter = useMemo(
    () => Object.values(journalFilters).some((vals) => Array.isArray(vals) && vals.length > 0),
    [journalFilters],
  );

  const runSearch = async (targetPage = 1) => {
    if (!effectiveQuery && !hasActiveJournalFilter) {
      toast("Enter search terms or select a journal quality filter.", "error");
      return;
    }
    const clampedPage = Math.max(1, Math.min(MAX_SEARCH_PAGES, targetPage));
    setSearching(true);
    try {
      const params = new URLSearchParams({
        q: effectiveQuery,
        page: String(clampedPage),
        perPage: String(SEARCH_PAGE_SIZE),
      });
      appendJournalFiltersToSearchParams(params, journalFilters);
      if (yearFrom) params.set("yearFrom", yearFrom);
      if (yearTo) params.set("yearTo", yearTo);
      if (openAccessOnly) params.set("oaPdf", "true");

      const res = await fetch(`/api/synth/search?${params.toString()}`);
      const data = (await res.json()) as {
        results?: PaperCandidate[];
        totalOpenAlexHits?: number;
        page?: number;
        error?: string;
      };
      if (!res.ok) {
        toast(data.error || "Search failed.", "error");
        return;
      }
      const list = data.results ?? [];
      setResults(list);
      setTotalHits(data.totalOpenAlexHits ?? list.length);
      setCurrentPage(data.page ?? clampedPage);
      const newResults = list.filter(
        (r) =>
          (!r.openAlexId || !existingOpenAlexIds.has(r.openAlexId)) &&
          (!r.doi || !existingDois.has(r.doi.toLowerCase())),
      );
      setSelectedIds(new Set(newResults.map((r) => r.tempId)));
      if (list.length === 0) {
        toast("No results found for this page/filter.", "info");
      } else if (newResults.length === 0) {
        toast("All matching papers on this page are already in this screening queue.", "info");
      }
    } catch {
      toast("Network error running OpenAlex search.", "error");
    } finally {
      setSearching(false);
    }
  };

  const importSelected = async () => {
    const picked = results.filter((r) => selectedIds.has(r.tempId));
    if (picked.length === 0) {
      toast("Select at least one paper to import.", "error");
      return;
    }
    setImporting(true);
    try {
      const res = await importPapersToProjectAction({
        projectId,
        sourceDatabase: "OPENALEX",
        addedVia: "SEARCH",
        queryString: effectiveQuery || "Journal tier filtered search",
        filtersJson: {
          journalFilters,
          yearFrom,
          yearTo,
          openAccessOnly,
        },
        totalHits,
        candidates: picked.map(toImportCandidatePayload),
      });

      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      toast(
        `Imported ${res.data.importedCount} papers (${res.data.duplicatesSkipped} duplicates skipped).`,
        "success",
      );
      await onImported();
    } finally {
      setImporting(false);
    }
  };

  const handleFileImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      const parsed = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        parsed.push(...parseBibliographicFile(file.name, text));
      }
      if (parsed.length === 0) {
        toast("No valid records found in the uploaded RIS/BibTeX/CSV files.", "error");
        return;
      }
      const dedup = deduplicateRecords(parsed);
      const batch = dedup.unique.slice(0, 300);

      // Enrich ISSNs against ScholarBase's Journal table AND backfill DOI
      // metadata (OA PDF links, OpenAlex IDs, abstracts) from OpenAlex in parallel
      const tierMap = new Map<number, JournalTierBadge>();
      const doiMap = new Map<string, PaperCandidate>();

      const uniqueDois = Array.from(
        new Set(batch.map((r) => r.doi).filter((d): d is string => Boolean(d))),
      ).slice(0, 200);

      const [tagRes, doiRes] = await Promise.all([
        fetch("/api/synth/tag-journals", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            items: batch.map((r, idx) => ({ index: idx, issn: r.journalIssn })),
          }),
        }),
        uniqueDois.length > 0
          ? fetch("/api/synth/enrich-dois", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ dois: uniqueDois }),
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (tagRes.ok) {
        const tagJson = (await tagRes.json()) as {
          matches?: Record<string, JournalTierBadge>;
        };
        for (const [k, badge] of Object.entries(tagJson.matches ?? {})) {
          tierMap.set(Number(k), badge);
        }
      }

      if (doiRes && doiRes.ok) {
        const doiJson = (await doiRes.json()) as {
          enriched?: Record<string, PaperCandidate>;
        };
        for (const [doi, candidate] of Object.entries(doiJson.enriched ?? {})) {
          doiMap.set(doi.toLowerCase(), candidate);
        }
      }

      const res = await importPapersToProjectAction({
        projectId,
        sourceDatabase: "SCOPUS_IMPORT",
        addedVia: "IMPORT",
        queryString: `File import (${Array.from(files)
          .map((f) => f.name)
          .join(", ")})`,
        totalHits: parsed.length,
        candidates: batch.map((r, idx) => {
          const oa = r.doi ? doiMap.get(r.doi.toLowerCase()) : undefined;
          const badge = tierMap.get(idx) ?? oa?.journalTier ?? null;
          return {
            openAlexId: oa?.openAlexId ?? null,
            doi: r.doi,
            title: r.title,
            authors: r.authors.length > 0 ? r.authors : oa?.authors ?? [],
            publicationYear: r.publicationYear ?? oa?.publicationYear ?? null,
            abstract: r.abstract || oa?.abstract || null,
            journalName: badge?.journalTitle || r.journalName || oa?.journalName || null,
            journalIssn: r.journalIssn || oa?.journalIssn || null,
            oaPdfUrl: oa?.oaPdfUrl ?? null,
            landingUrl: r.landingUrl || oa?.landingUrl || null,
            citationCount: oa?.citationCount ?? 0,
            referencedCount: oa?.referencedCount ?? 0,
            referencedWorks: oa?.referencedWorks ?? [],
            journalTier: badge
              ? {
                  journalId: badge.journalId,
                  abdcRanking: badge.abdcRanking,
                  scopusQuartile: badge.scopusQuartile,
                  wosIndex: badge.wosIndex,
                  jcrImpactFactor: badge.jcrImpactFactor,
                }
              : null,
          };
        }),
      });

      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      toast(
        `Imported ${res.data.importedCount} records (${res.data.duplicatesSkipped + dedup.duplicatesSkipped} duplicates logged).`,
        "success",
      );
      await onImported();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Concept Builder + Multi-Database Syntax */}
      <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900/85">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-950 sm:text-base dark:text-white">
            1. PRISMA-S Query Builder ({fw})
          </h2>
          <div className="flex flex-wrap gap-1">
            {(["OPENALEX", "SCOPUS", "WOS", "PUBMED", "IEEE"] as SearchDatabaseTarget[]).map(
              (db) => (
                <button
                  key={db}
                  type="button"
                  onClick={() => updateDraft("activeDbView", db)}
                  className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                    activeDbView === db
                      ? "bg-slate-900 text-white dark:bg-sky-600"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  } sm:text-sm`}
                >
                  {db}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {blocks.map((block) => (
            <div
              key={block.id}
              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 sm:text-sm">
                {block.role}
              </div>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {block.terms.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-800 dark:text-sky-200 sm:text-sm"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft(
                          "blocks",
                          blocks.map((b) =>
                            b.id === block.id
                              ? { ...b, terms: b.terms.filter((x) => x !== t) }
                              : b,
                          ),
                        )
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={termDrafts[block.id] ?? ""}
                  onChange={(e) =>
                    updateDraft("termDrafts", { ...termDrafts, [block.id]: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isComposing(e)) {
                      e.preventDefault();
                      addTerm(block.id);
                    }
                  }}
                  placeholder="Add keyword/synonym..."
                  className="sb-input py-1.5! text-sm!"
                />
                <button
                  type="button"
                  onClick={() => addTerm(block.id)}
                  className="rounded-xl bg-slate-900 px-2.5 text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950 sm:text-sm">
          <span className="font-semibold text-slate-500">{activeDbView} Syntax: </span>
          <code className="wrap-break-word text-slate-800 dark:text-slate-200">
            {compiledAll[activeDbView] || "Add terms above or type a custom query below."}
          </code>
        </div>

        {/* Search Controls + Journal Quality Filters */}
        <div className="mt-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={rawQuery}
              onChange={(e) => updateDraft("rawQuery", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !isComposing(e)) {
                  e.preventDefault();
                  void runSearch(1);
                }
              }}
              placeholder={
                compiledAll.OPENALEX ||
                'Or enter direct search (e.g., "ESG disclosure" AND "cost of capital")'
              }
              className="sb-input flex-1"
            />
            <button
              type="button"
              onClick={() => void runSearch(1)}
              disabled={searching}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Search OpenAlex
            </button>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <ListFilterBar
              spec={JOURNAL_FILTER_SPEC}
              values={journalFilters}
              onToggle={(key, value) =>
                updateDraft("journalFilters", toggleSynthJournalFilter(journalFilters, key, value))
              }
              onClearAll={() => updateDraft("journalFilters", {})}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-500 sm:text-sm">Years:</span>
                <input
                  type="number"
                  value={yearFrom}
                  onChange={(e) => updateDraft("yearFrom", e.target.value)}
                  aria-label="From Year"
                  placeholder="From"
                  className="sb-input w-24! py-1.5! text-sm!"
                />
                <span className="text-xs text-slate-400 sm:text-sm">–</span>
                <input
                  type="number"
                  value={yearTo}
                  onChange={(e) => updateDraft("yearTo", e.target.value)}
                  aria-label="To Year"
                  placeholder="To"
                  className="sb-input w-24! py-1.5! text-sm!"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 sm:text-sm">
                <input
                  type="checkbox"
                  checked={openAccessOnly}
                  onChange={(e) => updateDraft("openAccessOnly", e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                OpenAlex OA with full text
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Results Import Bar */}
      {results.length > 0 && (() => {
        const startItem = (currentPage - 1) * SEARCH_PAGE_SIZE + 1;
        const endItem = startItem + results.length - 1;
        const totalBrowsablePages = Math.min(
          MAX_SEARCH_PAGES,
          Math.max(1, Math.ceil(totalHits / SEARCH_PAGE_SIZE)),
        );
        const hasNextPage =
          currentPage < totalBrowsablePages && results.length === SEARCH_PAGE_SIZE;

        return (
        <div className="space-y-3 rounded-3xl border border-slate-200/80 bg-white/90 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900/85">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 sm:text-sm">
              Showing {startItem.toLocaleString()}–{endItem.toLocaleString()} of{" "}
              {totalHits.toLocaleString()} OpenAlex hits ·{" "}
              <span className="text-sky-600">{selectedIds.size} selected</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    newResultIds.length > 0 && selectedIds.size === newResultIds.length
                      ? new Set()
                      : new Set(newResultIds),
                  )
                }
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200 sm:text-sm"
              >
                {newResultIds.length > 0 && selectedIds.size === newResultIds.length
                  ? "Deselect All"
                  : "Select All"}
              </button>
              <button
                type="button"
                onClick={importSelected}
                disabled={importing}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 sm:text-sm"
              >
                {importing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Database className="h-3.5 w-3.5" />
                )}
                Add {selectedIds.size} to Screening Queue
              </button>
            </div>
          </div>

          <div className="max-h-115 space-y-2.5 overflow-y-auto pr-1">
            {results.map((paper) => {
              const alreadyImported =
                (paper.openAlexId ? existingOpenAlexIds.has(paper.openAlexId) : false) ||
                (paper.doi ? existingDois.has(paper.doi.toLowerCase()) : false);
              const checked = alreadyImported || selectedIds.has(paper.tempId);
              return (
                <div
                  key={paper.tempId}
                  onClick={() => {
                    if (alreadyImported) return;
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(paper.tempId)) next.delete(paper.tempId);
                      else next.add(paper.tempId);
                      return next;
                    });
                  }}
                  className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                    checked
                      ? "border-sky-500 bg-sky-500/5"
                      : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 text-sky-600">
                      {checked ? (
                        <CheckSquare className="h-4 w-4" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
                        <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                          {paper.title}
                        </p>
                        <JournalTierBadges
                          abdcRanking={paper.journalTier?.abdcRanking}
                          scopusQuartile={paper.journalTier?.scopusQuartile}
                          scopusIndexStatus={paper.journalTier?.scopusIndexStatus}
                          sjrQuartile={paper.journalTier?.sjrQuartile}
                          jcrQuartile={paper.journalTier?.jcrQuartile}
                          wosIndex={paper.journalTier?.wosIndex}
                          jcrImpactFactor={paper.journalTier?.jcrImpactFactor}
                          openAccess={paper.journalTier?.openAccess}
                          openAlexDoajListed={paper.journalTier?.openAlexDoajListed}
                          compact
                        />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                        {paper.authors.slice(0, 3).join(", ") || "Unknown authors"}
                        {paper.publicationYear ? ` · ${paper.publicationYear}` : ""}
                        {paper.journalName ? ` · ${paper.journalName}` : ""} · Citations:{" "}
                        {paper.citationCount}
                        {paper.oaPdfUrl ? " · Legal OA PDF" : ""}
                      </p>
                      {alreadyImported && (
                        <span className="inline-flex rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          Already in screening queue
                        </span>
                      )}
                      {paper.abstract && (
                        <p className="line-clamp-2 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                          {paper.abstract}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* OpenAlex Pagination Footer */}
          <div className="flex flex-col gap-2 border-t border-slate-200/80 pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Page {currentPage} of {totalBrowsablePages}
              {totalHits > SEARCH_PAGE_SIZE * MAX_SEARCH_PAGES
                ? " (capped at 2,000 browsable OpenAlex results — add terms or filters to narrow)"
                : ""}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={searching || currentPage <= 1}
                onClick={() => void runSearch(currentPage - 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous 40
              </button>
              <button
                type="button"
                disabled={searching || !hasNextPage}
                onClick={() => void runSearch(currentPage + 1)}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                {searching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    Next 40
                    <ChevronRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Multi-Database RIS / BIB / CSV Import */}
      <div className="grid gap-4 lg:grid-cols-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".ris,.bib,.csv,.txt"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFileImport(e.target.files);
            e.currentTarget.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
          className="flex w-full cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-300 bg-white/75 px-4 py-6 text-center transition hover:border-sky-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900/75"
        >
          <UploadCloud className="h-7 w-7 text-sky-600" />
          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
            Import Scopus / WoS / PubMed Exports (.ris, .bib, .csv)
          </p>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Auto-deduplicates against papers already in this review and logs PRISMA duplicate counts.
          </p>
        </button>

        {/* PRISMA-S Audit Log */}
        <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-4 dark:border-slate-800 dark:bg-slate-900/85">
          <div className="mb-2.5 flex items-center gap-2">
            <History className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              PRISMA-S Search Audit Log ({searchLogs.length})
            </h3>
          </div>
          {searchLogs.length === 0 ? (
            <p className="text-xs text-slate-500 sm:text-sm">
              Every OpenAlex import or file upload records an immutable query &amp; timestamp here.
            </p>
          ) : (
            <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
              {searchLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950 sm:text-sm"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                    <span>{log.sourceDatabase}</span>
                    <span>
                      +{log.importedCount} added · {log.duplicatesSkipped} dedup
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 sm:text-sm">
                    {new Date(log.executedAt).toISOString().slice(0, 10)} — {log.queryString}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
