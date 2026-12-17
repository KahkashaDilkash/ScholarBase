"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Flag,
  Lightbulb,
  XCircle,
} from "lucide-react";
import { RichContent } from "@/components/content/RichContent";
import { MathText } from "@/components/content/MathText";
import { submitQuestionCorrection } from "@/app/actions/exam-prep";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/hooks/useUser";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";
import { MAX_CORRECTION_REASON, MAX_CORRECTION_TEXT } from "@/lib/constants";
import { Select } from "@/components/ui/Select";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { CharacterCounter } from "@/components/ui/CharacterCounter";

type CorrectionItem = {
  id: string;
  field: "ANSWER_KEY" | "STEM" | "OPTIONS" | "EXPLANATION" | "UNIT_TAG" | "OTHER";
  suggestedAnswerIds: string[];
  suggestedText?: string | null;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string | Date;
  user?: { name: string | null; handle: string | null } | null;
};

const CORRECTION_FIELD_LABELS: Record<CorrectionItem["field"], string> = {
  ANSWER_KEY: "Official Answer Key",
  STEM: "Question Stem",
  OPTIONS: "Option Text",
  EXPLANATION: "Explanation",
  UNIT_TAG: "Syllabus Unit",
  OTHER: "Other",
};

const CORRECTION_STATUS_CLASS: Record<CorrectionItem["status"], string> = {
  PENDING: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  APPROVED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  REJECTED: "bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200",
};

interface QuestionPracticeClientProps {
  question: {
    id: string;
    slug: string;
    stem: string;
    imageUrl?: string | null;
    imageAlt?: string | null;
    options: unknown;
    correctOptionIds: string[];
    answerStatus: "SINGLE" | "MULTIPLE" | "DROPPED";
    explanation?: string | null;
    attemptCount: number;
    correctCount: number;
    questionGroup?: {
      id: string;
      title?: string | null;
      stimulusText: string;
      imageUrl?: string | null;
      imageAlt?: string | null;
    } | null;
    prevSlug?: string | null;
    nextSlug?: string | null;
    pendingCorrections: number;
    corrections?: CorrectionItem[];
  };
}

