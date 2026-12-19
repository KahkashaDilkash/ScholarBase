"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookmarkCheck,
  Clock,
  Grid,
  Maximize2,
  Minimize2,
  Send,
} from "lucide-react";
import { RichContent } from "@/components/content/RichContent";
import { MathText } from "@/components/content/MathText";
import { submitMockAttempt } from "@/app/actions/exam-prep";
import { useToast } from "@/components/ui/Toast";

export interface CbtQuestionItem {
  id: string;
  slug: string;
  questionNumber: number | null;
  paperKind: string;
  questionType: string;
  marks: number;
  negativeMarks: number;
  stem: string;
  imageUrl?: string | null;
  imageAlt?: string | null;
  options: Array<{
    id: string;
    label: string;
    text: string;
    imageUrl?: string | null;
  }>;
  unit?: { id: string; unitNumber: number; title: string } | null;
  questionGroup?: {
    id: string;
    title?: string | null;
    stimulusText: string;
    imageUrl?: string | null;
    imageAlt?: string | null;
  } | null;
}

interface QuestionDraftState {
  selectedOptionIds: string[];
  isMarkedForReview: boolean;
  visited: boolean;
  timeSpentSeconds: number;
}

type PaletteStatus =
  | "not-visited"
  | "not-answered"
  | "answered"
  | "marked"
  | "answered-marked";

