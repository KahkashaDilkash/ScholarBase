"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Edit3,
  Lightbulb,
  Plus,
  XCircle,
} from "lucide-react";
import { RichContent } from "@/components/content/RichContent";
import { MathText } from "@/components/content/MathText";
import { useUser } from "@/hooks/useUser";
import { useAuthModal } from "@/components/interactions/AuthModal";
import {
  type LocalPracticeStatus,
  practiceStorageKey,
  readPracticeStatus,
  writePracticeStatus,
} from "@/lib/exam-prep/local-progress";
import { EXAM_TYPE_LABELS, QUESTION_TYPE_LABELS } from "@/lib/exam-prep/syllabus";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import {
  PracticeStatusBadge,
  PracticeStatusControls,
} from "@/components/exam-prep/PracticeStatusUi";
import {
  QuestionAnswersSection,
  type ExamQuestionAnswerItem,
} from "@/components/exam-prep/QuestionAnswersSection";

interface QuestionPracticeClientProps {
  question: {
    id: string;
    slug: string;
    examType: keyof typeof EXAM_TYPE_LABELS;
    questionType: keyof typeof QUESTION_TYPE_LABELS;
    questionNumber?: number | null;
    stem: string;
    imageUrl?: string | null;
    imageAlt?: string | null;
    options: unknown;
    correctOptionIds: string[];
    answerStatus: "SINGLE" | "MULTIPLE" | "DROPPED" | "UNANSWERED";
    explanation?: string | null;
    attemptCount: number;
    correctCount: number;
    totalAnswers?: number;
    subject?: { name: string; slug: string } | null;
    unit?: { unitNumber: number; title: string; slug: string } | null;
    paper?: { title: string; slug: string; year?: number | null; session?: string | null } | null;
    questionGroup?: {
      id: string;
      title?: string | null;
      stimulusText: string;
      imageUrl?: string | null;
      imageAlt?: string | null;
    } | null;
    prevSlug?: string | null;
    nextSlug?: string | null;
    answers?: ExamQuestionAnswerItem[];
  };
  returnTo?: string | null;
}

