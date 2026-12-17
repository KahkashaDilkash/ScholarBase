"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  Check,
  CheckSquare,
  Copy,
  Search,
  Settings,
  Table2,
  X,
} from "lucide-react";
import {
  deleteReviewProjectAction,
  refreshWorkspaceAction,
  updateReviewProjectSettingsAction,
} from "@/app/actions/synth";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import {
  MAX_SYNTH_PROJECT_TITLE,
  MAX_SYNTH_RESEARCH_QUESTION,
} from "@/lib/synth/constants";
import { computePrisma2020Counts } from "@/lib/synth/prisma";
import type { ConceptBlock } from "@/lib/synth/types";
import { ExtractionMatrixTab } from "./ExtractionMatrixTab";
import { PrismaExportsTab } from "./PrismaExportsTab";
import { ScreeningTab } from "./ScreeningTab";
import { SearchImportTab } from "./SearchImportTab";
import type { WorkspaceProjectDTO } from "./workspaceTypes";

type WorkspaceTab = "search" | "screen" | "matrix" | "prisma";

export function SynthWorkspace({
  initialProject,
  currentUserId,
  initialRole,
}: {
  initialProject: WorkspaceProjectDTO;
  currentUserId: string;
  initialRole: "OWNER" | "REVIEWER" | "VIEWER";
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [project, setProject] = useState<WorkspaceProjectDTO>(initialProject);
  const [tab, setTab] = useState<WorkspaceTab>(
    initialProject.papers.length > 0 ? "screen" : "search",
  );
  const tabStorageKey = `scholarsynth_workspace_tab_${initialProject.id}`;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(tabStorageKey);
      if (saved === "search" || saved === "screen" || saved === "matrix" || saved === "prisma") {
        setTab(saved);
      }
    } catch {
      // localStorage may be unavailable; the server-safe default remains valid.
    }
  }, [tabStorageKey]);

  const selectTab = (nextTab: WorkspaceTab) => {
    setTab(nextTab);
    try {
      window.localStorage.setItem(tabStorageKey, nextTab);
    } catch {
      // Keep navigation functional when storage is unavailable.
    }
  };
  const [showSettings, setShowSettings] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [copiedProtocol, setCopiedProtocol] = useState(false);

  const [editTitle, setEditTitle] = useState(initialProject.title);
  const [editRq, setEditRq] = useState(initialProject.researchQuestion ?? "");
  const [editBlind, setEditBlind] = useState(initialProject.isBlindScreening);
  const [editPublic, setEditPublic] = useState(initialProject.isPublicProtocol);
  const [editInc, setEditInc] = useState(initialProject.inclusionCriteria.join("\n"));
  const [editExc, setEditExc] = useState(initialProject.exclusionCriteria.join("\n"));
  const [savingSettings, setSavingSettings] = useState(false);

  const isOwner = initialRole === "OWNER";

  const refresh = async () => {
    const res = await refreshWorkspaceAction(project.id);
    if (res.success) {
      setProject(res.data.project as WorkspaceProjectDTO);
    }
  };

  const prismaCounts = useMemo(() => {
    const allDecisions = project.papers.flatMap((p) =>
      p.decisions.map((d) => ({
        reviewPaperId: p.id,
        userId: d.userId,
        stage: d.stage,
        decision: d.decision,
      })),
    );
    return computePrisma2020Counts({
      recordsIdentified: project.recordsIdentified,
      duplicatesRemoved: project.duplicatesRemoved,
      papers: project.papers.map((p) => ({
        id: p.id,
        stage: p.stage,
        finalStatus: p.finalStatus,
        exclusionReason: p.exclusionReason,
        fullTextSource: p.fullTextSource,
      })),
      decisions: allDecisions,
    });
  }, [project]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await updateReviewProjectSettingsAction({
        projectId: project.id,
        title: editTitle.trim(),
        researchQuestion: editRq.trim() || undefined,
        isBlindScreening: editBlind,
        isPublicProtocol: editPublic,
        inclusionCriteria: editInc
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        exclusionCriteria: editExc
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      toast("Project settings saved.", "success");
      setShowSettings(false);
      await refresh();
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteProject = async () => {
    setDeletingProject(true);
    try {
      const res = await deleteReviewProjectAction(project.id);
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      toast("Review project deleted.", "success");
      router.push("/synth");
    } finally {
      setDeletingProject(false);
    }
  };

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    { id: "search", label: "1. Search & Import", icon: <Search className="h-4 w-4" /> },
    {
      id: "screen",
      label: `2. Screening (${project.papers.length})`,
      icon: <CheckSquare className="h-4 w-4" />,
    },
    {
      id: "matrix",
      label: `3. Matrix (${prismaCounts.studiesIncluded})`,
      icon: <Table2 className="h-4 w-4" />,
    },
    { id: "prisma", label: "4. PRISMA & Exports", icon: <BarChart3 className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Workspace Header */}
      <header className="rounded-3xl border border-slate-200/80 bg-white/85 p-4 shadow-sm backdrop-blur-md sm:p-5 dark:border-slate-800 dark:bg-slate-900/85">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Link
              href="/synth"
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400 sm:text-sm"
              prefetch={false}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Scholar Synth Reviews
            </Link>
            <h1 className="mt-1 truncate text-lg font-bold text-slate-950 sm:text-2xl dark:text-white">
              {project.title}
            </h1>
            {project.researchQuestion && (
              <p className="mt-0.5 line-clamp-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                {project.researchQuestion}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {project.isPublicProtocol && (
              <button
                type="button"
                onClick={async () => {
                  const url = `${window.location.origin}/synth/protocol/${project.slug}`;
                  await navigator.clipboard.writeText(url);
                  setCopiedProtocol(true);
                  toast("Public PRISMA protocol link copied.", "success");
                  setTimeout(() => setCopiedProtocol(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 sm:text-sm"
              >
                {copiedProtocol ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Public Protocol
              </button>
            )}
            {isOwner && (
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
              >
                <Settings className="h-3.5 w-3.5" />
                Settings
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Mobile-Friendly Tab Strip + Included Summary */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <nav
            aria-label="Scholar Synth Workspace Sections"
            className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 sm:pb-0"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  tab === t.id
                    ? "bg-slate-900 text-white shadow-sm dark:bg-sky-600"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </nav>

          <span className="shrink-0 self-start rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 sm:self-auto dark:bg-slate-800 dark:text-slate-300 sm:text-sm">
            Included: {prismaCounts.studiesIncluded} / {prismaCounts.recordsScreened}
          </span>
        </div>
      </header>

      {/* Active Tab Content. Search & Import stays mounted so PICO chips and
          OpenAlex results survive tab switches. */}
      <div hidden={tab !== "search"}>
        <SearchImportTab
          projectId={project.id}
          framework={project.framework}
          existingWorkKeys={{
            openAlexIds: project.papers
              .map((paper) => paper.work.openAlexId)
              .filter((id): id is string => Boolean(id)),
            dois: project.papers
              .map((paper) => paper.work.doi)
              .filter((doi): doi is string => Boolean(doi)),
          }}
          initialBlocks={
            Array.isArray(project.picoBlocks)
              ? (project.picoBlocks as ConceptBlock[])
              : null
          }
          searchLogs={project.searchLogs}
          onImported={async () => {
            await refresh();
            selectTab("screen");
          }}
        />
      </div>

      {tab === "screen" && (
        <ScreeningTab
          project={project}
          currentUserId={currentUserId}
          isOwner={isOwner}
          cohensKappa={prismaCounts.cohensKappa}
          agreementPercent={prismaCounts.agreementPercent}
          onUpdated={refresh}
        />
      )}

      {tab === "matrix" && (
        <ExtractionMatrixTab
          project={project}
          isOwner={isOwner}
          onUpdated={refresh}
        />
      )}

      {tab === "prisma" && (
        <PrismaExportsTab project={project} counts={prismaCounts} />
      )}

      {/* Project Settings Modal */}
      <Dialog
        open={showSettings}
        onClose={() => {
          setShowSettings(false);
          setConfirmDelete(false);
        }}
        label="Review protocol settings"
        className="m-auto w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-3xl border border-slate-200 p-0 dark:border-slate-800"
      >
        <form
          onSubmit={handleSaveSettings}
          className="max-h-[90dvh] space-y-4 overflow-y-auto bg-white p-5 dark:bg-slate-900"
        >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Review Protocol Settings
              </h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                aria-label="Close settings"
              >
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>

            <TextField
              id="edit-title"
              name="editTitle"
              label="Review Title"
              maxLength={MAX_SYNTH_PROJECT_TITLE}
              value={editTitle}
              onValueChange={setEditTitle}
              required
            />

            <TextField
              id="edit-rq"
              name="editRq"
              as="textarea"
              rows={2}
              label="Research Question"
              optional
              maxLength={MAX_SYNTH_RESEARCH_QUESTION}
              value={editRq}
              onValueChange={setEditRq}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
                  Inclusion Criteria (1/line)
                </label>
                <textarea
                  rows={3}
                  value={editInc}
                  onChange={(e) => setEditInc(e.target.value)}
                  className="sb-textarea text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
                  Exclusion Criteria (1/line)
                </label>
                <textarea
                  rows={3}
                  value={editExc}
                  onChange={(e) => setEditExc(e.target.value)}
                  className="sb-textarea text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 text-xs sm:text-sm">
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={editBlind}
                  onChange={(e) => setEditBlind(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                Blind Dual-Screening Mode
              </label>
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={editPublic}
                  onChange={(e) => setEditPublic(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                Public Read-Only PRISMA Protocol Page
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 sm:text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white dark:bg-sky-600 sm:text-sm"
              >
                {savingSettings ? "Saving..." : "Save Settings"}
              </button>
            </div>

            {isOwner && (
              <div className="space-y-2 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-3.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300 sm:text-sm">
                  Danger Zone
                </h3>
                <p className="text-xs text-rose-700/80 dark:text-rose-300/80 sm:text-sm">
                  Deleting this review project permanently removes its screening
                  log, extraction matrix, and search audit history.
                </p>
                {confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingProject}
                      onClick={handleDeleteProject}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60 sm:text-sm"
                    >
                      {deletingProject ? "Deleting..." : "Yes, delete permanently"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 sm:text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/10 dark:text-rose-300 sm:text-sm"
                  >
                    Delete Review Project
                  </button>
                )}
              </div>
            )}
          </form>
      </Dialog>
    </div>
  );
}
