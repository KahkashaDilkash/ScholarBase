"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { VoteType } from "@prisma/client";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { RichContent } from "@/components/content/RichContent";
import { MathText } from "@/components/content/MathText";
import { QuestionGroupDisclosure } from "./QuestionGroupDisclosure";
import { useToast } from "@/components/ui/Toast";
import { deleteExamQuestion } from "@/app/actions/exam-prep";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";
import { EXAM_TYPE_LABELS } from "@/lib/exam-prep/syllabus";
import { formatPaperSessionLabel } from "@/lib/format";

export interface ExamQuestionCardData {
  id: string;
  slug: string;
  examType: keyof typeof EXAM_TYPE_LABELS;
  paperKind: string;
  questionNumber?: number | null;
  topic?: string | null;
  stem: string;
  imageUrl?: string | null;
  options: unknown;
  correctOptionIds: string[];
  answerStatus: "SINGLE" | "MULTIPLE" | "DROPPED" | "UNANSWERED";
  explanation?: string | null;
  attemptCount: number;
  correctCount: number;
  totalVotes: number;
  totalBookmarks: number;
  totalComments: number;
  totalAnswers?: number;
  isFrozen?: boolean;
  hasActiveAppeal?: boolean;
  authorId: string;
  createdAt: Date | string;
  editedAt?: Date | string | null;
  author?: {
    id: string;
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
    institutionVerifiedAt?: Date | string | null;
    followers?: { followerId: string }[];
  } | null;
  subject?: { name: string; slug: string; code: string } | null;
  unit?: { unitNumber: number; title: string; slug: string } | null;
  paper?: { title: string; slug: string; year: number | null; session: string | null } | null;
  questionGroup?: {
    id: string;
    title: string | null;
    stimulusText?: string | null;
    imageUrl?: string | null;
    imageAlt?: string | null;
  } | null;
  votes?: { voteType: VoteType }[];
  bookmarks?: { id: string }[];
}

type LocalPracticeStatus = "attempted" | "solved" | "revise";

function readPracticeStatus(storageKey: string, questionId: string): LocalPracticeStatus | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, LocalPracticeStatus>;
    const val = parsed?.[questionId];
    return val === "attempted" || val === "solved" || val === "revise" ? val : null;
  } catch {
    return null;
  }
}

function writePracticeStatus(
  storageKey: string,
  questionId: string,
  status: LocalPracticeStatus | null,
) {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed: Record<string, LocalPracticeStatus> = raw ? JSON.parse(raw) : {};
    if (status === null) {
      delete parsed[questionId];
    } else {
      parsed[questionId] = status;
    }
    window.localStorage.setItem(storageKey, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota / private-mode errors cleanly.
  }
}

