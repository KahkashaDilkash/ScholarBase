"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { importPapersToProjectAction } from "@/app/actions/synth";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/hooks/useUser";
import { isComposing } from "@/lib/keyboard";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import type { FilterValues } from "@/lib/list-filters/types";
import { compileAllDatabaseQueries } from "@/lib/synth/boolean";
import { FRAMEWORK_ROLES } from "@/lib/synth/constants";
import {
  appendJournalFiltersToSearchParams,
  matchesJournalFilterSpec,
  toggleSynthJournalFilter,
} from "@/lib/synth/filters";
import {
  getCandidateExternalUrl,
  toImportCandidatePayload,
} from "@/lib/synth/paper-seo";
import { deduplicateRecords, parseBibliographicFile } from "@/lib/synth/parsers";
import type {
  ConceptBlock,
  JournalTierBadge,
  ParsedBibRecord,
  PaperCandidate,
  SearchDatabaseTarget,
  SynthFramework,
} from "@/lib/synth/types";
import { JournalTierBadges } from "./JournalTierBadges";
import {
  exportCitationsBibtex,
  exportCitationsRis,
  exportTaggedTriageXlsx,
} from "./clientExports";

type TaggedBibRecord = ParsedBibRecord & {
  journalTier: JournalTierBadge | null;
};

const DB_LABELS: Record<SearchDatabaseTarget, string> = {
  OPENALEX: "OpenAlex",
  SCOPUS: "Scopus",
  WOS: "Web of Science",
  PUBMED: "PubMed",
  IEEE: "IEEE Xplore",
};

/** Starter synonyms per concept role so a fresh framework is not empty. */
const SEED_TERMS: Record<string, string[]> = {
  "Population / Context": ["emerging markets", "SMEs"],
  "Intervention / Exposure": ["ESG disclosure", "green finance"],
  Comparator: ["conventional reporting"],
  Outcome: ["firm performance", "cost of capital"],
};

function buildConceptBlocks(
  framework: SynthFramework,
  previous: ConceptBlock[] = [],
): ConceptBlock[] {
  return FRAMEWORK_ROLES[framework].map((role, idx) => ({
    id: `${framework}-${idx}`,
    role,
    terms: previous[idx]?.terms ?? SEED_TERMS[role] ?? [],
  }));
}

const SAMPLE_RIS = `TY  - JOUR
TI  - Green finance and firm performance in emerging markets
AU  - Chen, Wei
AU  - Rao, Priya
PY  - 2023
JO  - Journal of Sustainable Finance
AB  - We examine how green finance affects SME performance across 12 emerging economies.
ER  -

TY  - JOUR
TI  - ESG disclosure and the cost of capital: evidence from SMEs
AU  - Mensah, Kofi
PY  - 2022
JO  - Accounting & Finance Review
AB  - Using a difference-in-differences design, we show ESG disclosure lowers the cost of capital.
ER  -
`;