export function QuestionPracticeClient({ question }: QuestionPracticeClientProps) {
  const { user } = useUser();
  const { openAuthModal } = useAuthModal();
  const { toast } = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [correctionField, setCorrectionField] = useState<
    "ANSWER_KEY" | "EXPLANATION" | "STEM" | "OPTIONS" | "UNIT_TAG" | "OTHER"
  >("ANSWER_KEY");
  const [suggestedAnswerIds, setSuggestedAnswerIds] = useState<string[]>([]);
  const [suggestedText, setSuggestedText] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [corrections, setCorrections] = useState<CorrectionItem[]>(
    question.corrections ?? [],
  );
  const [correctionCount, setCorrectionCount] = useState(
    question.pendingCorrections,
  );

  const options = normalizeQuestionOptions(question.options);
  const solveRate =
    question.attemptCount > 0
      ? Math.round((question.correctCount / question.attemptCount) * 100)
      : null;

  const toggleOption = (optId: string) => {
    if (question.answerStatus === "MULTIPLE") {
      setSelectedIds((prev) =>
        prev.includes(optId) ? prev.filter((id) => id !== optId) : [...prev, optId],
      );
    } else {
      setSelectedIds([optId]);
      setChecked(true);
    }
  };

  const handleOpenCorrection = () => {
    if (!user) {
      openAuthModal();
      return;
    }
    dialogRef.current?.showModal();
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await submitQuestionCorrection({
        questionId: question.id,
        field: correctionField,
        suggestedAnswerIds,
        suggestedText: suggestedText.trim() || null,
        reason: reason.trim(),
      });
      if (!res.success) {
        toast(res.error || "Could not submit correction.", "error");
        return;
      }
      toast("Correction submitted for review. Thank you!", "success");
      // Show the new suggestion immediately instead of waiting for a reload.
      setCorrections((prev) => [
        {
          id: `local-${Date.now()}`,
          field: correctionField,
          suggestedAnswerIds,
          suggestedText: suggestedText.trim() || null,
          reason: reason.trim(),
          status: "PENDING",
          createdAt: new Date().toISOString(),
          user: { name: "You", handle: null },
        },
        ...prev,
      ]);
      setCorrectionCount((count) => count + 1);
      setReason("");
      setSuggestedText("");
      setSuggestedAnswerIds([]);
      dialogRef.current?.close();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {question.questionGroup ? (
        <details
          open
          className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 dark:border-amber-800/60 dark:bg-amber-950/25"
        >
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-amber-950 dark:text-amber-200">
            <BookOpen className="h-4 w-4 shrink-0" />
            <span>
              {question.questionGroup.title || "Shared Reading Passage / Data Interpretation Stimulus"}
            </span>
          </summary>
          <div className="mt-3 space-y-3 border-t border-amber-200/60 pt-3 text-sm leading-relaxed text-slate-800 dark:border-amber-800/40 dark:text-slate-200">
            {question.questionGroup.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={question.questionGroup.imageUrl}
                alt={question.questionGroup.imageAlt || "Question stimulus figure"}
                className="max-h-96 w-auto rounded-xl border border-slate-200 bg-white object-contain dark:border-slate-700"
              />
            ) : null}
            <RichContent
              content={question.questionGroup.stimulusText}
              preserveLineBreaks
            />
          </div>
        </details>
      ) : null}

      <div className="space-y-4">
        <RichContent
          content={question.stem}
          preserveLineBreaks
          className="text-base font-medium leading-relaxed text-slate-950 dark:text-slate-50 sm:text-lg"
        />

        {question.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={question.imageUrl}
            alt={question.imageAlt || "Question diagram"}
            className="max-h-96 w-auto rounded-xl border border-slate-200 bg-white object-contain dark:border-slate-700"
          />
        ) : null}

        <div className="grid grid-cols-1 gap-3">
          {options.map((opt) => {
            const isSelected = selectedIds.includes(opt.id);
            const isCorrect = question.correctOptionIds.includes(opt.id);

            let cardStyle =
              "border-slate-200 bg-white text-slate-900 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
            if (checked) {
              if (isCorrect) {
                cardStyle =
                  "border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-100";
              } else if (isSelected && !isCorrect) {
                cardStyle =
                  "border-rose-500 bg-rose-50 text-rose-950 dark:border-rose-600 dark:bg-rose-950/40 dark:text-rose-100";
              }
            } else if (isSelected) {
              cardStyle =
                "border-slate-900 bg-slate-100 text-slate-950 dark:border-slate-200 dark:bg-slate-800 dark:text-white";
            }

            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => toggleOption(opt.id)}
                className={`flex min-h-12 items-start gap-3 rounded-xl border p-3.5 text-left text-sm transition-colors sm:text-base ${cardStyle}`}
              >
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current/30 text-xs font-bold sm:h-7 sm:w-7">
                  {opt.label}
                </span>
                <MathText
                  text={opt.text}
                  className="min-w-0 flex-1 wrap-anywhere leading-6 sm:leading-7"
                />
                {checked && isCorrect ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : null}
                {checked && isSelected && !isCorrect ? (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setChecked((prev) => !prev)}
              className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {checked ? "Hide Solution" : "Check Answer & Explanation"}
            </button>
            <button
              type="button"
              onClick={handleOpenCorrection}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Flag className="h-3.5 w-3.5" />
              Suggest Correction
              {correctionCount > 0 ? (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                  {correctionCount}
                </span>
              ) : null}
            </button>
          </div>

          {solveRate !== null ? (
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {solveRate}% of {question.attemptCount} scholars solved this correctly
            </span>
          ) : null}
        </div>
      </div>

      {checked ? (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/25">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-950 dark:text-emerald-200">
            <Lightbulb className="h-4 w-4 shrink-0" />
            <span>
              {question.answerStatus === "DROPPED"
                ? "Official Final Key: Dropped Question (full marks awarded)"
                : `Correct Option: (${question.correctOptionIds.join(", ") || "Pending"})`}
            </span>
          </div>
          {question.explanation ? (
            <RichContent
              content={question.explanation}
              preserveLineBreaks
              className="text-sm leading-relaxed text-slate-800 dark:text-slate-200"
            />
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No verified explanation yet. You can contribute one using “Suggest Correction” or discuss below.
            </p>
          )}
        </section>
      ) : null}

      {(question.prevSlug || question.nextSlug) ? (
        <nav
          aria-label="Paper question navigation"
          className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          {question.prevSlug ? (
            <Link
              href={`/learn/questions/${question.prevSlug}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              prefetch={false}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Previous Question
            </Link>
          ) : (
            <span />
          )}
          {question.nextSlug ? (
            <Link
              href={`/learn/questions/${question.nextSlug}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              prefetch={false}
            >
              Next Question
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </nav>
      ) : null}

      <dialog
        ref={dialogRef}
        className="m-auto max-h-[85vh] w-[min(92vw,32rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <form onSubmit={handleCorrectionSubmit} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Suggest Academic Correction</h3>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Close
            </button>
          </div>

          {corrections.length > 0 ? (
            <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950/60">
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Existing Suggestions ({corrections.length})
              </h4>
              <div className="max-h-48 space-y-2 overflow-y-auto">
                {corrections.map((correction) => (
                  <article
                    key={correction.id}
                    className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {CORRECTION_FIELD_LABELS[correction.field]}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${CORRECTION_STATUS_CLASS[correction.status]}`}
                      >
                        {correction.status}
                      </span>
                    </div>
                    {correction.suggestedAnswerIds.length > 0 ? (
                      <p className="mt-1 text-slate-600 dark:text-slate-300">
                        Proposed key: ({correction.suggestedAnswerIds.join(", ")})
                      </p>
                    ) : null}
                    {correction.suggestedText ? (
                      <p className="mt-1 line-clamp-3 wrap-anywhere text-slate-600 dark:text-slate-300">
                        {correction.suggestedText}
                      </p>
                    ) : null}
                    <p className="mt-1 line-clamp-2 wrap-anywhere text-slate-500 dark:text-slate-400">
                      Reason: {correction.reason}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      {correction.user?.name ||
                        (correction.user?.handle
                          ? `@${correction.user.handle}`
                          : "Scholar")}{" "}
                      · {new Date(correction.createdAt).toISOString().slice(0, 10)}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          <div className="space-y-1">
            <FieldLabel htmlFor="correction-field">What needs fixing?</FieldLabel>
            <Select
              id="correction-field"
              value={correctionField}
              onChange={(e) => setCorrectionField(e.target.value as typeof correctionField)}
            >
              <option value="ANSWER_KEY">Official Answer Key</option>
              <option value="EXPLANATION">Explanation / Solution</option>
              <option value="STEM">Question Stem / Formatting</option>
              <option value="OPTIONS">Option Text</option>
              <option value="UNIT_TAG">Syllabus Unit Tag</option>
              <option value="OTHER">Other</option>
            </Select>
          </div>

          {correctionField === "ANSWER_KEY" ? (
            <div className="space-y-1.5">
              <span className="text-xs font-semibold">Suggested Correct Option(s)</span>
              <div className="flex flex-wrap gap-2">
                {options.map((opt) => {
                  const active = suggestedAnswerIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setSuggestedAnswerIds((prev) =>
                          prev.includes(opt.id)
                            ? prev.filter((x) => x !== opt.id)
                            : [...prev, opt.id],
                        )
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        active
                          ? "border-slate-950 bg-slate-950 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950"
                          : "border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      Option ({opt.label})
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="suggested-text" className="font-semibold">
                  Suggested Replacement Text
                </label>
                <span className="text-slate-500">
                  {suggestedText.length}/{MAX_CORRECTION_TEXT}
                </span>
              </div>
              <textarea
                id="suggested-text"
                rows={4}
                maxLength={MAX_CORRECTION_TEXT}
                value={suggestedText}
                onChange={(e) => setSuggestedText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                placeholder="Write the corrected explanation, stem, or note..."
              />
            </div>
          )}

          <div className="space-y-1">
            <FieldLabel htmlFor="correction-reason">Reason / Reference</FieldLabel>
            <textarea
              id="correction-reason"
              required
              minLength={8}
              maxLength={MAX_CORRECTION_REASON}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="sb-input"
              placeholder="Cite NTA Final Answer Key, standard textbook, or calculation..."
            />
            <CharacterCounter value={reason.length} max={MAX_CORRECTION_REASON} />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950"
            >
              {submitting ? "Submitting..." : "Submit Correction"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
