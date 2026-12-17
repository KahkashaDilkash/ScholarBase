"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitBranch,
  HelpCircle,
  Loader2,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { searchScholarsForPicker } from "@/app/actions/scholars";
import {
  importPapersToProjectAction,
  inviteCollaboratorAction,
  promoteAllPendingToIncludedAction,
  removeCollaboratorAction,
  revertScreeningDecisionAction,
  submitScreeningDecisionAction,
} from "@/app/actions/synth";
import { ScholarSuggestionDropdown } from "@/components/interactions/ScholarSuggestionDropdown";
import { Dialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { useScholarSearch } from "@/hooks/useScholarSearch";
import { MIN_SEARCH_LENGTH } from "@/lib/search-guard";
import { extractHighlightKeywords } from "@/lib/synth/boolean";
import { STANDARD_EXCLUSION_REASONS } from "@/lib/synth/constants";
import type { ConceptBlock, PaperCandidate } from "@/lib/synth/types";
import { JournalTierBadges } from "./JournalTierBadges";
import type {
  WorkspacePaperDTO,
  WorkspaceProjectDTO,
} from "./workspaceTypes";

type ScreenFilter = "TITLE_ABSTRACT" | "FULL_TEXT" | "MAYBE" | "CONFLICT" | "INCLUDED" | "EXCLUDED";

function HighlightedAbstract({
  text,
  keywords,
}: {
  text: string;
  keywords: string[];
}) {
  if (!keywords.length) return <>{text}</>;
  const escaped = keywords
    .slice(0, 12)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .filter(Boolean);
  if (!escaped.length) return <>{text}</>;
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark
            key={i}
            className="rounded bg-emerald-200/70 px-1 text-emerald-950 dark:bg-emerald-500/30 dark:text-emerald-100"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export function ScreeningTab({
  project,
  currentUserId,
  isOwner,
  cohensKappa,
  agreementPercent,
  onUpdated,
}: {
  project: WorkspaceProjectDTO;
  currentUserId: string;
  isOwner: boolean;
  cohensKappa: number | null;
  agreementPercent: number | null;
  onUpdated: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [filter, setFilter] = useState<ScreenFilter>("TITLE_ABSTRACT");
  const [sortMode, setSortMode] = useState<"default" | "tier" | "citations" | "oa" | "ai">("tier");
  const [aiScores, setAiScores] = useState<Record<string, number>>({});
  const [reranking, setReranking] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [promotingAll, setPromotingAll] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [undoStack, setUndoStack] = useState<
    Array<{
      reviewPaperId: string;
      previousStage: WorkspacePaperDTO["stage"];
      previousStatus: WorkspacePaperDTO["finalStatus"];
      previousReason: string | null;
      stageVotedAt: WorkspacePaperDTO["stage"];
    }>
  >([]);

  // Exclusion reason picker (starts unset so scholars never log a false default reason)
  const [showExcludePicker, setShowExcludePicker] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string>("");
  const [customReason, setCustomReason] = useState("");

  // Snowball Drawer
  const [snowballPaper, setSnowballPaper] = useState<WorkspacePaperDTO | null>(null);
  const [snowballDirection, setSnowballDirection] = useState<"backward" | "forward">("backward");
  const [snowballLoading, setSnowballLoading] = useState(false);
  const [snowballItems, setSnowballItems] = useState<PaperCandidate[]>([]);

  // Collaborator Drawer
  const [showCollab, setShowCollab] = useState(false);
  const [inviteId, setInviteId] = useState("");
  const [selectedScholar, setSelectedScholar] = useState<
    Awaited<ReturnType<typeof searchScholarsForPicker>>[number] | null
  >(null);
  const [inviting, setInviting] = useState(false);

  const scholarSearchTerm = useMemo(() => {
    if (selectedScholar) return "";
    return inviteId.replace(/^@/, "").trim();
  }, [inviteId, selectedScholar]);
  const {
    results: scholarResults,
    isSearching: scholarSearching,
    isError: scholarSearchError,
  } = useScholarSearch(scholarSearchTerm, 6);
  const filteredScholarSuggestions = useMemo(() => {
    const existingIds = new Set([
      project.userId,
      ...project.collaborators.map((c) => c.userId),
    ]);
    return scholarResults.filter((s) => !existingIds.has(s.id));
  }, [project.collaborators, project.userId, scholarResults]);

  const highlightKeywords = useMemo(() => {
    const blocks = Array.isArray(project.picoBlocks)
      ? (project.picoBlocks as ConceptBlock[])
      : [];
    const lastQuery = project.searchLogs[0]?.queryString;
    return extractHighlightKeywords(blocks, lastQuery);
  }, [project.picoBlocks, project.searchLogs]);

  const counts = useMemo(() => {
    const ta = project.papers.filter(
      (p) =>
        p.stage === "TITLE_ABSTRACT" &&
        (p.finalStatus === "PENDING" || p.finalStatus === "MAYBE"),
    ).length;
    const ft = project.papers.filter(
      (p) =>
        p.stage === "FULL_TEXT" &&
        (p.finalStatus === "PENDING" || p.finalStatus === "MAYBE"),
    ).length;
    const maybe = project.papers.filter(
      (p) =>
        p.finalStatus === "MAYBE" &&
        (p.stage === "TITLE_ABSTRACT" || p.stage === "FULL_TEXT"),
    ).length;
    const conflicts = project.papers.filter((p) => p.finalStatus === "CONFLICT").length;
    const included = project.papers.filter(
      (p) => p.stage === "INCLUDED" && p.finalStatus === "INCLUDED",
    ).length;
    const excluded = project.papers.filter((p) => p.finalStatus === "EXCLUDED").length;
    return { ta, ft, maybe, conflicts, included, excluded };
  }, [project.papers]);

  const queue = useMemo(() => {
    const filtered = project.papers.filter((p) => {
      if (filter === "TITLE_ABSTRACT") {
        return (
          p.stage === "TITLE_ABSTRACT" &&
          (p.finalStatus === "PENDING" || p.finalStatus === "MAYBE")
        );
      }
      if (filter === "FULL_TEXT") {
        return (
          p.stage === "FULL_TEXT" &&
          (p.finalStatus === "PENDING" || p.finalStatus === "MAYBE")
        );
      }
      if (filter === "MAYBE") {
        return (
          p.finalStatus === "MAYBE" &&
          (p.stage === "TITLE_ABSTRACT" || p.stage === "FULL_TEXT")
        );
      }
      if (filter === "CONFLICT") return p.finalStatus === "CONFLICT";
      if (filter === "INCLUDED") {
        return p.stage === "INCLUDED" && p.finalStatus === "INCLUDED";
      }
      return p.finalStatus === "EXCLUDED";
    });

    if (sortMode === "default") return filtered;

    const abdcScore = (abdc: WorkspacePaperDTO["work"]["abdcSnapshot"]) =>
      abdc === "A_STAR" ? 40 : abdc === "A" ? 30 : abdc === "B" ? 15 : abdc === "C" ? 5 : 0;
    const scopusScore = (q: WorkspacePaperDTO["work"]["scopusSnapshot"]) =>
      q === "Q1" ? 25 : q === "Q2" ? 15 : q === "Q3" ? 5 : 0;

    return filtered.toSorted((a, b) => {
      // Keep unscreened records ahead of deferred "Maybe" records in active queues.
      if (filter === "TITLE_ABSTRACT" || filter === "FULL_TEXT") {
        const maybeRankA = a.finalStatus === "MAYBE" ? 1 : 0;
        const maybeRankB = b.finalStatus === "MAYBE" ? 1 : 0;
        if (maybeRankA !== maybeRankB) return maybeRankA - maybeRankB;
      }
      if (sortMode === "ai") {
        const diff = (aiScores[b.id] ?? 0) - (aiScores[a.id] ?? 0);
        if (diff !== 0) return diff;
      }
      if (sortMode === "citations") {
        return b.work.citationCount - a.work.citationCount;
      }
      if (sortMode === "oa") {
        const oaDiff = Number(Boolean(b.work.oaPdfUrl)) - Number(Boolean(a.work.oaPdfUrl));
        if (oaDiff !== 0) return oaDiff;
        return b.work.citationCount - a.work.citationCount;
      }
      const tierA = abdcScore(a.work.abdcSnapshot) + scopusScore(a.work.scopusSnapshot);
      const tierB = abdcScore(b.work.abdcSnapshot) + scopusScore(b.work.scopusSnapshot);
      if (tierB !== tierA) return tierB - tierA;
      return b.work.citationCount - a.work.citationCount;
    });
  }, [project.papers, filter, sortMode, aiScores]);

  const safeIndex = Math.min(activeIndex, Math.max(0, queue.length - 1));
  const currentPaper = queue[safeIndex] ?? null;

  const existingWorkKeys = useMemo(() => {
    const oaIds = new Set<string>();
    const dois = new Set<string>();
    for (const p of project.papers) {
      if (p.work.openAlexId) oaIds.add(p.work.openAlexId);
      if (p.work.doi) dois.add(p.work.doi.toLowerCase());
    }
    return { oaIds, dois };
  }, [project.papers]);

  const castDecision = useCallback(
    async (
      decision: "INCLUDED" | "EXCLUDED" | "MAYBE",
      reasonTag?: string,
      resolveConflict = false,
    ) => {
      if (!currentPaper || submitting) return;
      setSubmitting(true);
      const snapshot = {
        reviewPaperId: currentPaper.id,
        previousStage: currentPaper.stage,
        previousStatus: currentPaper.finalStatus,
        previousReason: currentPaper.exclusionReason,
        stageVotedAt: currentPaper.stage,
      };
      try {
        const res = await submitScreeningDecisionAction({
          projectId: project.id,
          reviewPaperId: currentPaper.id,
          stage: currentPaper.stage,
          decision,
          reasonTag,
          notes: noteDraft.trim() || undefined,
          resolveConflict,
        });
        if (!res.success) {
          toast(res.error, "error");
          return;
        }
        setUndoStack((prev) => [...prev.slice(-9), snapshot]);
        setShowExcludePicker(false);
        setSelectedReason("");
        setCustomReason("");
        setNoteDraft("");
        await onUpdated();
        // MAYBE remains in the active queue by design, so move forward after
        // recording it. Include/Exclude remove or advance the current record
        // through the queue update and must keep the same index.
        if (decision === "MAYBE") {
          setActiveIndex((index) => Math.min(queue.length - 1, index + 1));
        }
      } finally {
        setSubmitting(false);
      }
    },
    [currentPaper, submitting, project.id, noteDraft, toast, onUpdated, queue.length],
  );

  const undoLastDecision = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last || submitting) return;
    setSubmitting(true);
    try {
      const res = await revertScreeningDecisionAction({
        projectId: project.id,
        ...last,
      });
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      setUndoStack((prev) => prev.slice(0, -1));
      toast("Reverted last screening decision.", "success");
      await onUpdated();
    } finally {
      setSubmitting(false);
    }
  }, [undoStack, submitting, project.id, toast, onUpdated]);

  const openSnowball = useCallback(
    async (paper: WorkspacePaperDTO, direction: "backward" | "forward" = "backward") => {
      if (!paper.work.openAlexId) {
        toast("Snowballing requires an OpenAlex Work ID on the paper.", "error");
        return;
      }
      setSnowballPaper(paper);
      setSnowballDirection(direction);
      setSnowballLoading(true);
      try {
        const res = await fetch(
          `/api/synth/snowball?openAlexId=${encodeURIComponent(paper.work.openAlexId)}&direction=${direction}`,
        );
        const data = (await res.json()) as {
          results?: PaperCandidate[];
          error?: string;
        };
        if (!res.ok) {
          toast(data.error || "Snowball lookup failed.", "error");
          setSnowballItems([]);
          return;
        }
        setSnowballItems(data.results ?? []);
      } finally {
        setSnowballLoading(false);
      }
    },
    [toast],
  );

  // Desktop keyboard triage shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A modal (snowball drawer, cell editor) owns the keyboard while open.
      if (document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      ) {
        return;
      }
      if (!currentPaper) return;

      const key = e.key.toLowerCase();
      if (key === "i") {
        e.preventDefault();
        void castDecision("INCLUDED");
      } else if (key === "e") {
        e.preventDefault();
        setShowExcludePicker(true);
      } else if (key === "m") {
        e.preventDefault();
        void castDecision("MAYBE");
      } else if (key === "j" || e.key === "ArrowRight") {
        e.preventDefault();
        setActiveIndex((i) => Math.min(queue.length - 1, i + 1));
      } else if (key === "k" || e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (key === "s" && currentPaper.work.openAlexId) {
        e.preventDefault();
        void openSnowball(currentPaper, "backward");
      } else if (key === "z" && undoStack.length > 0) {
        e.preventDefault();
        void undoLastDecision();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentPaper, queue.length, castDecision, openSnowball, undoLastDecision, undoStack.length]);

  const addSnowballCandidate = async (candidate: PaperCandidate) => {
    if (!snowballPaper) return;
    const res = await importPapersToProjectAction({
      projectId: project.id,
      sourceDatabase: "OPENALEX",
      addedVia:
        snowballDirection === "backward" ? "BACKWARD_SNOWBALL" : "FORWARD_SNOWBALL",
      seedPaperId: snowballPaper.id,
      queryString: `${snowballDirection} snowball from ${snowballPaper.work.title.slice(0, 80)}`,
      totalHits: 1,
      candidates: [
        {
          openAlexId: candidate.openAlexId,
          doi: candidate.doi,
          title: candidate.title,
          authors: candidate.authors,
          publicationYear: candidate.publicationYear,
          abstract: candidate.abstract,
          journalName: candidate.journalName,
          journalIssn: candidate.journalIssn,
          oaPdfUrl: candidate.oaPdfUrl,
          landingUrl: candidate.landingUrl,
          citationCount: candidate.citationCount,
          referencedCount: candidate.referencedCount,
          referencedWorks: candidate.referencedWorks,
          journalTier: candidate.journalTier
            ? {
                journalId: candidate.journalTier.journalId,
                abdcRanking: candidate.journalTier.abdcRanking,
                scopusQuartile: candidate.journalTier.scopusQuartile,
                wosIndex: candidate.journalTier.wosIndex,
                jcrImpactFactor: candidate.journalTier.jcrImpactFactor,
              }
            : null,
        },
      ],
    });
    if (!res.success) {
      toast(res.error, "error");
      return;
    }
    toast("Added snowballed paper to screening queue.", "success");
    await onUpdated();
  };

  const runAiRerank = async () => {
    setReranking(true);
    try {
      const res = await fetch("/api/synth/rerank", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: project.id }),
      });
      const data = (await res.json()) as {
        scores?: Record<string, number>;
        positiveSeeds?: number;
        error?: string;
      };
      if (!res.ok || !data.scores) {
        toast(data.error || "AI relevance ranking failed.", "error");
        return;
      }
      setAiScores(data.scores);
      setSortMode("ai");
      setActiveIndex(0);
      toast(
        data.positiveSeeds && data.positiveSeeds > 0
          ? `Queue ranked by semantic match to ${data.positiveSeeds} included studies.`
          : "Queue ranked by semantic match to your research question.",
        "success",
      );
    } finally {
      setReranking(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScholar && !inviteId.trim()) return;
    setInviting(true);
    try {
      const res = await inviteCollaboratorAction({
        projectId: project.id,
        ...(selectedScholar
          ? { userId: selectedScholar.id }
          : { identifier: inviteId.trim() }),
        role: "REVIEWER",
      });
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      setInviteId("");
      setSelectedScholar(null);
      toast("Reviewer added to project.", "success");
      await onUpdated();
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="space-y-4 pb-24 md:pb-4">
      {/* Top Filter Strip & Collaborators */}
      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white/90 p-3.5 dark:border-slate-800 dark:bg-slate-900/85">
        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {(
            [
              ["TITLE_ABSTRACT", `1. Title/Abstract (${counts.ta})`],
              ["FULL_TEXT", `2. Full-Text (${counts.ft})`],
              ["MAYBE", `Maybe (${counts.maybe})`],
              ["CONFLICT", `Conflicts (${counts.conflicts})`],
              ["INCLUDED", `Included (${counts.included})`],
              ["EXCLUDED", `Excluded (${counts.excluded})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setFilter(key);
                setActiveIndex(0);
              }}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                filter === key
                  ? "bg-slate-900 text-white dark:bg-sky-600"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
              } sm:text-sm`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={sortMode}
            onChange={(e) => {
              const val = e.target.value as typeof sortMode;
              if (val === "ai" && Object.keys(aiScores).length === 0) {
                void runAiRerank();
                return;
              }
              setSortMode(val);
              setActiveIndex(0);
            }}
            aria-label="Sort screening queue"
            containerClassName="w-full sm:w-auto"
            className="py-1.5! text-sm!"
          >
            <option value="tier">Sort: Journal Tier First</option>
            <option value="ai">Sort: AI Relevance (Active Learning)</option>
            <option value="citations">Sort: Highest Citations</option>
            <option value="oa">Sort: Legal OA PDF First</option>
            <option value="default">Sort: Import Order</option>
          </Select>
          <button
            type="button"
            disabled={reranking}
            onClick={runAiRerank}
            title="Rank remaining papers by local MiniLM similarity to your included studies"
            className="inline-flex items-center gap-1 rounded-xl bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300 sm:text-sm"
          >
            {reranking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            AI Priority
          </button>
          {undoStack.length > 0 && (
            <button
              type="button"
              onClick={undoLastDecision}
              disabled={submitting}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 sm:text-sm"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo (Z)
            </button>
          )}
          {cohensKappa !== null && (
            <span className="rounded-full bg-purple-500/10 px-3 py-1 text-xs font-semibold text-purple-700 dark:text-purple-300 sm:text-sm">
              κ = {cohensKappa} ({agreementPercent}%)
            </span>
          )}
          {filter === "FULL_TEXT" && counts.ft > 0 && isOwner && (
            <button
              type="button"
              disabled={promotingAll}
              onClick={async () => {
                setPromotingAll(true);
                try {
                  const res = await promoteAllPendingToIncludedAction(project.id);
                  if (res.success) {
                    toast(`Included ${res.data.promotedCount} full-text papers.`, "success");
                    await onUpdated();
                  } else {
                    toast(res.error, "error");
                  }
                } finally {
                  setPromotingAll(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 sm:text-sm"
            >
              {promotingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Include All Full-Text ({counts.ft})
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCollab((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
          >
            <Users className="h-3.5 w-3.5" />
            Reviewers ({project.collaborators.length + 1})
          </button>
        </div>
      </div>

      {/* Collaborator & Blind Mode Drawer */}
      {showCollab && (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                Dual-Screening Team ({project.isBlindScreening ? "Blind Mode ON" : "Standard Mode"})
              </h3>
              <p className="text-xs text-slate-500 sm:text-sm">
                In Blind Mode, reviewer votes remain hidden until both reviewers screen the paper. Disagreements route to Conflicts.
              </p>
            </div>
            <button type="button" onClick={() => setShowCollab(false)}>
              <X className="h-4 w-4 text-slate-500" />
            </button>
          </div>

          {isOwner && (
            <form onSubmit={handleInvite} className="mb-3 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={inviteId}
                  onChange={(e) => {
                    setInviteId(e.target.value);
                    if (selectedScholar) setSelectedScholar(null);
                  }}
                  placeholder="Search scholar name / @handle, or enter email address..."
                  autoComplete="off"
                  className="sb-input w-full py-2! text-sm!"
                />
                {selectedScholar && (
                  <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 sm:text-sm">
                    Selected: {selectedScholar.name || "Scholar"}{" "}
                    {selectedScholar.handle ? `(@${selectedScholar.handle})` : ""}
                  </p>
                )}
                <ScholarSuggestionDropdown
                  suggestions={filteredScholarSuggestions}
                  loading={scholarSearching}
                  loadingMessage="Searching scholars…"
                  onSelect={(scholar) => {
                    setSelectedScholar(scholar);
                    setInviteId(
                      scholar.handle
                        ? `@${scholar.handle}`
                        : scholar.name || "Scholar",
                    );
                  }}
                  emptyMessage={
                    scholarSearchError
                      ? "Scholar search is temporarily unavailable. You can still invite by exact @handle or email."
                      : scholarSearchTerm.length >= MIN_SEARCH_LENGTH
                        ? "No matching scholars. Enter an exact @handle or email address."
                        : undefined
                  }
                />
              </div>
              <button
                type="submit"
                disabled={inviting || (!selectedScholar && !inviteId.trim())}
                className="inline-flex h-fit items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
              >
                {inviting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                Invite Reviewer
              </button>
            </form>
          )}

          <div className="flex flex-wrap gap-2">
            {project.collaborators.map((c) => (
              <div
                key={c.id}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 sm:text-sm"
              >
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {c.user.name || c.user.handle || "Scholar"} ({c.role})
                </span>
                {isOwner && (
                  <button
                    type="button"
                    onClick={async () => {
                      await removeCollaboratorAction(project.id, c.userId);
                      await onUpdated();
                    }}
                    className="text-rose-500 hover:text-rose-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Screening Workspace */}
      {!currentPaper ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-700 dark:bg-slate-900/60">
          <Sparkles className="mx-auto h-8 w-8 text-sky-500" />
          <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
            {filter === "CONFLICT"
              ? "No reviewer disagreements yet."
              : filter === "MAYBE"
                ? "No undecided (Maybe) papers."
                : "No papers in this screening queue."}
          </p>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            {filter === "CONFLICT"
              ? "Conflicts appear here when 2+ reviewers vote differently (including Include vs Maybe/Exclude) in Blind Dual-Screening. Uncertain papers you flag with M appear in Maybe."
              : filter === "MAYBE"
                ? "Papers you mark with Maybe (M) for a second look appear here until you Include or Exclude them."
                : (
                  <>
                    Search OpenAlex, import <code>.ris</code>/<code>.bib</code> files, or switch queues above.
                  </>
                )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_280px]">
          {/* Active Paper Card */}
          <div className="space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-4 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/90">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 sm:text-sm">
              <span>
                Record {safeIndex + 1} of {queue.length} · Stage: <strong>{currentPaper.stage}</strong>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safeIndex === 0}
                  onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700"
                  aria-label="Previous paper"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={safeIndex >= queue.length - 1}
                  onClick={() => setActiveIndex((i) => Math.min(queue.length - 1, i + 1))}
                  className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700"
                  aria-label="Next paper"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <JournalTierBadges
                  abdcRanking={currentPaper.work.abdcSnapshot}
                  scopusQuartile={currentPaper.work.scopusSnapshot}
                  wosIndex={currentPaper.work.wosSnapshot}
                  jcrImpactFactor={currentPaper.work.jcrIfSnapshot}
                />
                {aiScores[currentPaper.id] !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-bold text-sky-700 dark:text-sky-300 sm:text-sm">
                    <Sparkles className="h-3 w-3" />
                    AI Match: {aiScores[currentPaper.id]}%
                  </span>
                )}
              </div>
              <h3 className="text-lg font-bold leading-snug text-slate-950 sm:text-xl dark:text-white">
                {currentPaper.work.title}
              </h3>
              {(currentPaper.finalStatus === "MAYBE" ||
                (currentPaper.finalStatus === "EXCLUDED" &&
                  currentPaper.exclusionReason)) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentPaper.finalStatus === "MAYBE" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-200 sm:text-sm">
                      <HelpCircle className="h-3 w-3" />
                      Maybe
                    </span>
                  )}
                  {currentPaper.finalStatus === "EXCLUDED" &&
                    currentPaper.exclusionReason && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-300 sm:text-sm">
                        <X className="h-3 w-3" />
                        Excluded: {currentPaper.exclusionReason}
                      </span>
                    )}
                </div>
              )}
              <p className="text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                {(Array.isArray(currentPaper.work.authorsJson)
                  ? (currentPaper.work.authorsJson as string[])
                  : []
                )
                  .slice(0, 5)
                  .join(", ") || "Unknown authors"}
                {currentPaper.work.publicationYear
                  ? ` · ${currentPaper.work.publicationYear}`
                  : ""}
                {currentPaper.work.journalName ? ` · ${currentPaper.work.journalName}` : ""}
                {currentPaper.work.citationCount > 0
                  ? ` · Citations: ${currentPaper.work.citationCount}`
                  : ""}
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                {currentPaper.work.landingUrl && (
                  <a
                    href={currentPaper.work.landingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:border-slate-700 dark:text-sky-300 dark:hover:bg-sky-950/60 sm:text-sm"
                  >
                    Publisher / DOI <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {currentPaper.work.oaPdfUrl && (
                  <a
                    href={currentPaper.work.oaPdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 sm:text-sm"
                  >
                    Legal OA PDF <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {currentPaper.work.openAlexId && (
                  <button
                    type="button"
                    onClick={() => openSnowball(currentPaper, "backward")}
                    className="inline-flex items-center gap-1 rounded-lg bg-purple-500/10 px-2.5 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-500/20 dark:text-purple-300 sm:text-sm"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    Snowball Citations (S)
                  </button>
                )}
              </div>
            </div>

            {/* Abstract with Keyword Highlighting */}
            <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 sm:text-sm">
                Abstract
              </div>
              <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {currentPaper.work.abstract ? (
                  <HighlightedAbstract
                    text={currentPaper.work.abstract}
                    keywords={highlightKeywords}
                  />
                ) : (
                  <span className="italic text-slate-500">
                    No abstract returned by metadata source. Check publisher link or full-text PDF.
                  </span>
                )}
              </p>
            </div>

            {/* Conflict Banner if Blind Dual-Screening Disagreed */}
            {currentPaper.finalStatus === "CONFLICT" && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs sm:text-sm">
                <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4" />
                  Reviewer Disagreement — Owner Resolution Required
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {currentPaper.decisions.map((d) => (
                    <span
                      key={d.id}
                      className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {d.user.name || d.user.handle || "Reviewer"}: {d.decision}
                      {d.reasonTag ? ` (${d.reasonTag})` : ""}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Note + Desktop Action Buttons */}
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Optional screening note (saved with your vote)..."
              className="sb-input py-1.5! text-sm!"
            />

            <div className="hidden flex-wrap items-center justify-between gap-2 pt-1 md:flex">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    castDecision(
                      "INCLUDED",
                      undefined,
                      currentPaper.finalStatus === "CONFLICT",
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 sm:text-sm"
                >
                  <Check className="h-4 w-4" />
                  Include (I)
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowExcludePicker(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60 sm:text-sm"
                >
                  <X className="h-4 w-4" />
                  Exclude (E)
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => castDecision("MAYBE")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/60 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-200 sm:text-sm"
                >
                  <HelpCircle className="h-4 w-4" />
                  Maybe (M)
                </button>
              </div>
              <span className="text-xs text-slate-500 sm:text-sm">
                Shortcuts: I Include · E Exclude · M Maybe · Z Undo · J/K Nav · S Snowball
              </span>
            </div>

            {/* Exclusion Reason Modal / Inline Card */}
            {showExcludePicker && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-rose-800 dark:text-rose-200 sm:text-sm">
                      Select PRISMA Exclusion Reason
                    </span>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {customReason.trim() || selectedReason
                        ? `Selected: ${customReason.trim() || selectedReason}`
                        : "Optional: choose a reason below or leave unselected to log as \"Unspecified reason\"."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExcludePicker(false);
                      setSelectedReason("");
                      setCustomReason("");
                    }}
                    aria-label="Close exclusion reason picker"
                  >
                    <X className="h-4 w-4 text-rose-600" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {STANDARD_EXCLUSION_REASONS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() =>
                        setSelectedReason((prev) => (prev === reason ? "" : reason))
                      }
                      className={`rounded-xl border px-3 py-1.5 text-left text-xs font-medium ${
                        selectedReason === reason
                          ? "border-rose-500 bg-rose-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      } sm:text-sm`}
                    >
                      {reason}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    placeholder="Or type custom reason..."
                    className="sb-input flex-1 py-1.5! text-sm!"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      castDecision(
                        "EXCLUDED",
                        customReason.trim() || selectedReason || "Unspecified reason",
                        currentPaper.finalStatus === "CONFLICT",
                      )
                    }
                    className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60 sm:text-sm"
                  >
                    Confirm Exclusion
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Sidebar: Pinned Inclusion/Exclusion Criteria */}
          <aside className="space-y-3 rounded-3xl border border-slate-200/80 bg-white/85 p-4 dark:border-slate-800 dark:bg-slate-900/85">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 sm:text-sm">
              <ShieldAlert className="h-4 w-4 text-sky-600" />
              Eligibility Rubric
            </div>
            <div>
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 sm:text-sm">
                Include If:
              </div>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
                {project.inclusionCriteria.length > 0 ? (
                  project.inclusionCriteria.map((c, idx) => <li key={idx}>{c}</li>)
                ) : (
                  <li className="text-slate-400">No inclusion rules set</li>
                )}
              </ul>
            </div>
            <div>
              <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 sm:text-sm">
                Exclude If:
              </div>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
                {project.exclusionCriteria.length > 0 ? (
                  project.exclusionCriteria.map((c, idx) => <li key={idx}>{c}</li>)
                ) : (
                  <li className="text-slate-400">No exclusion rules set</li>
                )}
              </ul>
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Sticky Bottom Thumb-Zone Triage Bar */}
      {currentPaper && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mx-auto grid max-w-md grid-cols-4 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowExcludePicker(true)}
              className="flex flex-col items-center justify-center rounded-xl bg-rose-600 py-2 text-xs font-bold text-white sm:text-sm"
            >
              <X className="h-4 w-4" />
              Exclude
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => castDecision("MAYBE")}
              className="flex flex-col items-center justify-center rounded-xl bg-amber-500/15 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 sm:text-sm"
            >
              <HelpCircle className="h-4 w-4" />
              Maybe
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                castDecision(
                  "INCLUDED",
                  undefined,
                  currentPaper.finalStatus === "CONFLICT",
                )
              }
              className="flex flex-col items-center justify-center rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white sm:text-sm"
            >
              <Check className="h-4 w-4" />
              Include
            </button>
            <button
              type="button"
              onClick={() => openSnowball(currentPaper, "backward")}
              className="flex flex-col items-center justify-center rounded-xl bg-purple-600/15 py-2 text-xs font-bold text-purple-700 dark:text-purple-200 sm:text-sm"
            >
              <GitBranch className="h-4 w-4" />
              Snowball
            </button>
          </div>
        </div>
      )}

      {/* Snowballing Slide-Over Drawer */}
      <Dialog
        open={Boolean(snowballPaper)}
        onClose={() => setSnowballPaper(null)}
        label="Citation Snowballing"
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-xl overflow-hidden rounded-none border-0"
      >
        {snowballPaper && (
          <div className="flex h-full flex-col bg-white p-4 sm:p-6 dark:bg-slate-950">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  Citation Snowballing
                </h3>
                <p className="line-clamp-1 text-xs text-slate-500 sm:text-sm">
                  Seed: {snowballPaper.work.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSnowballPaper(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="my-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openSnowball(snowballPaper, "backward")}
                className={`rounded-xl py-2 text-xs font-semibold ${
                  snowballDirection === "backward"
                    ? "bg-slate-900 text-white dark:bg-sky-600"
                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                } sm:text-sm`}
              >
                Backward (References)
              </button>
              <button
                type="button"
                onClick={() => openSnowball(snowballPaper, "forward")}
                className={`rounded-xl py-2 text-xs font-semibold ${
                  snowballDirection === "forward"
                    ? "bg-slate-900 text-white dark:bg-sky-600"
                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                } sm:text-sm`}
              >
                Forward (Cited By)
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {snowballLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-sky-600" />
                </div>
              ) : snowballItems.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500 sm:text-sm">
                  No citations returned for this direction.
                </p>
              ) : (
                snowballItems.map((item) => {
                  const alreadyAdded =
                    (item.openAlexId && existingWorkKeys.oaIds.has(item.openAlexId)) ||
                    (item.doi && existingWorkKeys.dois.has(item.doi.toLowerCase()));
                  return (
                    <div
                      key={item.tempId}
                      className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-950 dark:text-white sm:text-sm">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                            {item.authors.slice(0, 2).join(", ")}
                            {item.publicationYear ? ` · ${item.publicationYear}` : ""}
                            {item.journalName ? ` · ${item.journalName}` : ""} · Cites:{" "}
                            {item.citationCount}
                          </p>
                          <div className="mt-1.5">
                            <JournalTierBadges
                              abdcRanking={item.journalTier?.abdcRanking}
                              scopusQuartile={item.journalTier?.scopusQuartile}
                              wosIndex={item.journalTier?.wosIndex}
                              compact
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(alreadyAdded)}
                          onClick={() => addSnowballCandidate(item)}
                          className="shrink-0 rounded-xl bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white disabled:bg-emerald-600/20 disabled:text-emerald-700 dark:bg-sky-600 sm:text-sm"
                        >
                          {alreadyAdded ? (
                            "In Review"
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Plus className="h-3 w-3" /> Add
                            </span>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </Dialog>

      {/* Keep reference to currentUserId so unused prop warnings never appear */}
      <span className="sr-only">{currentUserId}</span>
    </div>
  );
}
