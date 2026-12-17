"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpenCheck,
  FolderPlus,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  createReviewProjectAction,
  deleteReviewProjectAction,
  importPapersToProjectAction,
} from "@/app/actions/synth";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { ConfirmationModal } from "@/components/ui/ConfirmationModal";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/hooks/useUser";
import {
  EXTRACTION_PRESETS,
  MAX_SYNTH_PROJECT_TITLE,
  MAX_SYNTH_RESEARCH_QUESTION,
} from "@/lib/synth/constants";
import { toImportCandidatePayload } from "@/lib/synth/paper-seo";
import type { PaperCandidate, SynthFramework } from "@/lib/synth/types";
import { readByokKey } from "@/lib/synth/byok";
import { ByokKeyDialog } from "./ByokKeyDialog";

export interface DashboardProjectCard {
  id: string;
  title: string;
  slug: string;
  researchQuestion: string | null;
  framework: string;
  isBlindScreening: boolean;
  recordsIdentified: number;
  screenedCount: number;
  includedCount: number;
  updatedAt: string | Date;
  role: "OWNER" | "REVIEWER" | "VIEWER";
  _count: { papers: number; collaborators: number };
}

export function SynthDashboard({
  projects,
  dailyUsage,
  initialJournal = null,
}: {
  projects: DashboardProjectCard[];
  dailyUsage: number;
  initialJournal?: { id: string; title: string } | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useUser();
  const { openAuthModal } = useAuthModal();
  const [showCreate, setShowCreate] = useState(projects.length === 0);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState(
    initialJournal
      ? `Literature Review — ${initialJournal.title}`.slice(
          0,
          MAX_SYNTH_PROJECT_TITLE,
        )
      : "",
  );
  const [researchQuestion, setResearchQuestion] = useState("");
  const [framework, setFramework] = useState<SynthFramework>("PICO");
  const [presetKey, setPresetKey] = useState("empirical_quant");
  const [isBlindScreening, setIsBlindScreening] = useState(false);
  const [inclusionRaw, setInclusionRaw] = useState(
    "Peer-reviewed empirical studies in English\nPublished between 2018 and 2026",
  );
  const [exclusionRaw, setExclusionRaw] = useState(
    "Conference abstracts, editorials, or book reviews\nNo verifiable dataset or methodology",
  );
  const [deleteTarget, setDeleteTarget] = useState<DashboardProjectCard | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [queuedCandidate, setQueuedCandidate] = useState<PaperCandidate | null>(null);
  const [showByok, setShowByok] = useState(false);
  const [hasByok, setHasByok] = useState(false);

  useEffect(() => {
    setHasByok(Boolean(readByokKey()));
  }, []);

  useEffect(() => {
    const onOpenCreate = (event: Event) => {
      const candidate = (event as CustomEvent<{ candidate?: PaperCandidate }>)
        .detail?.candidate;
      if (candidate) {
        setQueuedCandidate(candidate);
        setTitle((prev) =>
          prev.trim()
            ? prev
            : `Review: ${candidate.title}`.slice(0, MAX_SYNTH_PROJECT_TITLE),
        );
      }
      setShowCreate(true);
      setTimeout(() => {
        document.getElementById("synth-project-title")?.focus();
      }, 60);
    };
    window.addEventListener("scholarsynth:open-create", onOpenCreate);
    return () =>
      window.removeEventListener("scholarsynth:open-create", onOpenCreate);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal("/synth");
      return;
    }
    if (!title.trim()) {
      toast("Enter a project title.", "error");
      return;
    }
    setCreating(true);
    try {
      const res = await createReviewProjectAction({
        title: title.trim(),
        researchQuestion: researchQuestion.trim() || undefined,
        framework,
        presetKey,
        isBlindScreening,
        inclusionCriteria: inclusionRaw
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        exclusionCriteria: exclusionRaw
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      });

      if (!res.success) {
        toast(res.error, "error");
        return;
      }

      if (queuedCandidate) {
        const importRes = await importPapersToProjectAction({
          projectId: res.data.id,
          sourceDatabase: "OPENALEX",
          addedVia: "SEARCH",
          queryString: queuedCandidate.journalName
            ? `Journal: ${queuedCandidate.journalName}`
            : queuedCandidate.title,
          totalHits: 1,
          candidates: [toImportCandidatePayload(queuedCandidate)],
        });
        toast(
          importRes.success
            ? "Review project created with your selected paper queued."
            : "Review project created.",
          "success",
        );
        setQueuedCandidate(null);
      } else {
        toast("Review project created.", "success");
      }

      router.push(`/synth/${res.data.id}`);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteReviewProjectAction(deleteTarget.id);
      setDeleteTarget(null);
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      toast("Project deleted.", "success");
      router.refresh();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <section className="rounded-3xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur-md sm:p-7 dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 sm:text-sm">
                <Sparkles className="h-3.5 w-3.5" />
                Scholar Synth Workspace
              </span>
              <button
                type="button"
                onClick={() => setShowByok(true)}
                title="Configure your Gemini BYOK key"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300 sm:text-sm"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                AI Extractions Today: {dailyUsage}/15 · BYOK unlimited
                {hasByok && (
                  <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-xs leading-none text-white">
                    BYOK Active
                  </span>
                )}
              </button>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              PRISMA 2020 Systematic Literature Reviews
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Journal-quality-aware OpenAlex search, multi-database{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs font-semibold dark:bg-slate-800 sm:text-sm">
                .ris
              </code>
              {" / "}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs font-semibold dark:bg-slate-800 sm:text-sm">
                .bib
              </code>{" "}
              deduplication, blind dual-screening, citation snowballing, local PDF parsing, and verbatim-quote grounded extraction matrices.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:shrink-0">
            <Link
              href="/journal-finder"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-900"
              prefetch={false}
            >
              Journal Directory
            </Link>
            <button
              type="button"
              onClick={() => setShowCreate((prev) => !prev)}
              className={
                showCreate
                  ? "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-900"
                  : "inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 sm:text-sm dark:bg-sky-600 dark:hover:bg-sky-500"
              }
            >
              {showCreate ? (
                <>
                  <Layers className="h-4 w-4" />
                  View Review Projects
                </>
              ) : (
                <>
                  <FolderPlus className="h-4 w-4" />
                  New Review Project
                </>
              )}
            </button>
            <a
              href="#free-tools"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:col-span-2 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-900"
            >
              Free .RIS Tagger &amp; Query Tool
            </a>
          </div>
        </div>
      </section>

      {/* Create Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-3xl border border-sky-500/30 bg-white/90 p-5 shadow-sm sm:p-6 dark:border-sky-500/20 dark:bg-slate-900/90"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              Create New Systematic Review
            </h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 sm:text-sm"
            >
              Close
            </button>
          </div>

          {queuedCandidate && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs sm:text-sm">
              <span className="font-medium text-emerald-800 dark:text-emerald-200">
                Paper queued for automatic import:{" "}
                <strong className="font-bold">{queuedCandidate.title}</strong>
              </span>
              <button
                type="button"
                onClick={() => setQueuedCandidate(null)}
                aria-label="Remove queued paper"
                className="shrink-0 rounded-md p-1 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              id="synth-project-title"
              name="title"
              label="Review Title"
              tip="A concise working title for your PRISMA 2020 systematic review or thesis chapter."
              maxLength={MAX_SYNTH_PROJECT_TITLE}
              value={title}
              onValueChange={setTitle}
              placeholder="e.g., ESG Disclosure and Cost of Capital in Emerging Markets"
              required
            />

            <div className="min-w-0">
              <FieldLabel
                htmlFor="synth-preset"
                tip="Pre-populates your extraction matrix columns. You can add or edit columns anytime."
              >
                Matrix Template
              </FieldLabel>
              <Select
                id="synth-preset"
                value={presetKey}
                onChange={(e) => setPresetKey(e.target.value)}
                containerClassName="min-w-0 w-full"
              >
                {Object.entries(EXTRACTION_PRESETS).map(([key, preset]) => (
                  <option key={key} value={key}>
                    {preset.label} — {preset.description}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <TextField
            id="synth-rq"
            name="researchQuestion"
            as="textarea"
            rows={2}
            label="Research Question"
            optional
            tip="Guides your Boolean search blocks and cross-paper Contradiction & Gap synthesis."
            maxLength={MAX_SYNTH_RESEARCH_QUESTION}
            value={researchQuestion}
            onValueChange={setResearchQuestion}
            placeholder="How does mandatory ESG reporting affect firm cost of equity across ABDC A*/A studies?"
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="synth-inc" optional>
                Inclusion Criteria (one per line)
              </FieldLabel>
              <textarea
                id="synth-inc"
                rows={3}
                value={inclusionRaw}
                onChange={(e) => setInclusionRaw(e.target.value)}
                className="sb-textarea text-sm"
              />
            </div>
            <div>
              <FieldLabel htmlFor="synth-exc" optional>
                Exclusion Criteria (one per line)
              </FieldLabel>
              <textarea
                id="synth-exc"
                rows={3}
                value={exclusionRaw}
                onChange={(e) => setExclusionRaw(e.target.value)}
                className="sb-textarea text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-4">
              <div className="flex min-w-0 max-sm:w-full items-center gap-2">
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
                  Query Framework:
                </span>
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {(["PICO", "SPIDER", "PCC", "CUSTOM"] as SynthFramework[]).map((fw) => (
                    <button
                      key={fw}
                      type="button"
                      onClick={() => setFramework(fw)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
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

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 sm:text-sm">
                <input
                  type="checkbox"
                  checked={isBlindScreening}
                  onChange={(e) => setIsBlindScreening(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                Enable Blind Dual-Screening (Cohen&apos;s κ)
              </label>
            </div>

            {user ? (
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                Create &amp; Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal("/synth")}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                Create &amp; Open Workspace
              </button>
            )}
          </div>
        </form>
      )}

      {/* Existing Projects Grid */}
      {projects.length > 0 && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white/85 p-5 shadow-sm transition hover:border-sky-500/40 dark:border-slate-800 dark:bg-slate-900/80"
            >
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:text-sm">
                    {p.framework} · {p.role}
                  </span>
                  {p.role === "OWNER" && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      aria-label={`Delete ${p.title}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <Link href={`/synth/${p.id}`} className="group block" prefetch={false}>
                  <h3
                    title={p.title}
                    className="line-clamp-2 text-base font-bold text-slate-950 group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400"
                  >
                    {p.title}
                  </h3>
                  {p.researchQuestion && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                      {p.researchQuestion}
                    </p>
                  )}
                </Link>
              </div>

              <div className="mt-4 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-950">
                    <div className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                      {p._count.papers}
                    </div>
                    <div className="text-xs text-slate-500 sm:text-sm">Queued</div>
                  </div>
                  <div className="rounded-xl bg-emerald-50 p-2 dark:bg-emerald-950/40">
                    <div className="text-base font-bold text-emerald-700 dark:text-emerald-300 sm:text-lg">
                      {p.includedCount}
                    </div>
                    <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80 sm:text-sm">
                      Included
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-950">
                    <div className="flex items-center justify-center gap-1 text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                      <Users className="h-3.5 w-3.5 text-slate-500" />
                      {p._count.collaborators + 1}
                    </div>
                    <div className="text-xs text-slate-500 sm:text-sm">
                      {p._count.collaborators + 1 === 1 ? "Reviewer" : "Reviewers"}
                    </div>
                  </div>
                </div>

                <Link
                  href={`/synth/${p.id}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
                  prefetch={false}
                >
                  <BookOpenCheck className="h-3.5 w-3.5" />
                  Open Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </section>
      )}

      {projects.length === 0 && !showCreate && (
        <div className="rounded-3xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <Layers className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            No review projects yet.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
          >
            <FolderPlus className="h-4 w-4" />
            Create Your First Review Project
          </button>
        </div>
      )}

      <ByokKeyDialog
        open={showByok}
        onClose={() => setShowByok(false)}
        onSaved={(key) => setHasByok(Boolean(key.trim()))}
      />

      <ConfirmationModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Review Project?"
        message={`This permanently removes "${deleteTarget?.title ?? ""}" along with all screening logs and extraction cells.`}
        confirmLabel="Delete Project"
        confirmVariant="destructive"
        isConfirming={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