export function ExamQuestionCard({
  question,
  currentUserId,
  returnTo,
}: {
  question: ExamQuestionCardData;
  currentUserId?: string;
  returnTo?: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [practiceStatus, setPracticeStatus] = useState<LocalPracticeStatus | null>(null);

  const storageKey = `sb:exam-prep:practice:${currentUserId ?? "anon"}`;

  useEffect(() => {
    setPracticeStatus(readPracticeStatus(storageKey, question.id));
  }, [storageKey, question.id]);

  const updatePracticeStatus = (next: LocalPracticeStatus | null) => {
    setPracticeStatus(next);
    writePracticeStatus(storageKey, question.id, next);
  };

  const options = normalizeQuestionOptions(question.options);
  const isUnanswered = question.answerStatus === "UNANSWERED";
  const answerCount = question.totalAnswers ?? 0;
  const isOwner = currentUserId === question.authorId;
  const isFollowing = (question.author?.followers?.length ?? 0) > 0;
  const userVote = (question.votes ?? [])[0]?.voteType ?? null;
  const detailHref = withReturnTo(`/learn/questions/${question.slug}`, returnTo);
  const solveRate =
    question.attemptCount > 0
      ? Math.round((question.correctCount / question.attemptCount) * 100)
      : null;

  return (
    <ListPageCardShell
      isFrozen={question.isFrozen ?? false}
      frozenEntityId={question.id}
      frozenModule="EXAM_QUESTION"
      frozenEntityType="POST"
      frozenOwnerId={question.author?.id ?? question.authorId}
      frozenHasActiveAppeal={question.hasActiveAppeal ?? false}
      authorHref={`/scholars/${question.author?.id ?? question.authorId}`}
      authorName={question.author?.name || "Scholar"}
      authorId={question.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={question.author?.handle || undefined}
      authorAvatarUrl={question.author?.avatarUrl || undefined}
      authorVerified={Boolean(question.author?.institutionVerifiedAt)}
      detailPageHref={detailHref}
      shareTitle={`${EXAM_TYPE_LABELS[question.examType]} ${question.subject?.name ?? "Practice Question"}`}
      shareText={question.stem.slice(0, 140)}
      createdDate={question.createdAt}
      editedDate={
        question.editedAt && question.editedAt > question.createdAt
          ? question.editedAt
          : undefined
      }
      noBodyLink={true}
      constrainBody={false}
      managementControls={
        isOwner ? (
          <OwnerActionsDropdown
            editHref={`/learn/questions/${question.slug}/edit`}
            editLabel="Edit"
            onDelete={async () => {
              const res = await deleteExamQuestion(question.id);
              if (!res.success) {
                toast(res.error || "Failed to delete question.", "error");
                return { refresh: false };
              }
              toast("Question deleted.", "success");
              router.refresh();
              return { refresh: true };
            }}
            isOwner={true}
            deleteLabel="Delete"
          />
        ) : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={question.isFrozen === true}
          targetId={question.id}
          module="EXAM_QUESTION"
          initialTotalVotes={question.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={question.isFrozen === true}
          targetId={question.id}
          module="EXAM_QUESTION"
          initialTotalBookmarks={question.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(question.bookmarks) && question.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={detailHref}
      footerCommentsCount={question.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={question.id}
          entityType="POST"
          module="EXAM_QUESTION"
          ownerId={question.author?.id ?? question.authorId}
          currentUserId={currentUserId ?? null}
          isFrozen={question.isFrozen ?? false}
          hasActiveAppeal={question.hasActiveAppeal ?? false}
        />
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
          {EXAM_TYPE_LABELS[question.examType]}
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
            href={withReturnTo(`/learn/papers/${question.paper.slug}`, returnTo)}
            className="rounded-full border border-slate-200 px-2.5 py-0.5 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300"
            prefetch={false}
          >
            {formatPaperSessionLabel(question.paper)}
            {question.questionNumber ? ` · Q${question.questionNumber}` : ""}
          </Link>
        ) : null}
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
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
            {answerCount} {answerCount === 1 ? "answer" : "answers"}
          </span>
        ) : null}
        {practiceStatus === "solved" || practiceStatus === "attempted" ? (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            title="Practiced on this browser"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
            {practiceStatus === "solved" ? "Solved" : "Attempted"}
          </span>
        ) : practiceStatus === "revise" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
            Revise Again
          </span>
        ) : null}
        {solveRate !== null ? (
          <span className="ml-auto text-slate-500 dark:text-slate-400">
            {solveRate}% solved ({question.attemptCount})
          </span>
        ) : null}
      </div>

      {question.questionGroup ? (
        <QuestionGroupDisclosure
          title={question.questionGroup.title}
          stimulusText={question.questionGroup.stimulusText}
          imageUrl={question.questionGroup.imageUrl}
          imageAlt={question.questionGroup.imageAlt}
          normalizeExamContent
        />
      ) : null}

      <Link
        href={detailHref}
        prefetch={false}
        className="group -mx-2 block rounded-xl px-2 py-1.5 transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/50"
      >
        <RichContent
          content={question.stem}
          compact={true}
          preserveLineBreaks
          normalizeExamContent
          className="text-sm font-medium leading-relaxed text-slate-900 group-hover:text-slate-700 sm:text-base dark:text-slate-100 dark:group-hover:text-slate-200"
        />
        <span className="mt-1 inline-block text-[11px] font-semibold text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200">
          Open full question &amp; answers →
        </span>
      </Link>

      {options.length > 0 ? (
        <div className="mt-3 grid gap-2">
          {options.map((opt) => {
            const isSelected = selectedId === opt.id;
            const isCorrect = question.correctOptionIds.includes(opt.id);
            let tone =
              "border-slate-200 bg-white text-slate-800 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200";
            if (!isUnanswered && revealed) {
              if (isCorrect) {
                tone =
                  "border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-100";
              } else if (isSelected && !isCorrect) {
                tone =
                  "border-rose-400 bg-rose-50 text-rose-950 dark:border-rose-600 dark:bg-rose-950/40 dark:text-rose-100";
              }
            } else if (isSelected) {
              tone =
                "border-slate-900 bg-slate-100 text-slate-950 dark:border-slate-200 dark:bg-slate-800 dark:text-white";
            }

            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setSelectedId(opt.id);
                  if (!isUnanswered) {
                    setRevealed(true);
                    if (!practiceStatus) {
                      updatePracticeStatus("attempted");
                    }
                  }
                }}
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors ${tone}`}
              >
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current/25 text-xs font-semibold sm:h-7 sm:w-7">
                  {opt.label}
                </span>
                <MathText
                  text={opt.text}
                  className="min-w-0 flex-1 wrap-anywhere leading-6 sm:text-base sm:leading-7"
                />
                {!isUnanswered && revealed && isCorrect ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : null}
                {!isUnanswered && revealed && isSelected && !isCorrect ? (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {isUnanswered ? (
          <Link
            href={`${detailHref}#community-answers`}
            prefetch={false}
            className="text-xs font-semibold text-amber-800 underline-offset-4 hover:underline sm:text-sm dark:text-amber-300"
          >
            {answerCount > 0
              ? `View ${answerCount} Community ${answerCount === 1 ? "Answer" : "Answers"} →`
              : "Be the first to answer →"}
          </Link>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (revealed) {
                  setRevealed(false);
                  setSelectedId(null);
                } else {
                  setRevealed(true);
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-950 sm:text-sm dark:text-slate-300 dark:hover:text-white"
            >
              {revealed ? (
                <>
                  Hide Answer &amp; Explanation <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Reveal Answer &amp; Explanation <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>

            {revealed ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updatePracticeStatus(practiceStatus === "solved" ? "attempted" : "solved")
                  }
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    practiceStatus === "solved"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {practiceStatus === "solved" ? "Marked Solved ✓" : "Mark Solved"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updatePracticeStatus(practiceStatus === "revise" ? "attempted" : "revise")
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    practiceStatus === "revise"
                      ? "border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <RotateCcw className="h-3 w-3" />
                  Revise Again
                </button>
              </div>
            ) : null}
          </div>
        )}
        <Link
          href={detailHref}
          prefetch={false}
          className="text-xs font-semibold text-slate-600 underline-offset-4 hover:underline sm:text-sm dark:text-slate-300"
        >
          Full discussion &amp; solution →
        </Link>
      </div>

      {!isUnanswered && revealed ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200">
          <p className="mb-1 font-semibold text-slate-900 dark:text-white">
            {question.answerStatus === "DROPPED"
              ? "Official Status: Dropped Question (full marks awarded)"
              : `Official Answer: Option (${question.correctOptionIds.join(", ") || "Pending"})`}
          </p>
          {question.explanation ? (
            <RichContent
              content={question.explanation}
              compact={true}
              preserveLineBreaks
              normalizeExamContent
            />
          ) : (
            <p className="text-slate-500">
              No detailed explanation yet. Join the discussion or suggest an explanation on the question page.
            </p>
          )}
        </div>
      ) : null}
    </ListPageCardShell>
  );
}
