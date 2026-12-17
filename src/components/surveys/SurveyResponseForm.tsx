"use client";

import { reportError } from "@/lib/report-error";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { submitSurveyResponse } from "@/app/actions/surveys";
import { useToast } from "@/components/ui/Toast";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { Loader2, PencilLine, RefreshCw } from "lucide-react";
import { computeSkippedQuestionIds,
  seededShuffle,
  hashString,
} from "@/lib/surveys/logic";
import { buildSurveyPages } from "@/lib/surveys/pages";
import { scrollToElementTop } from "@/lib/scroll";
import { SurveySectionHeader } from "./SurveySectionHeader";
import { SurveyConsentGate } from "./SurveyConsentGate";
import { SurveyQuestionCard } from "./SurveyQuestionCard";
import { SurveyPager } from "./SurveyPager";
import { TurnstileWidget, type TurnstileWidgetHandle } from "@/components/ui/TurnstileWidget";
import {
  SURVEY_RESPONSE_TURNSTILE_ACTION,
  TURNSTILE_FAILED_MESSAGE,
  TURNSTILE_INCOMPLETE_MESSAGE,
  TURNSTILE_SITE_KEY,
  TURNSTILE_UNAVAILABLE_MESSAGE,
} from "@/constants/turnstile";
import type { SkipRule, SurveyBlock } from "@/types/survey";

type Answer = {
  id: string;
  questionId: string;
  value: unknown;
};

type Response = {
  id: string;
  isAnonymous: boolean;
  consentedAt: Date | string | null;
  answers: Answer[];
} | null;

type Question = {
  id: string;
  type: string;
  title: string;
  required: boolean;
  order: number;
  minValue: number | null;
  maxValue: number | null;
  shuffleOptions?: boolean;
  skipLogic?: SkipRule[] | null;
  columnLabels?: string[] | null;
  matrixMode?: "SINGLE" | "MULTIPLE";
  blockId?: string | null;
  options: Array<{ id: string; value: string; label: string; order: number }>;
};

type SurveyPrivacy = "ANONYMOUS" | "NON_ANONYMOUS" | "HYBRID";