function getPaletteStatus(state?: QuestionDraftState): PaletteStatus {
  if (!state || !state.visited) return "not-visited";
  const hasAnswer = state.selectedOptionIds.length > 0;
  if (hasAnswer && state.isMarkedForReview) return "answered-marked";
  if (state.isMarkedForReview) return "marked";
  if (hasAnswer) return "answered";
  return "not-answered";
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function CbtMockEngine({
  attemptId,
  title,
  durationLimitSeconds,
  questions,
  sessionKey,
}: {
  attemptId: string;
  title: string;
  durationLimitSeconds: number;
  questions: CbtQuestionItem[];
  /**
   * Stable key for the drill configuration (subject/unit/count or paper id).
   * The server creates a fresh attempt on every page load, so keying local
   * persistence by `attemptId` would lose the saved state on reload.
   */
  sessionKey?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const submitDialogRef = useRef<HTMLDialogElement>(null);
  const paletteDialogRef = useRef<HTMLDialogElement>(null);
  const exitDialogRef = useRef<HTMLDialogElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const storageKey = `sb-cbt-attempt-${sessionKey ?? attemptId}`;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(durationLimitSeconds);
  const [submitting, setSubmitting] = useState(false);
  // Absolute deadline (epoch ms) so a reload cannot reset or "cheat" the timer.
  const deadlineRef = useRef<number>(0);
  // Persist only after the saved state has been read, otherwise the first
  // render would overwrite localStorage with the initial defaults.
  const [hydrated, setHydrated] = useState(false);
  const finishedRef = useRef(false);

  const [drafts, setDrafts] = useState<Record<string, QuestionDraftState>>(() => {
    const first = questions[0];
    return first
      ? {
          [first.id]: {
            selectedOptionIds: [],
            isMarkedForReview: false,
            visited: true,
            timeSpentSeconds: 0,
          },
        }
      : {};
  });

  const currentQuestion = questions[currentIndex];
  const currentDraft = currentQuestion ? drafts[currentQuestion.id] : undefined;

  // Mark visited whenever navigating
  useEffect(() => {
    if (!currentQuestion) return;
    setDrafts((prev) => {
      const existing = prev[currentQuestion.id];
      if (existing?.visited) return prev;
      return {
        ...prev,
        [currentQuestion.id]: {
          selectedOptionIds: existing?.selectedOptionIds ?? [],
          isMarkedForReview: existing?.isMarkedForReview ?? false,
          visited: true,
          timeSpentSeconds: existing?.timeSpentSeconds ?? 0,
        },
      };
    });
  }, [currentQuestion]);

  // Restore an in-progress attempt once after mount ONLY if it belongs to
  // this exact server `attemptId` and has not expired. A restarted ("Try Again")
  // or submitted drill gets a fresh `attemptId` and must never inherit old answers.
  useEffect(() => {
    type SavedAttempt = {
      attemptId?: string;
      drafts?: Record<string, QuestionDraftState>;
      currentIndex?: number;
      expiresAt?: number;
    };
    let saved: SavedAttempt | null = null;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) saved = JSON.parse(raw) as SavedAttempt;
    } catch {
      saved = null;
    }

    if (
      saved?.attemptId === attemptId &&
      saved?.expiresAt &&
      saved.expiresAt > Date.now()
    ) {
      if (saved.drafts && typeof saved.drafts === "object") {
        setDrafts((prev) => ({ ...prev, ...saved.drafts }));
      }
      setCurrentIndex(
        Math.min(
          Math.max(0, Number(saved.currentIndex) || 0),
          Math.max(0, questions.length - 1),
        ),
      );
      setRemainingSeconds(
        Math.max(0, Math.floor((saved.expiresAt - Date.now()) / 1000)),
      );
      deadlineRef.current = saved.expiresAt;
    } else {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      deadlineRef.current = Date.now() + durationLimitSeconds * 1000;
    }
    setHydrated(true);
  }, [attemptId, durationLimitSeconds, questions.length, storageKey]);

  // Persist answers, marked state, position, and the absolute deadline — but
  // stop immediately once submitted so the timer interval cannot re-populate storage.
  useEffect(() => {
    if (!hydrated || finishedRef.current) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          attemptId,
          drafts,
          currentIndex,
          expiresAt: deadlineRef.current,
        }),
      );
    } catch {
      // ignore storage quota
    }
  }, [attemptId, currentIndex, drafts, hydrated, storageKey]);

  // Mirror the browser's fullscreen state so the toggle icon stays truthful
  // when the user leaves fullscreen with Escape.
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast("Fullscreen is not available in this browser.", "error");
    }
  };

  /**
   * Pause and leave the drill.
   *
   * The attempt already persists on every answer/position change; this writes
   * once more with a shifted deadline so the countdown stops while the tab is
   * closed. Returning to the same paper/config restores it (the storage key is
   * the drill configuration, not the attempt id) and continues from there.
   */
  const pauseAndExit = () => {
    const remaining = Math.max(0, remainingSeconds);
    deadlineRef.current = Date.now() + remaining * 1000;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          attemptId,
          drafts,
          currentIndex,
          expiresAt: deadlineRef.current,
        }),
      );
    } catch {
      // ignore storage quota
    }
    exitDialogRef.current?.close();
    router.push("/learn?tab=mocks");
  };

  // Warn before an accidental tab close while the attempt is still running.
  useEffect(() => {
    if (!hydrated) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (finishedRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hydrated]);

  const performSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const timeTaken = Math.max(0, durationLimitSeconds - remainingSeconds);
      const payload = {
        attemptId,
        timeTakenSeconds: timeTaken,
        responses: questions.map((q) => {
          const d = drafts[q.id];
          return {
            questionId: q.id,
            selectedOptionIds: d?.selectedOptionIds ?? [],
            isMarkedForReview: d?.isMarkedForReview ?? false,
            timeSpentSeconds: d?.timeSpentSeconds ?? 0,
          };
        }),
      };
      const res = await submitMockAttempt(payload);
      if (!res.success || !res.data) {
        toast(res.error || "Submission failed. Please retry.", "error");
        setSubmitting(false);
        return;
      }
      finishedRef.current = true;
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      router.push(`/learn/mock/attempt/${res.data.attemptId}`);
      router.refresh();
    } catch {
      toast("Network error while submitting test.", "error");
      setSubmitting(false);
    }
  }, [
    attemptId,
    drafts,
    durationLimitSeconds,
    questions,
    remainingSeconds,
    router,
    storageKey,
    submitting,
    toast,
  ]);

  // 1-second timer + per-question time tracking
  useEffect(() => {
    const id = window.setInterval(() => {
      if (finishedRef.current) {
        window.clearInterval(id);
        return;
      }
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void performSubmit();
          return 0;
        }
        return prev - 1;
      });
      if (currentQuestion && !finishedRef.current) {
        setDrafts((prev) => {
          const existing = prev[currentQuestion.id] ?? {
            selectedOptionIds: [],
            isMarkedForReview: false,
            visited: true,
            timeSpentSeconds: 0,
          };
          return {
            ...prev,
            [currentQuestion.id]: {
              ...existing,
              timeSpentSeconds: existing.timeSpentSeconds + 1,
            },
          };
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [currentQuestion, performSubmit]);

  const counts = useMemo(() => {
    const summary = {
      answered: 0,
      notAnswered: 0,
      marked: 0,
      answeredMarked: 0,
      notVisited: 0,
    };
    for (const q of questions) {
      const st = getPaletteStatus(drafts[q.id]);
      if (st === "answered") summary.answered += 1;
      else if (st === "not-answered") summary.notAnswered += 1;
      else if (st === "marked") summary.marked += 1;
      else if (st === "answered-marked") summary.answeredMarked += 1;
      else summary.notVisited += 1;
    }
    return summary;
  }, [drafts, questions]);

  if (!currentQuestion) {
    return null;
  }

  const selectOption = (optId: string) => {
    setDrafts((prev) => {
      const existing = prev[currentQuestion.id] ?? {
        selectedOptionIds: [],
        isMarkedForReview: false,
        visited: true,
        timeSpentSeconds: 0,
      };
      return {
        ...prev,
        [currentQuestion.id]: {
          ...existing,
          visited: true,
          selectedOptionIds: [optId],
        },
      };
    });
  };

  const clearResponse = () => {
    setDrafts((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        selectedOptionIds: [],
        isMarkedForReview: prev[currentQuestion.id]?.isMarkedForReview ?? false,
        visited: true,
        timeSpentSeconds: prev[currentQuestion.id]?.timeSpentSeconds ?? 0,
      },
    }));
  };

  const toggleMarkAndNext = () => {
    setDrafts((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        selectedOptionIds: prev[currentQuestion.id]?.selectedOptionIds ?? [],
        isMarkedForReview: !(prev[currentQuestion.id]?.isMarkedForReview ?? false),
        visited: true,
        timeSpentSeconds: prev[currentQuestion.id]?.timeSpentSeconds ?? 0,
      },
    }));
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    }
  };

  const paletteBadgeClass = (status: PaletteStatus, isCurrent: boolean) => {
    const ring = isCurrent ? "ring-2 ring-slate-950 ring-offset-1 dark:ring-white" : "";
    switch (status) {
      case "answered":
        return `bg-emerald-600 text-white ${ring}`;
      case "not-answered":
        return `bg-rose-500 text-white ${ring}`;
      case "marked":
        return `bg-violet-600 text-white ${ring}`;
      case "answered-marked":
        return `bg-violet-700 text-white ring-2 ring-emerald-400 ${isCurrent ? "ring-offset-1" : ""}`;
      default:
        return `border border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 ${ring}`;
    }
  };

  const renderPaletteGrid = (closeDialog?: boolean) => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-emerald-600" /> Answered ({counts.answered})
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-rose-500" /> Not Answered ({counts.notAnswered})
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-violet-600" /> Marked ({counts.marked})
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-violet-700 ring-1 ring-emerald-400" /> Ans &amp; Marked ({counts.answeredMarked})
        </span>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {questions.map((q, idx) => {
          const st = getPaletteStatus(drafts[q.id]);
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setCurrentIndex(idx);
                if (closeDialog) paletteDialogRef.current?.close();
              }}
              className={`h-9 rounded-lg text-xs font-bold transition-transform active:scale-95 ${paletteBadgeClass(st, idx === currentIndex)}`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>
    </div>
  );

  const lowTime = remainingSeconds < 300;

  return (
    <div className="mx-auto max-w-6xl space-y-4 pb-24 lg:pb-8">
      {/* Top sticky header */}
      {/* Not sticky: a sticky bar stays pinned while the question scrolls
          underneath it, hiding the passage/table under the timer row. */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => exitDialogRef.current?.showModal()}
            aria-label="Pause and exit test"
            title="Pause and exit"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-950 sm:text-base dark:text-white">
              {title}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Question {currentIndex + 1} of {questions.length}
              {currentQuestion.unit ? ` · Unit ${currentQuestion.unit.unitNumber}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-sm font-bold ${
              lowTime
                ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                : "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>{formatClock(remainingSeconds)}</span>
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => paletteDialogRef.current?.showModal()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold lg:hidden dark:border-slate-700"
          >
            <Grid className="h-4 w-4" />
            Palette
          </button>

          <button
            type="button"
            onClick={() => submitDialogRef.current?.showModal()}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Submit
          </button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        {/* Question workspace */}
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Q{currentIndex + 1} · +{currentQuestion.marks} Marks
            </span>
            <span>
              {currentQuestion.negativeMarks > 0
                ? `-${currentQuestion.negativeMarks} Negative`
                : "No Negative Marking"}
            </span>
          </div>

          {currentQuestion.questionGroup ? (
            <details
              open
              className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/25"
            >
              <summary className="cursor-pointer text-xs font-semibold text-amber-950 dark:text-amber-200">
                {currentQuestion.questionGroup.title || "Passage / Data Interpretation Stimulus"}
              </summary>
              <div className="mt-2 space-y-2 border-t border-amber-200/60 pt-2 text-sm dark:border-amber-800/40">
                {currentQuestion.questionGroup.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentQuestion.questionGroup.imageUrl}
                    alt={currentQuestion.questionGroup.imageAlt || "Stimulus chart"}
                    className="max-h-80 w-auto rounded-lg border bg-white object-contain"
                  />
                ) : null}
                <RichContent content={currentQuestion.questionGroup.stimulusText} />
              </div>
            </details>
          ) : null}

          <RichContent
            content={currentQuestion.stem}
            preserveLineBreaks
            className="text-base font-medium leading-relaxed text-slate-950 sm:text-lg dark:text-slate-50"
          />

          {currentQuestion.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={currentQuestion.imageUrl}
              alt={currentQuestion.imageAlt || "Question visual"}
              className="max-h-80 w-auto rounded-lg border bg-white object-contain"
            />
          ) : null}

          <div className="space-y-2.5 pt-2">
            {currentQuestion.options.map((opt) => {
              const selected = currentDraft?.selectedOptionIds.includes(opt.id) ?? false;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => selectOption(opt.id)}
                  className={`flex min-h-12 w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm transition-colors sm:text-base ${
                    selected
                      ? "border-emerald-600 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100"
                      : "border-slate-200 bg-white text-slate-900 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  }`}
                >
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold sm:h-7 sm:w-7 ${
                      selected
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-slate-300 dark:border-slate-600"
                    }`}
                  >
                    {opt.label}
                  </span>
                  <MathText
                    text={opt.text}
                    className="min-w-0 flex-1 wrap-anywhere leading-6 sm:leading-7"
                  />
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={clearResponse}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Clear Response
              </button>
              <button
                type="button"
                onClick={toggleMarkAndNext}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-900 hover:bg-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-200 dark:hover:bg-violet-900/60 dark:hover:text-violet-100 dark:focus-visible:ring-violet-400 dark:focus-visible:ring-offset-slate-900"
              >
                <BookmarkCheck className="h-3.5 w-3.5" />
                {currentDraft?.isMarkedForReview ? "Unmark" : "Mark for Review & Next"}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="min-h-11 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Previous
              </button>
              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => i + 1)}
                  className="min-h-11 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                >
                  Save &amp; Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => submitDialogRef.current?.showModal()}
                  className="min-h-11 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Finish &amp; Submit
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Desktop sticky palette */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
              Question Palette
            </h2>
            {renderPaletteGrid(false)}
          </div>
        </aside>
      </div>

      {/* Mobile palette dialog */}
      <dialog
        ref={paletteDialogRef}
        className="m-auto w-[min(92vw,24rem)] rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">Question Palette</h3>
          <button
            type="button"
            onClick={() => paletteDialogRef.current?.close()}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500"
          >
            Close
          </button>
        </div>
        {renderPaletteGrid(true)}
      </dialog>

      {/* Pause & exit dialog */}
      <dialog
        ref={exitDialogRef}
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <h3 className="text-base font-bold">Pause &amp; exit?</h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Your answers stay saved in this browser and the timer stops. Reopen the
          same paper or drill to continue where you left off.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => exitDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold dark:border-slate-700"
          >
            Continue Test
          </button>
          <button
            type="button"
            onClick={pauseAndExit}
            className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
          >
            Exit &amp; Save
          </button>
        </div>
      </dialog>

      {/* Submit confirmation dialog */}
      <dialog
        ref={submitDialogRef}
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <h3 className="text-base font-bold">Submit Test?</h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Review your status before final grading:
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
          <div>Answered: <strong>{counts.answered + counts.answeredMarked}</strong></div>
          <div>Marked (Unanswered): <strong>{counts.marked}</strong></div>
          <div>Not Answered: <strong>{counts.notAnswered}</strong></div>
          <div>Not Visited: <strong>{counts.notVisited}</strong></div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => submitDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold dark:border-slate-700"
          >
            Resume Test
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void performSubmit()}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {submitting ? "Grading..." : "Confirm Submit"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