export function FreeToolsSuite({
  initialJournal = null,
  projects = [],
}: {
  initialJournal?: { id: string; title: string } | null;
  projects?: Array<{ id: string; title: string }>;
} = {}) {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useUser();
  const { openAuthModal } = useAuthModal();
  const [activeTool, setActiveTool] = useState<"tagger" | "boolean">("boolean");
  const [scopedJournal, setScopedJournal] = useState<{
    id: string;
    title: string;
  } | null>(initialJournal);
  const [targetProjectId, setTargetProjectId] = useState<string>(
    projects[0]?.id ?? "__new__",
  );
  const [importingPaperId, setImportingPaperId] = useState<string | null>(null);

  // --- Tool 1: RIS/BIB/CSV Journal-Tier Tagger & Deduplicator ---
  const [records, setRecords] = useState<TaggedBibRecord[]>([]);
  const [duplicatesSkipped, setDuplicatesSkipped] = useState(0);
  const [tagging, setTagging] = useState(false);
  const [taggerFilters, setTaggerFilters] = useState<FilterValues>({});
  const taggerFileInputRef = useRef<HTMLInputElement | null>(null);

  // --- Tool 2: PRISMA-S Boolean Query Builder & OpenAlex Live Preview ---
  const [framework, setFramework] = useState<SynthFramework>("PICO");
  const [blocks, setBlocks] = useState<ConceptBlock[]>(() =>
    buildConceptBlocks("PICO"),
  );
  const [newTermInputs, setNewTermInputs] = useState<Record<string, string>>({});
  const [copiedDb, setCopiedDb] = useState<SearchDatabaseTarget | null>(null);
  const [previewJournalFilters, setPreviewJournalFilters] = useState<FilterValues>({});
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewHasRun, setPreviewHasRun] = useState(false);
  const [previewResults, setPreviewResults] = useState<PaperCandidate[]>([]);
  const [pasteText, setPasteText] = useState("");

  const compiledQueries = useMemo(() => compileAllDatabaseQueries(blocks), [blocks]);

  const processParsedRecords = async (parsedAll: ParsedBibRecord[]) => {
    if (parsedAll.length === 0) {
      toast("No valid RIS, BibTeX, or CSV citations found in the provided text.", "error");
      return;
    }
    setTagging(true);
    try {
      const dedup = deduplicateRecords(parsedAll);
      setDuplicatesSkipped(dedup.duplicatesSkipped);

      // Batch match ISSNs against ScholarBase's Journal table in chunks of 400
      const badgesByIdx = new Map<number, JournalTierBadge>();
      for (let start = 0; start < dedup.unique.length; start += 400) {
        const slice = dedup.unique.slice(start, start + 400);
        const res = await fetch("/api/synth/tag-journals", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            items: slice.map((item, offset) => ({
              index: start + offset,
              issn: item.journalIssn,
            })),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { matches?: Record<string, JournalTierBadge> };
          for (const [k, badge] of Object.entries(data.matches ?? {})) {
            badgesByIdx.set(Number(k), badge);
          }
        }
      }

      const tagged: TaggedBibRecord[] = dedup.unique.map((r, idx) => ({
        ...r,
        journalTier: badgesByIdx.get(idx) ?? null,
      }));
      setRecords(tagged);
      toast(
        `Parsed ${parsedAll.length} records: ${tagged.length} unique (${dedup.duplicatesSkipped} duplicates removed).`,
        "success",
      );
    } catch {
      toast("Failed to parse bibliographic export.", "error");
    } finally {
      setTagging(false);
    }
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const parsedAll: ParsedBibRecord[] = [];
    for (const file of Array.from(files)) {
      const text = await file.text();
      parsedAll.push(...parseBibliographicFile(file.name, text));
    }
    await processParsedRecords(parsedAll);
  };

  const handlePasteImport = async (text: string) => {
    if (!text.trim()) return;
    await processParsedRecords(parseBibliographicFile("pasted", text));
    if (text === pasteText) setPasteText("");
  };

  const filteredRecords = useMemo(() => {
    return records.filter((r) => matchesJournalFilterSpec(r.journalTier, taggerFilters));
  }, [records, taggerFilters]);

  const rankedCount = useMemo(
    () => records.filter((r) => r.journalTier !== null).length,
    [records],
  );

  const handleFrameworkChange = (next: SynthFramework) => {
    setFramework(next);
    setBlocks((prev) => buildConceptBlocks(next, prev));
  };

  const addTermToBlock = (blockId: string) => {
    const raw = (newTermInputs[blockId] ?? "").trim();
    if (!raw) return;
    setBlocks((prev) =>
      prev.map((b) =>
        b.id === blockId && !b.terms.includes(raw)
          ? { ...b, terms: [...b.terms, raw] }
          : b,
      ),
    );
    setNewTermInputs((prev) => ({ ...prev, [blockId]: "" }));
  };

  const removeTerm = (blockId: string, term: string) => {
    setBlocks((prev) =>
      prev.map((b) =>
        b.id === blockId ? { ...b, terms: b.terms.filter((t) => t !== term) } : b,
      ),
    );
  };

  useEffect(() => {
    if (!initialJournal) return;
    const controller = new AbortController();
    setPreviewLoading(true);
    const params = new URLSearchParams({
      journalId: initialJournal.id,
      perPage: "10",
    });
    fetch(`/api/synth/search?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ results?: PaperCandidate[] }>) : null))
      .then((data) => {
        if (data?.results) setPreviewResults(data.results);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false);
      });

    return () => controller.abort();
  }, [initialJournal]);

  const runLivePreview = async (filtersOverride?: FilterValues) => {
    const filters = filtersOverride ?? previewJournalFilters;
    const q = compiledQueries.OPENALEX;
    if (!q && !scopedJournal) {
      toast("Add at least one search term first.", "error");
      return;
    }
    setPreviewLoading(true);
    try {
      const params = new URLSearchParams({ q, perPage: "10" });
      if (scopedJournal) params.set("journalId", scopedJournal.id);
      appendJournalFiltersToSearchParams(params, filters);
      const res = await fetch(`/api/synth/search?${params.toString()}`);
      const data = (await res.json()) as { results?: PaperCandidate[]; error?: string };
      if (!res.ok) {
        toast(data.error || "Search preview failed.", "error");
        return;
      }
      setPreviewResults(data.results ?? []);
      setPreviewHasRun(true);
    } catch {
      toast("Network error while previewing OpenAlex.", "error");
    } finally {
      setPreviewLoading(false);
    }
  };

  const activePreviewFilterCount = Object.values(previewJournalFilters).reduce(
    (total, values) => total + (Array.isArray(values) ? values.length : 0),
    0,
  );

  const handleAnalyzePaper = async (paper: PaperCandidate) => {
    if (!user) {
      openAuthModal("/synth");
      return;
    }

    if (!targetProjectId || targetProjectId === "__new__") {
      window.dispatchEvent(
        new CustomEvent("scholarsynth:open-create", { detail: { candidate: paper } }),
      );
      document
        .getElementById("synth-workspace-top")
        ?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    setImportingPaperId(paper.tempId);
    try {
      const res = await importPapersToProjectAction({
        projectId: targetProjectId,
        sourceDatabase: "OPENALEX",
        addedVia: "SEARCH",
        queryString:
          compiledQueries.OPENALEX ||
          (scopedJournal ? `Journal: ${scopedJournal.title}` : paper.title),
        totalHits: previewResults.length,
        candidates: [toImportCandidatePayload(paper)],
      });
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      toast(
        res.data.importedCount > 0
          ? "Paper added to your review workspace."
          : "Paper already in your review workspace — opening workspace.",
        "success",
      );
      router.push(`/synth/${targetProjectId}`);
    } finally {
      setImportingPaperId(null);
    }
  };

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white/85 p-4 shadow-sm backdrop-blur-md sm:p-6 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 sm:text-sm">
            <Sparkles className="h-3.5 w-3.5" />
            Free Public Toolkit · No Login Required
          </span>
          <h2 className="mt-2 text-lg font-bold text-slate-950 sm:text-xl dark:text-slate-50">
            Instant PRISMA Prep Tools
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setActiveTool("boolean")}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTool === "boolean"
                ? "bg-white text-slate-950 shadow-sm dark:bg-slate-950 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            }`}
          >
            Boolean Query Translator
          </button>
          <button
            type="button"
            onClick={() => setActiveTool("tagger")}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTool === "tagger"
                ? "bg-white text-slate-950 shadow-sm dark:bg-slate-950 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            }`}
          >
            .RIS / .BIB Tier Tagger
          </button>
        </div>
      </div>

      {activeTool === "tagger" ? (
        <div className="space-y-4">
          <input
            ref={taggerFileInputRef}
            type="file"
            accept=".ris,.bib,.csv,.txt"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFileUpload(e.target.files);
              e.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => taggerFileInputRef.current?.click()}
            disabled={tagging}
            className="flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-7 text-center transition hover:border-sky-500 hover:bg-sky-50/40 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/50 dark:hover:border-sky-500 dark:hover:bg-sky-950/30"
          >
            {tagging ? (
              <Loader2 className="h-8 w-8 animate-spin text-sky-600" />
            ) : (
              <UploadCloud className="h-8 w-8 text-sky-600 dark:text-sky-400" />
            )}
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600 sm:text-sm">
              Choose Files
            </span>
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Drop Scopus, Web of Science, PubMed, or Google Scholar exports
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
              Supports multiple <code>.ris</code>, <code>.bib</code>, <code>.csv</code>, or{" "}
              <code>.txt</code> files · Deduplicates &amp; tags ABDC A*/A, Scopus Q1–Q4 &amp; WoS in seconds
            </p>
          </button>

          <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
            <label
              htmlFor="tagger-paste"
              className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm"
            >
              Or paste RIS / BibTeX text
            </label>
            <textarea
              id="tagger-paste"
              rows={3}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste a .ris / .bib export here..."
              className="sb-textarea text-sm"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handlePasteImport(pasteText)}
                disabled={tagging || !pasteText.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
              >
                {tagging ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Tag Pasted Citations
              </button>
              <button
                type="button"
                onClick={() => handlePasteImport(SAMPLE_RIS)}
                disabled={tagging}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
              >
                Try Sample .RIS
              </button>
            </div>
          </div>

          {records.length > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-xs font-medium text-slate-500 sm:text-sm">Unique Records</div>
                  <div className="text-xl font-bold text-slate-950 dark:text-white">{records.length}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-xs font-medium text-slate-500 sm:text-sm">Duplicates Removed</div>
                  <div className="text-xl font-bold text-amber-600">{duplicatesSkipped}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-xs font-medium text-slate-500 sm:text-sm">Ranked Journals</div>
                  <div className="text-xl font-bold text-emerald-600">{rankedCount}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-xs font-medium text-slate-500 sm:text-sm">Filtered View</div>
                  <div className="text-xl font-bold text-sky-600">{filteredRecords.length}</div>
                </div>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <ListFilterBar
                  spec={JOURNAL_FILTER_SPEC}
                  values={taggerFilters}
                  onToggle={(key, value) =>
                    setTaggerFilters((prev) => toggleSynthJournalFilter(prev, key, value))
                  }
                  onClearAll={() => setTaggerFilters({})}
                  className="min-w-0 lg:flex-1"
                />

                <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      exportTaggedTriageXlsx(
                        filteredRecords.map((r) => ({
                          ...r,
                          abdcRanking: r.journalTier?.abdcRanking,
                          scopusQuartile: r.journalTier?.scopusQuartile,
                          wosIndex: r.journalTier?.wosIndex,
                          jcrImpactFactor: r.journalTier?.jcrImpactFactor,
                        })),
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 lg:flex-initial sm:text-sm"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Export .xlsx
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportCitationsRis(
                        filteredRecords.map((r) => ({
                          ...r,
                          abdcRanking: r.journalTier?.abdcRanking,
                          scopusQuartile: r.journalTier?.scopusQuartile,
                          wosIndex: r.journalTier?.wosIndex,
                        })),
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 lg:flex-initial dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .RIS
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportCitationsBibtex(
                        filteredRecords.map((r) => ({
                          ...r,
                          abdcRanking: r.journalTier?.abdcRanking,
                          scopusQuartile: r.journalTier?.scopusQuartile,
                          wosIndex: r.journalTier?.wosIndex,
                        })),
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 lg:flex-initial dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .BIB
                  </button>
                </div>
              </div>

              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {filteredRecords.slice(0, 60).map((rec, idx) => (
                  <div
                    key={`${rec.title}-${idx}`}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {rec.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                          {rec.authors.slice(0, 3).join(", ") || "Unknown authors"}
                          {rec.publicationYear ? ` · ${rec.publicationYear}` : ""}
                          {rec.journalName ? ` · ${rec.journalName}` : ""}
                        </p>
                      </div>
                      <JournalTierBadges
                        abdcRanking={rec.journalTier?.abdcRanking}
                        scopusQuartile={rec.journalTier?.scopusQuartile}
                        scopusIndexStatus={rec.journalTier?.scopusIndexStatus}
                        sjrQuartile={rec.journalTier?.sjrQuartile}
                        jcrQuartile={rec.journalTier?.jcrQuartile}
                        wosIndex={rec.journalTier?.wosIndex}
                        jcrImpactFactor={rec.journalTier?.jcrImpactFactor}
                        openAccess={rec.journalTier?.openAccess}
                        openAlexDoajListed={rec.journalTier?.openAlexDoajListed}
                      />
                    </div>
                  </div>
                ))}
                {filteredRecords.length > 60 && (
                  <p className="py-2 text-center text-xs text-slate-500 sm:text-sm">
                    Showing 60 of {filteredRecords.length} records. Export .xlsx / .ris for the complete tagged dataset.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-600 dark:text-slate-400 sm:text-sm">
              Framework:
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(["PICO", "SPIDER", "PCC", "CUSTOM"] as SynthFramework[]).map((fw) => (
                <button
                  key={fw}
                  type="button"
                  onClick={() => handleFrameworkChange(fw)}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition ${
                    framework === fw
                      ? "bg-slate-900 text-white dark:bg-sky-600"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  } sm:text-sm`}
                >
                  {fw}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {blocks.map((block) => (
              <div
                key={block.id}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 sm:text-sm">
                  {block.role}
                </div>
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {block.terms.map((term) => (
                    <span
                      key={term}
                      className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-800 dark:text-sky-200 sm:text-sm"
                    >
                      {term}
                      <button
                        type="button"
                        onClick={() => removeTerm(block.id, term)}
                        aria-label={`Remove ${term}`}
                        className="rounded-full p-0.5 hover:bg-sky-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newTermInputs[block.id] ?? ""}
                    onChange={(e) =>
                      setNewTermInputs((prev) => ({
                        ...prev,
                        [block.id]: e.target.value,
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isComposing(e)) {
                        e.preventDefault();
                        addTermToBlock(block.id);
                      }
                    }}
                    placeholder="Add synonym & press Enter..."
                    className="sb-input py-1.5! text-sm!"
                  />
                  <button
                    type="button"
                    onClick={() => addTermToBlock(block.id)}
                    className="shrink-0 rounded-xl bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white dark:bg-sky-600 sm:text-sm"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(Object.keys(DB_LABELS) as SearchDatabaseTarget[]).map((db) => (
              <div
                key={db}
                className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 sm:text-sm">
                    {DB_LABELS[db]}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(compiledQueries[db]);
                      setCopiedDb(db);
                      setTimeout(() => setCopiedDb(null), 1500);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold text-sky-700 hover:bg-sky-500/10 dark:text-sky-300 sm:text-sm"
                  >
                    {copiedDb === db ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedDb === db ? "Copied" : "Copy"}
                  </button>
                </div>
                <code className="block wrap-break-word text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
                  {compiledQueries[db] || "Add terms above to compile syntax."}
                </code>
              </div>
            ))}
          </div>

          {/* Live OpenAlex + Journal Finder Quality Filter Preview */}
          <div className="space-y-3 rounded-2xl border border-sky-500/20 bg-sky-500/5 p-3.5">
            {scopedJournal && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-white/80 px-3 py-2 text-xs dark:bg-slate-950/70 sm:text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Showing OpenAlex results from{" "}
                  <strong className="text-slate-950 dark:text-white">
                    {scopedJournal.title}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setScopedJournal(null)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear journal filter
                </button>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <ListFilterBar
                spec={JOURNAL_FILTER_SPEC}
                values={previewJournalFilters}
                onToggle={(key, value) =>
                  setPreviewJournalFilters((prev) => toggleSynthJournalFilter(prev, key, value))
                }
                onClearAll={() => setPreviewJournalFilters({})}
                className="min-w-0"
              />

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent("scholarsynth:open-create"));
                    document
                      .getElementById("synth-workspace-top")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800 sm:text-sm"
                >
                  Create Review Project
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => runLivePreview()}
                  disabled={previewLoading}
                  className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
                >
                  {previewLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  Preview OpenAlex Hits
                </button>
              </div>
            </div>
          </div>

          {previewHasRun && previewResults.length === 0 && !previewLoading && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center dark:border-slate-700 dark:bg-slate-950/60">
              <Search className="mx-auto h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                No OpenAlex records matched
                {activePreviewFilterCount > 0
                  ? ` all ${activePreviewFilterCount} active journal filter${activePreviewFilterCount === 1 ? "" : "s"}`
                  : " your query"}
                .
              </p>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                Try removing a filter or broadening your search terms.
              </p>
              {activePreviewFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewJournalFilters({});
                    void runLivePreview({});
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear Filters &amp; Retry
                </button>
              )}
            </div>
          )}

          {previewResults.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950/60">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
                  {previewResults.length} OpenAlex papers — click a title to open the record, or send any paper into a review workspace to screen &amp; extract:
                </span>
                {projects.length > 0 && (
                  <div className="flex min-w-0 w-full items-center gap-2 sm:w-auto sm:shrink-0">
                    <span className="text-xs font-semibold text-slate-500 sm:text-sm">Target:</span>
                    <Select
                      value={targetProjectId}
                      onChange={(e) => setTargetProjectId(e.target.value)}
                      aria-label="Target Scholar Synth Review Project"
                      containerClassName="min-w-0 flex-1 sm:w-56 sm:flex-none"
                      className="!py-1.5 !text-sm"
                    >
                      {projects.map((proj) => (
                        <option key={proj.id} value={proj.id}>
                          {proj.title}
                        </option>
                      ))}
                      <option value="__new__">+ New Review Project</option>
                    </Select>
                  </div>
                )}
              </div>

              {previewResults.map((p) => {
                const externalUrl = getCandidateExternalUrl(p);
                const sending = importingPaperId === p.tempId;
                return (
                  <article
                    key={p.tempId}
                    className="rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-sky-500/40 dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold leading-snug text-slate-950 sm:text-base dark:text-slate-100">
                            {externalUrl ? (
                              <SafeExternalLink
                                url={externalUrl}
                                className="inline-flex items-baseline gap-1 hover:text-sky-700 hover:underline dark:hover:text-sky-400"
                              >
                                <span>{p.title}</span>
                                <ExternalLink className="h-3.5 w-3.5 shrink-0 translate-y-0.5 text-slate-400" />
                              </SafeExternalLink>
                            ) : (
                              p.title
                            )}
                          </h3>
                          <p className="mt-1 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
                            {p.authors.slice(0, 3).join(", ") || "Authors indexed via OpenAlex"}
                            {p.publicationYear ? ` · ${p.publicationYear}` : ""}
                            {p.journalName ? ` · ${p.journalName}` : ""} · Citations:{" "}
                            {p.citationCount.toLocaleString()}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <JournalTierBadges
                            abdcRanking={p.journalTier?.abdcRanking}
                            scopusQuartile={p.journalTier?.scopusQuartile}
                            scopusIndexStatus={p.journalTier?.scopusIndexStatus}
                            sjrQuartile={p.journalTier?.sjrQuartile}
                            jcrQuartile={p.journalTier?.jcrQuartile}
                            wosIndex={p.journalTier?.wosIndex}
                            jcrImpactFactor={p.journalTier?.jcrImpactFactor}
                            openAccess={p.journalTier?.openAccess}
                            openAlexDoajListed={p.journalTier?.openAlexDoajListed}
                          />
                        </div>
                      </div>

                      {p.abstract && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                          {p.abstract}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                          {p.oaPdfUrl && (
                            <SafeExternalLink
                              url={p.oaPdfUrl}
                              className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Legal OA PDF
                            </SafeExternalLink>
                          )}
                          {externalUrl && (
                            <SafeExternalLink
                              url={externalUrl}
                              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                            >
                              Open Record
                              <ExternalLink className="h-3 w-3" />
                            </SafeExternalLink>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleAnalyzePaper(p)}
                          disabled={sending}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
                        >
                          {sending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {projects.length > 0 && targetProjectId !== "__new__"
                            ? "Add to Workspace"
                            : "Analyze in New Review"}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