export function SurveyResponseForm({
  surveyId,
  questions,
  blocks = [],
  privacy,
  hasResponded,
  response,
  consentRequired = false,
  consentText,
  isGuest = false,
  loginRequired = true,
}: {
  surveyId: string;
  questions: Question[];
  blocks?: SurveyBlock[];
  privacy: SurveyPrivacy;
  hasResponded: boolean;
  response: Response;
  consentRequired?: boolean;
  consentText?: string | null;
  isGuest?: boolean;
  loginRequired?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { openAuthModal } = useAuthModal();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(isGuest || privacy === "ANONYMOUS");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [draftRestored, setDraftRestored] = useState(false);
  const [hasHydrated, setHasHydrated] = useState(false);
  const [guestSubmitted, setGuestSubmitted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  // Guests only face a challenge when the survey actually accepts guests; a
  // login-required survey rejects them server-side before Turnstile runs.
  const needsTurnstile = isGuest && !loginRequired;
  const [page, setPage] = useState(0);
  const draftKey = `draft_survey_response_${surveyId}`;
  const activeQuestionIds = useMemo(
    () => new Set(questions.map((question) => question.id)),
    [questions],
  );

  // Initialize consented from DB response (consentedAt field) so it's
  // prefilled on the very first render when editing; draft-restored consent
  // still happens in the hydration effect for the new-response flow.
  const [consented, setConsented] = useState(() => {
    if (response) return response.consentedAt !== null;
    return false;
  });

  // Randomization seed: generated once per mount, stored on the response so
  // the exact shuffled order a respondent saw is reconstructible. Set in an
  // effect to avoid SSR/CSR hydration mismatches (unshuffled on the server).
  const [seed, setSeed] = useState<number | null>(null);
  const mountedAtRef = useRef<number | null>(null);
  useEffect(() => {
    mountedAtRef.current = Date.now();
    setSeed(Math.floor(Math.random() * 2 ** 31) + 1);
  }, []);

  // Option randomization (order-bias control): per-question display order.
  const optionsByQuestion = useMemo(() => {
    const map = new Map<string, typeof questions[number]["options"]>();
    for (const question of questions) {
      map.set(
        question.id,
        question.shuffleOptions && seed !== null
          ? seededShuffle(question.options, (seed ^ hashString(question.id)) >>> 0)
          : question.options,
      );
    }
    return map;
  }, [questions, seed]);

  // Block randomization: shuffle question order within blocks flagged
  // randomizeOrder, preserving each block's position in the survey.
  const orderedQuestions = useMemo(() => {
    if (seed === null || blocks.length === 0) return questions;
    const randomizedBlocks = new Map(
      blocks
        .filter((b) => b.randomizeOrder)
        .map((b) => [b.id, seededShuffle(
          questions.filter((q) => q.blockId === b.id),
          (seed ^ hashString(b.id)) >>> 0,
        )]),
    );
    if (randomizedBlocks.size === 0) return questions;
    const emitted = new Set<string>();
    const result: Question[] = [];
    for (const question of questions) {
      if (emitted.has(question.id)) continue;
      const randomized = question.blockId
        ? randomizedBlocks.get(question.blockId)
        : undefined;
      if (randomized) {
        for (const q of randomized) {
          if (!emitted.has(q.id)) {
            emitted.add(q.id);
            result.push(q);
          }
        }
      } else {
        emitted.add(question.id);
        result.push(question);
      }
    }
    return result;
  }, [questions, blocks, seed]);

  // Skip-logic visibility, re-evaluated on every answer change. The server
  // re-validates the same rules on submit (shared logic module).
  const skippedQuestionIds = useMemo(
    () =>
      questions.some((q) => q.skipLogic != null)
        ? computeSkippedQuestionIds(questions, (id) => {
            const raw = answers[id];
            if (raw === undefined) return undefined;
            try {
              return JSON.parse(raw);
            } catch {
              return raw;
            }
          })
        : new Set<string>(),
    [questions, answers],
  );
  const visibleQuestions = useMemo(
    () => orderedQuestions.filter((q) => !skippedQuestionIds.has(q.id)),
    [orderedQuestions, skippedQuestionIds],
  );

  // Pagination mirrors the builder preview exactly: visible-only questions
  // grouped by the shared builder, so sections get their own page each and
  // section-free questions fill 3-per-page General runs.
  const contentPages = useMemo(
    () => buildSurveyPages(visibleQuestions, blocks),
    [blocks, visibleQuestions],
  );
  const hasConsentPage = consentRequired;
  const pageCount = contentPages.length + (hasConsentPage ? 1 : 0);
  const isConsentPage = hasConsentPage && page === 0;
  const contentPageIndex = page - (hasConsentPage ? 1 : 0);
  const [consentError, setConsentError] = useState(false);
  const currentPage = isConsentPage ? null : contentPages[contentPageIndex] ?? null;

  useEffect(() => {
    if (pageCount === 0) {
      if (page !== 0) setPage(0);
      return;
    }
    if (page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  // Page swap unmounts the old questions and mounts the new ones, so the
  // browser keeps the previous scroll offset. Without this the respondent
  // lands mid-form (or past the end of a short page) instead of at the first
  // question of the page they just advanced to. The anchor div is rendered
  // below, so the effect (post-commit) always sees a live node.
  const pageAnchorRef = useRef<HTMLDivElement | null>(null);
  const hasMountedPageRef = useRef(false);
  useEffect(() => {
    if (!hasMountedPageRef.current) {
      hasMountedPageRef.current = true;
      return;
    }
    scrollToElementTop(pageAnchorRef.current);
  }, [page]);

  const pageComplete = (qs: Question[]) =>
    qs.every((q) => {
      if (!q.required) return true;
      if (q.type === "MATRIX_LIKERT") {
        const filled = answers[q.id]
          ? Object.values(JSON.parse(answers[q.id]) as Record<string, number | number[]>).filter((answer) =>
              Array.isArray(answer) ? answer.length > 0 : Number.isInteger(answer),
            ).length
          : 0;
        return filled >= q.options.length;
      }
      return answers[q.id] !== undefined && answers[q.id] !== "";
    });

  const goNext = () => {
    if (isConsentPage) {
      if (!consented) {
        setConsentError(true);
        return;
      }
      setConsentError(false);
      setPage(1);
      return;
    }
    const currentQ = contentPages[contentPageIndex]?.questions;
    if (!currentQ || !pageComplete(currentQ)) return;
    if (contentPageIndex === contentPages.length - 1) {
      // Last page - submit will handle validation
      return;
    }
    setPage(page + 1);
  };

  const goBack = () => {
    setPage(Math.max(0, page - 1));
  };

  const currentQuestions =
    isConsentPage ? [] : currentPage?.questions ?? [];

  // Hydrate form state from the saved response (DB) or the local draft.
  // Mark hydration complete so the save effect below does not clobber the
  // restored values with the initial empty state on mount.
  useEffect(() => {
    if (response) {
      const initialAnswers = response.answers.reduce(
        (acc, answer) => {
          if (activeQuestionIds.has(answer.questionId)) {
            // FIX: If Prisma returns an array, stringify it so our internal state stays happy
            acc[answer.questionId] = typeof answer.value === 'string' 
              ? answer.value 
              : JSON.stringify(answer.value);
          }
          return acc;
        },
        {} as Record<string, string>,
      );
      setAnswers(initialAnswers);
      setIsAnonymous(response.isAnonymous);
      setConsented(response.consentedAt !== null);
      setDraftRestored(false);
    } else {
      if (isGuest) setIsAnonymous(true);
      try {
        const saved = localStorage.getItem(draftKey);
        if (saved) {
          const { answers: savedAnswers, isAnonymous: savedIsAnonymous, consented: savedConsented } =
            JSON.parse(saved);
          const activeSavedAnswers = Object.fromEntries(
            Object.entries(savedAnswers ?? {}).filter(
              ([questionId, value]) => activeQuestionIds.has(questionId) && typeof value === "string",
            ),
          ) as Record<string, string>;
          if (Object.keys(activeSavedAnswers).length > 0) {
            setAnswers(activeSavedAnswers);
            setDraftRestored(true);
          }
          if (!isGuest && savedIsAnonymous !== null && savedIsAnonymous !== undefined) {
            setIsAnonymous(savedIsAnonymous);
          }
          if (savedConsented !== null && savedConsented !== undefined) {
            setConsented(savedConsented);
          }
        }
      } catch {
        // ignore
      }
    }
    setHasHydrated(true);
  }, [response, draftKey, privacy, activeQuestionIds, isGuest]);

  // Persist answers to the local draft once hydrated, and only when there is
  // no submitted response from the DB (editing uses the DB record directly).
  useEffect(() => {
    if (!response && hasHydrated) {
      try {
        const dataToSave = { answers, isAnonymous, consented };
        localStorage.setItem(draftKey, JSON.stringify(dataToSave));
      } catch {
        // ignore
      }
    }
  }, [answers, isAnonymous, consented, draftKey, response, hasHydrated]);

  const handleAnswerChange = (questionId: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const handleCheckboxChange = (
    questionId: string,
    optionValue: string,
    checked: boolean,
  ) => {
    const current = answers[questionId] ? JSON.parse(answers[questionId]) : [];
    const updated = checked
      ? [...current, optionValue]
      : current.filter((v: string) => v !== optionValue);
    setAnswers((prev) => ({ ...prev, [questionId]: JSON.stringify(updated) }));
  };

  // MATRIX_LIKERT answers: { [rowOptionValue]: columnIndex(1-based) } stored
  // as a JSON string, consistent with other multi-value answers.
  const handleMatrixChange = (
    questionId: string,
    rowValue: string,
    columnIndex: number,
    checked: boolean,
  ) => {
    const current = answers[questionId]
      ? (JSON.parse(answers[questionId]) as Record<string, number | number[]>)
      : {};
    const question = questions.find((item) => item.id === questionId);
    const nextValue = question?.matrixMode === "MULTIPLE"
      ? (() => {
          const selected = Array.isArray(current[rowValue]) ? current[rowValue] : [];
          return checked
            ? [...selected, columnIndex].sort((a, b) => a - b)
            : selected.filter((index) => index !== columnIndex);
        })()
      : columnIndex;
    setAnswers((prev) => ({
      ...prev,
      [questionId]: JSON.stringify({ ...current, [rowValue]: nextValue }),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (consentRequired && !consented) {
      toast("Please accept the consent form to continue.", "error");
      return;
    }

    // Validate required answers against VISIBLE questions only — a question
    // hidden by skip logic is not applicable and must not block submission.
    for (const q of visibleQuestions) {
      if (!q.required) continue;
      if (q.type === "MATRIX_LIKERT") {
        const filled = answers[q.id]
          ? Object.values(JSON.parse(answers[q.id]) as Record<string, number | number[]>).filter((answer) =>
              Array.isArray(answer) ? answer.length > 0 : Number.isInteger(answer),
            ).length
          : 0;
        if (filled < q.options.length) {
          toast(`Please answer all rows of: "${q.title}"`, "error");
          return;
        }
      } else if (!answers[q.id]) {
        toast(`Please answer: "${q.title}"`, "error");
        return;
      }
    }

    if (needsTurnstile && (!TURNSTILE_SITE_KEY || !turnstileToken)) {
      toast(
        TURNSTILE_SITE_KEY
          ? TURNSTILE_INCOMPLETE_MESSAGE
          : TURNSTILE_UNAVAILABLE_MESSAGE,
        "error",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.set("isAnonymous", String(isAnonymous));
      if (needsTurnstile) formData.set("turnstileToken", turnstileToken);
      formData.set(
        "startedAt",
        mountedAtRef.current
          ? new Date(mountedAtRef.current).toISOString()
          : new Date().toISOString(),
      );
      if (seed !== null) formData.set("seed", String(seed));
      if (consentRequired) formData.set("consented", String(consented));
      formData.set(
        "answers",
        JSON.stringify(
          visibleQuestions
            .filter((q) => answers[q.id] !== undefined && answers[q.id] !== "")
            .map((q) => ({ questionId: q.id, value: answers[q.id] })),
        ),
      );

      const result = await submitSurveyResponse(formData, surveyId);
      if ("error" in result) {
        if (result.error === "UNAUTHORIZED") {
          openAuthModal();
        } else if (result.error) {
          toast(result.error, "error");
          if (result.error === TURNSTILE_FAILED_MESSAGE) {
            turnstileRef.current?.reset();
          }
        }
        return;
      }
      if (result.success) {
        toast("Response submitted successfully!", "success");
        try {
          localStorage.removeItem(draftKey);
        } catch {
          // ignore
        }
        turnstileRef.current?.reset();
        // A guest has no saved row to refresh into, so show a confirmation with
        // a "submit another response" action instead of resetting to the same
        // filled form (which invites an accidental duplicate).
        if (isGuest) {
          setGuestSubmitted(true);
          return;
        }
        router.refresh();
      }
    } catch (err) {
      reportError("Failed to submit response:", err);
      toast("Failed to submit response. Please try again.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (guestSubmitted) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center dark:border-emerald-500/30 dark:bg-emerald-500/10">
        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          Thanks — your response was recorded.
        </p>
        <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
          You responded without an account, so this response cannot be edited
          later.
        </p>
        <button
          type="button"
          className="sb-button-soft mt-4"
          onClick={() => {
            setAnswers({});
            setConsentError(false);
            setPage(0);
            if (consentRequired) setConsented(false);
            setGuestSubmitted(false);
          }}
        >
          Submit another response
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-8">
      {/* Status banner: editing previous response / draft restored */}
      {response ? (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 flex items-start gap-3 dark:border-blue-500/30 dark:bg-blue-500/10">
          <PencilLine className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">
              You are editing your previous response.
            </p>
            <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
              Any changes you make will replace your earlier submission.
            </p>
          </div>
        </div>
      ) : draftRestored ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <RefreshCw className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
              Draft restored.
            </p>
            <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">
              Your unsaved answers were restored from a previous session.
            </p>
          </div>
        </div>
      ) : null}

      {/* Privacy selection for HYBRID — guests are always anonymous */}
      {privacy === "HYBRID" && !isGuest && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800/30">
          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">
            Response Privacy
          </h3>
          <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
            <label
              className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border p-4 transition sm:flex-1 ${
                !isAnonymous
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30 dark:border-blue-400/50"
                  : "border-slate-200 dark:border-slate-700"
              }`}
            >
              <input
                type="radio"
                name="isAnonymous"
                checked={!isAnonymous}
                onChange={() => setIsAnonymous(false)}
                className="h-4 w-4 text-blue-600"
              />
              <div>
                <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Non-anonymous
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Your name will be visible
                </span>
              </div>
            </label>
            <label
              className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border p-4 transition sm:flex-1 ${
                isAnonymous
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30 dark:border-blue-400/50"
                  : "border-slate-200 dark:border-slate-700"
              }`}
            >
              <input
                type="radio"
                name="isAnonymous"
                checked={isAnonymous}
                onChange={() => setIsAnonymous(true)}
                className="h-4 w-4 text-blue-600"
              />
              <div>
                <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Anonymous
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Your identity stays hidden
                </span>
              </div>
            </label>
          </div>
        </div>
      )}

      {(isGuest || privacy === "ANONYMOUS") && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-500/30 dark:bg-amber-500/10">
          <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
            {isGuest
              ? "You're responding without an account. Your response is anonymous and cannot be edited later."
              : "🔒 This survey is anonymous. Your identity will not be recorded."}
          </p>
        </div>
      )}

      {!isGuest && privacy === "NON_ANONYMOUS" && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-center dark:border-blue-500/30 dark:bg-blue-500/10">
          <p className="text-sm font-medium text-blue-700 dark:text-blue-300">
            📝 This survey is non-anonymous. Your responses will be linked to
            your profile.
          </p>
        </div>
      )}

      {/* Progress bar */}
      {pageCount > 1 && (
        <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-700">
          <div
            className="h-3 rounded-full bg-blue-500 transition-all"
            style={{ width: `${Math.round(((page + 1) / pageCount) * 100)}%` }}
          />
        </div>
      )}

      {/* Page indicator */}
      {pageCount > 1 && (
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 text-center">
          Page {page + 1} of {pageCount}
        </p>
      )}

      {/* Scroll target for page changes. Sits directly above the section
          header so the header and the first question are both in view. */}
      <div ref={pageAnchorRef} aria-hidden="true" />

      {!isConsentPage && currentPage?.title && (
        <SurveySectionHeader
          title={currentPage.title}
          sectionIndex={currentPage.sectionIndex}
          sectionCount={currentPage.sectionCount}
        />
      )}

      {/* IRB CONSENT GATE: shown as first page when required and not yet consented */}
      {isConsentPage && (
        <SurveyConsentGate
          consentText={consentText}
          consented={consented}
          consentError={consentError}
          onChange={(checked) => {
            setConsented(checked);
            if (checked) setConsentError(false);
          }}
        />
      )}

      {/* Questions (paginated, visible only — skip logic hides non-applicable ones) */}
      {!isConsentPage && currentQuestions.map((q) => (
        <SurveyQuestionCard
          key={q.id}
          question={q}
          number={visibleQuestions.findIndex((question) => question.id === q.id) + 1}
          value={answers[q.id] || ""}
          options={optionsByQuestion.get(q.id) ?? q.options}
          onChange={(value) => handleAnswerChange(q.id, value)}
          onCheckboxChange={(optionValue, checked) =>
            handleCheckboxChange(q.id, optionValue, checked)
          }
          onMatrixChange={(rowValue, columnIndex, checked) =>
            handleMatrixChange(q.id, rowValue, columnIndex, checked)
          }
        />
      ))}

      {/* Cloudflare Turnstile: guests only, and only for surveys that accept
          them. Signed-in scholars never see it. */}
      {needsTurnstile && (
        <TurnstileWidget
          ref={turnstileRef}
          action={SURVEY_RESPONSE_TURNSTILE_ACTION}
          onTokenChange={setTurnstileToken}
          className="flex justify-center"
        />
      )}

      {/* Pagination controls. The pager must also render on the consent page,
          otherwise `consentRequired` hides every advance control and the
          respondent can never reach the questions. Next stays enabled there so
          `goNext` can surface the inline consent error. */}
      {pageCount > 1 && (
        <SurveyPager
          onBack={goBack}
          onNext={goNext}
          backDisabled={page === 0}
          submit={!isConsentPage && contentPageIndex === contentPages.length - 1}
          submitLabel={`Submit Response${hasResponded ? " (Update)" : ""}`}
          submitting={isSubmitting}
        >
          {currentQuestions.length > 0 && (
            <span>
              Question{" "}
              {Math.min(
                ...currentQuestions.map(
                  (question) =>
                    visibleQuestions.findIndex((visible) => visible.id === question.id) + 1,
                ),
              )}
              –
              {Math.max(
                ...currentQuestions.map(
                  (question) =>
                    visibleQuestions.findIndex((visible) => visible.id === question.id) + 1,
                ),
              )}{" "}
              of {visibleQuestions.length}
            </span>
          )}
        </SurveyPager>
      )}

      {/* Submit button for single-page surveys (no pagination) */}
      {pageCount <= 1 && (
        <button
          type="submit"
          disabled={isSubmitting}
          className="sb-button-accent w-full justify-center py-4 text-base"
        >
          {isSubmitting ? (
            <span className="flex items-center gap-2">
              <Loader2 className="animate-spin h-5 w-5" />
              Submitting...
            </span>
          ) : (
            `Submit Response${hasResponded ? " (Update)" : ""}`
          )}
        </button>
      )}
    </form>
  );
}
