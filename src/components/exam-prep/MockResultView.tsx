"use client";

import Link from "next/link";
import { useState } from "react";
import { Award, CheckCircle2, Clock, Target, Trophy, XCircle } from "lucide-react";
import { RichContent } from "@/components/content/RichContent";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";

interface ResultProps {
  attempt: {
    id: string;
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
  const [filter, setFilter] = useState<"all" | "incorrect" | "correct" | "unattempted">("all");

  const filteredResponses = attempt.responses.filter((r) => {
    if (filter === "correct") return r.isCorrect === true;
    if (filter === "incorrect") return r.isCorrect === false;
    if (filter === "unattempted") return r.isCorrect === null;
    return true;
  });

  const mins = Math.floor(attempt.timeTakenSeconds / 60);
  const secs = attempt.timeTakenSeconds % 60;

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            CBT Mock Scorecard
          </p>
          <h1 className="text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl">
            {attempt.paper?.title ??
              (attempt.unit
                ? `Unit ${attempt.unit.unitNumber}: ${attempt.unit.title}`
                : attempt.subject?.name ?? "Practice Test")}
          </h1>
        </div>
        <Link
          href="/learn?tab=mocks"
          className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          prefetch={false}
        >
          Back to CBT Mocks
        </Link>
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
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Trophy className="h-4 w-4 text-violet-600" /> Rank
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
            <p className="mt-1 text-sm font-semibold text-slate-500">Custom Drill</p>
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
            {(["all", "incorrect", "correct", "unattempted"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold capitalize ${
                  filter === tab
                    ? "bg-slate-950 text-white dark:bg-slate-100 dark:text-slate-950"
                    : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                {tab}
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
                  <div className="flex items-center gap-2">
                    <span className="font-bold">Q{q.questionNumber ?? idx + 1}</span>
                    {resp.isCorrect === true ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Correct
                      </span>
                    ) : resp.isCorrect === false ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                        <XCircle className="h-3.5 w-3.5" /> Incorrect
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                        Unattempted
                      </span>
                    )}
                    {q.unit ? (
                      <span className="text-slate-500">
                        Unit {q.unit.unitNumber}: {q.unit.title}
                      </span>
                    ) : null}
                  </div>
                  <Link
                    href={`/learn/questions/${q.slug}`}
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