export function QuestionPracticeClient({
  question,
  returnTo,
}: QuestionPracticeClientProps) {
  const { user } = useUser();
  const { openAuthModal } = useAuthModal();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [answerComposerOpen, setAnswerComposerOpen] = useState(false);
  const [practiceStatus, setPracticeStatus] = useState<LocalPracticeStatus | null>(
    null,
  );

  const storageKey = practiceStorageKey(user?.id);

  useEffect(() => {
    setPracticeStatus(readPracticeStatus(storageKey, question.id));
  }, [storageKey, question.id]);

  const updatePracticeStatus = (next: LocalPracticeStatus | null) => {
    setPracticeStatus(next);
    writePracticeStatus(storageKey, question.id, next);
  };

  const answers = question.answers ?? [];
  const answerCount = Math.max(answers.length, question.totalAnswers ?? 0);
  const isUnanswered = question.answerStatus === "UNANSWERED";
  const hasOwnAnswer = Boolean(user && answers.some((a) => a.authorId === user.id));

  const options = normalizeQuestionOptions(question.options);
  const solveRate =
    question.attemptCount > 0
      ? Math.round((question.correctCount / question.attemptCount) * 100)
      : null;

  const toggleOption = (optId: string) => {
    if (isUnanswered) {
      setSelectedIds([optId]);
      if (!practiceStatus) updatePracticeStatus("attempted");
      return;
    }
    if (!practiceStatus) {
      updatePracticeStatus("attempted");
    }
    if (question.answerStatus === "MULTIPLE") {
      setSelectedIds((prev) =>
        prev.includes(optId) ? prev.filter((id) => id !== optId) : [...prev, optId],
      );
    } else {
      setSelectedIds([optId]);
      setChecked(true);
    }
  };

  const handleOpenAddAnswer = () => {
    if (!user) {
      openAuthModal();
      return;
    }
    setAnswerComposerOpen(true);
  };

  const examLabel = EXAM_TYPE_LABELS[question.examType] ?? question.examType;
  const currentQuestionUrl = withReturnTo(`/learn/questions/${question.slug}`, returnTo);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
          {examLabel}
        </span>
        {question.subject ? (
          <Link
            href={withReturnTo(`/learn/subjects/${question.subject.slug}`, returnTo)}
            className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            prefetch={false}
          >
            {question.subject.name}
          </Link>
        ) : null}
        {question.unit ? (
          <Link
            href={`/learn?tab=questions&subject=${question.subject?.slug ?? ""}&unit=${question.unit.slug}`}
            className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800 hover:border-emerald-300 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            prefetch={false}
          >
            Unit {question.unit.unitNumber}: {question.unit.title}
          </Link>
        ) : null}
        {question.paper ? (
          <Link
            href={withReturnTo(`/learn/papers/${question.paper.slug}`, currentQuestionUrl)}
            className="rounded-full border border-slate-200 px-2.5 py-0.5 text-slate-600 hover:underline dark:border-slate-700 dark:text-slate-300"
            prefetch={false}
          >
            {question.paper.session ?? question.paper.year ?? question.paper.title}
            {question.questionNumber ? ` · Q${question.questionNumber}` : ""}
          </Link>
        ) : null}
        <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-slate-500 dark:border-slate-700 dark:text-slate-300">
          {QUESTION_TYPE_LABELS[question.questionType]}
        </span>
        {question.questionGroup ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            <BookOpen className="h-3 w-3" />
            Includes Passage / DI
          </span>
        ) : null}
        {isUnanswered ? (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            Needs Answer
          </span>
        ) : null}
        {answerCount > 0 ? (
          <a
            href="#community-answers"
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300"
          >
            {answerCount} {answerCount === 1 ? "answer" : "answers"}
          </a>
        ) : null}
        <PracticeStatusBadge status={practiceStatus} />
      </div>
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
              normalizeExamContent
            />
          </div>
        </details>
      ) : null}

      <div className="space-y-4">
        <RichContent
          content={question.stem}
          preserveLineBreaks
          normalizeExamContent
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

        {options.length > 0 ? (
          <div className="grid grid-cols-1 gap-3">
            {options.map((opt) => {
              const isSelected = selectedIds.includes(opt.id);
              const isCorrect = question.correctOptionIds.includes(opt.id);

              let cardStyle =
                "border-slate-200 bg-white text-slate-900 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
              if (!isUnanswered && checked) {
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
                  {!isUnanswered && checked && isCorrect ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  ) : null}
                  {!isUnanswered && checked && isSelected && !isCorrect ? (
                    <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {isUnanswered ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/25 dark:text-amber-200">
            <span className="font-semibold">Needs Answer:</span> No official answer key is set yet, so this question is excluded from timed CBT mocks. Contribute your solution below.
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {!isUnanswered ? (
              <button
                type="button"
                onClick={() => {
                  if (!checked && !practiceStatus) {
                    updatePracticeStatus("attempted");
                  }
                  setChecked((prev) => !prev);
                }}
                className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
              >
                {checked ? "Hide Solution" : "Check Answer & Explanation"}
              </button>
            ) : null}
            {(checked || practiceStatus) ? (
              <PracticeStatusControls
                status={practiceStatus}
                onChange={updatePracticeStatus}
              />
            ) : null}
            <button
              type="button"
              onClick={handleOpenAddAnswer}
              className={
                isUnanswered
                  ? "inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                  : "inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              }
            >
              {hasOwnAnswer ? (
                <>
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit Your Answer
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  Add Answer
                </>
              )}
              {answers.length > 0 ? (
                <span
                  className={
                    isUnanswered
                      ? "rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-bold dark:bg-slate-950/20"
                      : "rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  }
                >
                  {answers.length}
                </span>
              ) : null}
            </button>
          </div>

          {!isUnanswered && solveRate !== null ? (
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {solveRate}% of {question.attemptCount} scholars solved this correctly
            </span>
          ) : null}
        </div>
      </div>

      {!isUnanswered && checked ? (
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
              normalizeExamContent
              className="text-sm leading-relaxed text-slate-800 dark:text-slate-200"
            />
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No verified explanation yet. You can contribute one using “Add Answer” below or join the discussion.
            </p>
          )}
        </section>
      ) : null}

      <QuestionAnswersSection
        questionId={question.id}
        questionSlug={question.slug}
        options={options}
        initialAnswers={answers}
        composerOpen={answerComposerOpen}
        onComposerOpenChange={setAnswerComposerOpen}
      />

      {(question.prevSlug || question.nextSlug) ? (
        <nav
          aria-label="Paper question navigation"
          className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          {question.prevSlug ? (
            <Link
              href={withReturnTo(`/learn/questions/${question.prevSlug}`, returnTo)}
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
              href={withReturnTo(`/learn/questions/${question.nextSlug}`, returnTo)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              prefetch={false}
            >
              Next Question
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
