"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Award,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  RotateCcw,
  Target,
  Trophy,
  XCircle,
} from "lucide-react";
import { RichContent } from "@/components/content/RichContent";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";

interface ResultProps {
  attempt: {
    id: string;
    paperId?: string | null;
    subjectId?: string | null;
    unitId?: string | null;
    score: number;
    maxScore: number;
    accuracy: number;
    attemptedCount: number;
    correctCount: number;
    incorrectCount: number;
    totalQuestions: number;
    timeTakenSeconds: number;
    paper?: { title: string; slug: string } | null;
    subject?: { name: string; slug: string } | null;
    unit?: { unitNumber: number; title: string } | null;
    responses: Array<{
      id: string;
      selectedOptionIds: string[];
      isCorrect: boolean | null;
      isMarkedForReview?: boolean;
      question: {
        id: string;
        slug: string;
        questionNumber: number | null;
        stem: string;
        options: unknown;
        correctOptionIds: string[];
        answerStatus: string;
        explanation?: string | null;
        marks: number;
        unit?: { unitNumber: number; title: string } | null;
      };
    }>;
  };
  rankSummary: {
    rank: number;
    totalParticipants: number;
    percentile: number;
  } | null;
  leaderboard: Array<{
    attemptId: string;
    userId: string;
    name: string | null;
    handle: string | null;
    score: number;
    maxScore: number;
    accuracy: number;
    timeTakenSeconds: number;
    rank: number;
  }>;
}

