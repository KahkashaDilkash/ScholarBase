import Link from "next/link";
import { Award, Medal, Play, Sparkles, Trophy } from "lucide-react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import { LeaderboardPaperSelector } from "./LeaderboardPaperSelector";
import { ExamFilterBar } from "./ExamFilterBar";
import { buildExamSubjectFilterSpec } from "@/lib/exam-prep/filters";
import type {
  ContributorLeaderboardEntry,
  PaperLeaderboardEntry,
} from "@/app/actions/exam-prep";

interface SubjectFilter {
  id: string;
  name: string;
  slug: string;
  examType: string;
}

interface PublishedPaperOption {
  id: string;
  slug: string;
  title: string;
  attemptCount: number;
  durationMinutes: number;
  totalMarks: number;
  subject: { name: string; slug: string };
}

function rankBadge(rank: number) {
  if (rank === 1) {
    return (
      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-100 px-1.5 text-xs font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-slate-200 px-1.5 text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-orange-100 px-1.5 text-xs font-bold text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">
        #3
      </span>
    );
  }
  return (
    <span className="inline-flex h-6 min-w-6 items-center justify-center px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
      #{rank}
    </span>
  );
}

function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s`;
}

export function LeaderboardsView({
  subjects,
  activeExamSlug,
  activeSubjectSlug,
  papers,
  selectedPaper,
  paperRankings,
  totalParticipants,
  viewerRank,
  viewerId,
  contributorRankings,
}: {
  subjects: SubjectFilter[];
  activeExamSlug?: string;
  activeSubjectSlug?: string;
  papers: PublishedPaperOption[];
  selectedPaper: PublishedPaperOption | null;
  paperRankings: PaperLeaderboardEntry[];
  totalParticipants: number;
  viewerRank: {
    rank: number;
    totalParticipants: number;
    percentile: number;
    score: number;
    maxScore: number;
    accuracy: number;
  } | null;
  viewerId?: string | null;
  contributorRankings: ContributorLeaderboardEntry[];
}) {
  const currentLeaderboardUrl = (() => {
    const qs = new URLSearchParams({ tab: "leaderboards" });
    if (activeExamSlug) qs.set("exam", activeExamSlug);
    if (activeSubjectSlug) qs.set("subject", activeSubjectSlug);
    if (selectedPaper) qs.set("paper", selectedPaper.id);
    return `/learn?${qs.toString()}`;
  })();

  return (
    <div className="space-y-8">
      {/* Paper / CBT Leaderboard */}
      <section className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Trophy className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                CBT Mock &amp; PYQ Paper Leaderboard
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ranked by each scholar&apos;s best submitted score (tie-broken by fastest completion time).
              </p>
            </div>
          </div>

          {selectedPaper ? (
            <div className="flex flex-wrap gap-2">
              <Link
                href={withReturnTo(`/learn/papers/${selectedPaper.slug}`, currentLeaderboardUrl)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                prefetch={false}
              >
                Review Paper
              </Link>
              <Link
                href={`/learn/mock/${selectedPaper.id}`}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-950 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                prefetch={false}
              >
                <Play className="h-3.5 w-3.5" />
                Attempt Timed CBT
              </Link>
            </div>
          ) : null}
        </div>

        {/* Subject filter, sharing the chip row with Question Bank */}
        <ExamFilterBar
          spec={buildExamSubjectFilterSpec(subjects, activeExamSlug)}
          values={{
            ...(activeExamSlug ? { exam: [activeExamSlug] } : {}),
            ...(activeSubjectSlug ? { subject: [activeSubjectSlug] } : {}),
          }}
          resetParams={{ exam: ["subject", "paper"], subject: ["paper"] }}
        />

        {papers.length > 0 ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <LeaderboardPaperSelector
              papers={papers}
              selectedPaperId={selectedPaper?.id ?? ""}
              subjectSlug={activeSubjectSlug}
            />
            {totalParticipants > 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {totalParticipants}
                </span>{" "}
                {totalParticipants === 1 ? "ranked scholar" : "ranked scholars"}
              </div>
            ) : null}
          </div>
        ) : null}

        {viewerRank ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs dark:border-emerald-800/60 dark:bg-emerald-950/30">
            <div className="flex items-center gap-2 font-semibold text-emerald-950 dark:text-emerald-200">
              <Award className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                Your Best Rank: #{viewerRank.rank} of {viewerRank.totalParticipants} (
                {viewerRank.percentile}th percentile)
              </span>
            </div>
            <span className="font-medium text-emerald-800 dark:text-emerald-300">
              Best Score: {viewerRank.score}/{viewerRank.maxScore} · {viewerRank.accuracy}% accuracy
            </span>
          </div>
        ) : null}

        {!selectedPaper ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <p>
              No published full papers yet. Launch a custom timed drill in{" "}
              <Link
                href="/learn?tab=mocks"
                className="font-semibold text-slate-900 underline underline-offset-4 dark:text-white"
                prefetch={false}
              >
                CBT Mocks
              </Link>{" "}
              to start practicing and see your rank here.
            </p>
          </div>
        ) : paperRankings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <p className="mb-3">
              No submitted CBT attempts on <span className="font-semibold">{selectedPaper.title}</span> yet. Be the first on the board!
            </p>
            <Link
              href={`/learn/mock/${selectedPaper.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
              prefetch={false}
            >
              <Play className="h-3.5 w-3.5" />
              Start Timed Paper
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Rank</th>
                  <th className="py-2.5 pr-3">Scholar</th>
                  <th className="py-2.5 pr-3">Score</th>
                  <th className="py-2.5 pr-3">Accuracy</th>
                  <th className="py-2.5">Time</th>
                </tr>
              </thead>
              <tbody>
                {paperRankings.map((row) => {
                  const isMe = Boolean(viewerId && row.userId === viewerId);
                  return (
                    <tr
                      key={row.attemptId}
                      className={`border-b border-slate-100 last:border-0 dark:border-slate-800/60 ${
                        isMe ? "bg-emerald-50/70 dark:bg-emerald-950/30" : ""
                      }`}
                    >
                      <td className="py-2.5 pr-3">{rankBadge(row.rank)}</td>
                      <td className="py-2.5 pr-3">
                        <Link
                          href={`/scholars/${row.userId}`}
                          className="inline-flex items-center gap-2 font-medium text-slate-900 hover:underline dark:text-slate-100"
                          prefetch={false}
                        >
                          <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            <UserAvatar src={row.avatarUrl} name={row.name} />
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span>{row.name || row.handle || "Scholar"}</span>
                            {row.verified ? <VerifiedBadge className="h-3.5 w-3.5" /> : null}
                            {isMe ? (
                              <span className="ml-1 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                You
                              </span>
                            ) : null}
                          </span>
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                        {row.score}/{row.maxScore}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                        {row.accuracy}%
                      </td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-400">
                        {formatDuration(row.timeTakenSeconds)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Top PYQ Contributors */}
      <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Medal className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Top PYQ &amp; Explanation Contributors
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scholars growing the free Question Bank with verified questions and step-by-step solutions.
              </p>
            </div>
          </div>
          <Link
            href={withReturnTo("/learn/add", currentLeaderboardUrl)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            prefetch={false}
          >
            <Sparkles className="h-3.5 w-3.5" />
            + Post Question
          </Link>
        </div>

        {contributorRankings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No PYQ contributors yet — post the first question to claim #1!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Rank</th>
                  <th className="py-2.5 pr-3">Scholar</th>
                  <th className="py-2.5 pr-3">Questions</th>
                  <th className="py-2.5">Reputation</th>
                </tr>
              </thead>
              <tbody>
                {contributorRankings.map((row, idx) => {
                  const rank = idx + 1;
                  const isMe = Boolean(viewerId && row.userId === viewerId);
                  return (
                    <tr
                      key={row.userId}
                      className={`border-b border-slate-100 last:border-0 dark:border-slate-800/60 ${
                        isMe ? "bg-emerald-50/70 dark:bg-emerald-950/30" : ""
                      }`}
                    >
                      <td className="py-2.5 pr-3">{rankBadge(rank)}</td>
                      <td className="py-2.5 pr-3">
                        <Link
                          href={`/scholars/${row.userId}`}
                          className="inline-flex items-center gap-2 font-medium text-slate-900 hover:underline dark:text-slate-100"
                          prefetch={false}
                        >
                          <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            <UserAvatar src={row.avatarUrl} name={row.name} />
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span>{row.name || row.handle || "Scholar"}</span>
                            {row.verified ? <VerifiedBadge className="h-3.5 w-3.5" /> : null}
                            {isMe ? (
                              <span className="ml-1 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                You
                              </span>
                            ) : null}
                          </span>
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                        {row.examQuestionCount}
                      </td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-400">
                        {row.reputation} pts
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