export function MockResultView({ attempt, rankSummary, leaderboard }: ResultProps) {
  const [filter, setFilter] = useState<
    "all" | "incorrect" | "correct" | "unattempted" | "marked"
  >("all");

  const filteredResponses = attempt.responses.filter((r) => {
    if (filter === "correct") return r.isCorrect === true;
    if (filter === "incorrect") return r.isCorrect === false;
    if (filter === "unattempted") return r.isCorrect === null;
    if (filter === "marked") return Boolean(r.isMarkedForReview);
    return true;
  });

  const filterCounts = {
    all: attempt.responses.length,
    incorrect: attempt.responses.filter((r) => r.isCorrect === false).length,
    correct: attempt.responses.filter((r) => r.isCorrect === true).length,
    unattempted: attempt.responses.filter((r) => r.isCorrect === null).length,
    marked: attempt.responses.filter((r) => Boolean(r.isMarkedForReview)).length,
  };

  const retakeHref = attempt.paperId
    ? `/learn/mock/${attempt.paperId}?fresh=1`
    : (() => {
        const qs = new URLSearchParams();
        if (attempt.subjectId) qs.set("subjectId", attempt.subjectId);
        if (attempt.unitId) qs.set("unitId", attempt.unitId);
        qs.set("count", String(Math.max(5, attempt.totalQuestions || 25)));
        qs.set("fresh", "1");
        return `/learn/mock/practice?${qs.toString()}`;
      })();

  const returnToScorecard = `/learn/mock/attempt/${attempt.id}`;
  const mins = Math.floor(attempt.timeTakenSeconds / 60);
  const secs = attempt.timeTakenSeconds % 60;

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            CBT Mock Scorecard
          </p>
          <h1 className="text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl">
            {attempt.paper?.title ??
              (attempt.unit
                ? `Unit ${attempt.unit.unitNumber}: ${attempt.unit.title}`
                : attempt.subject?.name ?? "Practice Test")}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={retakeHref}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
            prefetch={false}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try Again
          </Link>
          <Link
            href="/learn?tab=mocks"
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            prefetch={false}
          >
            Back to CBT Mocks
          </Link>
        </div>
      </div>

      {/* Metrics grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Award className="h-4 w-4 text-emerald-600" /> Score
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            {attempt.score} <span className="text-sm font-normal text-slate-500">/ {attempt.maxScore}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Target className="h-4 w-4 text-sky-600" /> Accuracy
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            {attempt.accuracy}%
          </p>
          <p className="text-[11px] text-slate-500">
            {attempt.correctCount} right · {attempt.incorrectCount} wrong
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="h-4 w-4 text-amber-600" /> Time Taken
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            {mins}m {secs}s
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Trophy className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            <span>Rank</span>
            {!rankSummary ? (
              <InfoTooltip message="This attempt isn't ranked on a public leaderboard because it was generated as a Custom Drill (a tailored practice set) rather than a standardized fixed paper." />
            ) : null}
          </div>
          {rankSummary ? (
            <>
              <p className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">
                #{rankSummary.rank}{" "}
                <span className="text-sm font-normal text-slate-500">
                  / {rankSummary.totalParticipants}
                </span>
              </p>
              <p className="text-[11px] text-slate-500">
                {rankSummary.percentile} percentile
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold text-slate-600 dark:text-slate-300">
              Custom Drill
            </p>
          )}
        </div>
      </div>

      {/* Leaderboard */}
      {leaderboard.length > 0 ? (
        <section className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Trophy className="h-4 w-4 text-amber-500" />
            Paper Leaderboard (Top 10)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Scholar</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Accuracy</th>
                  <th className="py-2">Time</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => (
                  <tr
                    key={row.attemptId}
                    className={`border-b border-slate-100 last:border-0 dark:border-slate-800/60 ${
                      row.attemptId === attempt.id ? "bg-emerald-50/70 font-semibold dark:bg-emerald-950/30" : ""
                    }`}
                  >
                    <td className="py-2.5 pr-3">#{row.rank}</td>
                    <td className="py-2.5 pr-3">
                      <Link href={`/scholars/${row.userId}`} className="hover:underline" prefetch={false}>
                        {row.name || row.handle || "Scholar"}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3">
                      {row.score}/{row.maxScore}
                    </td>
                    <td className="py-2.5 pr-3">{row.accuracy}%</td>
                    <td className="py-2.5">
                      {Math.floor(row.timeTakenSeconds / 60)}m {row.timeTakenSeconds % 60}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Solution breakdown */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            Question-by-Question Review
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {(["all", "incorrect", "correct", "unattempted", "marked"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                  filter === tab
                    ? "bg-slate-950 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                    : "border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {tab} ({filterCounts[tab]})
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {filteredResponses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {filter === "incorrect"
                ? "No incorrect answers in this attempt — excellent work!"
                : filter === "correct"
                  ? "No correct answers in this attempt yet. Review the explanations and retry."
                  : filter === "unattempted"
                    ? "All questions were attempted. Nothing left unanswered!"
                    : filter === "marked"
                      ? "No questions were marked for review in this attempt."
                      : "No responses recorded for this attempt."}
            </div>
          ) : null}
          {filteredResponses.map((resp, idx) => {
            const q = resp.question;
            const opts = normalizeQuestionOptions(q.options);
            return (
              <article
                key={resp.id}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">Q{q.questionNumber ?? idx + 1}</span>
                    {resp.isCorrect === true ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Correct
                      </span>
                    ) : resp.isCorrect === false ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                        <XCircle className="h-3.5 w-3.5" /> Incorrect
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        Unattempted
                      </span>
                    )}
                    {resp.isMarkedForReview ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                        <BookmarkCheck className="h-3 w-3" /> Marked for Review
                      </span>
                    ) : null}
                    {q.unit ? (
                      <span className="text-slate-500 dark:text-slate-400">
                        Unit {q.unit.unitNumber}: {q.unit.title}
                      </span>
                    ) : null}
                  </div>
                  <Link
                    href={withReturnTo(`/learn/questions/${q.slug}`, returnToScorecard)}
                    className="font-semibold text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
                    prefetch={false}
                  >
                    Open discussion →
                  </Link>
                </div>

                <RichContent content={q.stem} compact={true} className="text-sm" />

                <div className="grid gap-1.5 text-xs sm:grid-cols-2">
                  {opts.map((opt) => {
                    const picked = resp.selectedOptionIds.includes(opt.id);
                    const right = q.correctOptionIds.includes(opt.id);
                    return (
                      <div
                        key={opt.id}
                        className={`rounded-lg border px-2.5 py-1.5 ${
                          right
                            ? "border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100"
                            : picked
                              ? "border-rose-400 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100"
                              : "border-slate-200 dark:border-slate-700"
                        }`}
                      >
                        <strong>({opt.label})</strong> {opt.text}
                      </div>
                    );
                  })}
                </div>

                {q.explanation ? (
                  <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                    <RichContent content={q.explanation} compact={true} />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
