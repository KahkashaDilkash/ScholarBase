"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { VoteType } from "@prisma/client";
import { BookOpenCheck, Edit3, Lock, Plus, Trash2 } from "lucide-react";
import {
  createExamQuestionAnswer,
  deleteExamQuestionAnswer,
  updateExamQuestionAnswer,
} from "@/app/actions/exam-prep";
import { uploadContentImageAction } from "@/app/actions/content-images";
import { RichContent } from "@/components/content/RichContent";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { ShareButton } from "@/components/interactions/ShareButton";
import { VoteButton } from "@/components/interactions/VoteButton";
import { CharacterCounter } from "@/components/ui/CharacterCounter";
import { Editor } from "@/components/ui/Editor";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { useToast } from "@/components/ui/Toast";
import { useUser } from "@/hooks/useUser";
import { MAX_QUESTION_ANSWER } from "@/lib/constants";
import type { QuestionOption } from "@/lib/exam-prep/validation";
import { getRichTextLength, stripHtmlTags } from "@/lib/html";
import { formatTimeAgo } from "@/utils/time-ago";

export interface ExamQuestionAnswerItem {
  id: string;
  content: string;
  proposedOptionIds: string[];
  totalVotes: number;
  isFrozen?: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
  editedAt?: string | Date | null;
  authorId: string;
  author: {
    id: string;
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
    institutionVerifiedAt?: Date | string | null;
    role?: string | null;
  } | null;
  votes?: Array<{ voteType: VoteType }>;
}

const ANSWER_COLLAPSE_PX = 260;

function AnswerBodyCollapse({ content }: { content: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const prevExpanded = useRef(expanded);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      setOverflows(el.scrollHeight > ANSWER_COLLAPSE_PX + 12);
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content]);

  useEffect(() => {
    if (prevExpanded.current && !expanded && toggleRef.current) {
      const card = toggleRef.current.closest("article");
      (card ?? toggleRef.current).scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
    prevExpanded.current = expanded;
  }, [expanded]);

  const showCollapsed = !expanded && overflows;

  return (
    <div className="min-w-0">
      <div
        ref={containerRef}
        className={`relative min-w-0 overflow-hidden wrap-anywhere ${
          showCollapsed ? "max-h-60" : ""
        }`}
      >
        <RichContent
          content={content}
          preserveLineBreaks
          className="text-sm leading-relaxed text-slate-800 wrap-anywhere dark:text-slate-200"
        />
        {showCollapsed ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-slate-50/95 via-slate-50/60 to-transparent dark:from-slate-900/95 dark:via-slate-900/60"
          />
        ) : null}
      </div>
      {overflows || expanded ? (
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-1.5 inline-flex text-xs font-semibold text-blue-700 transition hover:text-blue-800 hover:underline dark:text-blue-300 dark:hover:text-blue-200"
        >
          {expanded ? "View less" : "View more"}
        </button>
      ) : null}
    </div>
  );
}

interface QuestionAnswersSectionProps {
  questionId: string;
  questionSlug: string;
  options: QuestionOption[];
  initialAnswers: ExamQuestionAnswerItem[];
  composerOpen: boolean;
  onComposerOpenChange: (open: boolean) => void;
}

export function QuestionAnswersSection({
  questionId,
  questionSlug,
  options,
  initialAnswers,
  composerOpen,
  onComposerOpenChange,
}: QuestionAnswersSectionProps) {
  const { user } = useUser();
  const { openAuthModal } = useAuthModal();
  const { toast } = useToast();

  const [answers, setAnswers] = useState<ExamQuestionAnswerItem[]>(initialAnswers);
  const myAnswer = useMemo(
    () => (user ? answers.find((a) => a.authorId === user.id) ?? null : null),
    [answers, user],
  );

  const [editingAnswerId, setEditingAnswerId] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [proposedOptionIds, setProposedOptionIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const optionLabelById = useMemo(
    () => new Map(options.map((opt) => [opt.id, opt.label])),
    [options],
  );

  const handleOpenComposer = (existing?: ExamQuestionAnswerItem | null) => {
    if (!user) {
      openAuthModal();
      return;
    }
    const target = existing ?? myAnswer;
    if (target) {
      setEditingAnswerId(target.id);
      setContent(target.content);
      setProposedOptionIds(target.proposedOptionIds ?? []);
    } else {
      setEditingAnswerId(null);
      setContent("");
      setProposedOptionIds([]);
    }
    onComposerOpenChange(true);
  };

  const handleCloseComposer = () => {
    setEditingAnswerId(null);
    setContent("");
    setProposedOptionIds([]);
    onComposerOpenChange(false);
  };

  const handleInlineImageUpload = async (formData: FormData): Promise<string | null> => {
    const data = await uploadContentImageAction(formData, "exam-question-inline");
    if ("success" in data) {
      toast(data.message, "error");
      return null;
    }
    return data.url;
  };

  const toggleProposedOption = (optId: string) => {
    setProposedOptionIds((prev) =>
      prev.includes(optId) ? prev.filter((id) => id !== optId) : [...prev, optId],
    );
  };

  const charCount = getRichTextLength(content);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal();
      return;
    }
    if (stripHtmlTags(content).trim().length < 10) {
      toast("Please write at least 10 characters in your answer.", "error");
      return;
    }
    if (charCount > MAX_QUESTION_ANSWER) {
      toast(`Answer must be under ${MAX_QUESTION_ANSWER} characters.`, "error");
      return;
    }

    setSubmitting(true);
    try {
      if (editingAnswerId) {
        const res = await updateExamQuestionAnswer({
          answerId: editingAnswerId,
          content,
          proposedOptionIds,
        });
        if (!res.success) {
          toast(res.error || "Could not update your answer.", "error");
          return;
        }
        setAnswers((prev) =>
          prev.map((a) => (a.id === editingAnswerId ? { ...a, ...res.data } : a)),
        );
        toast("Your answer has been updated.", "success");
        handleCloseComposer();
        return;
      }

      const res = await createExamQuestionAnswer({
        questionId,
        content,
        proposedOptionIds,
      });
      if (!res.success) {
        toast(res.error || "Could not post your answer.", "error");
        return;
      }
      setAnswers((prev) => [
        ...prev,
        {
          ...res.data,
          votes: [],
        },
      ]);
      toast("Answer posted. Thank you for helping fellow scholars!", "success");
      handleCloseComposer();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (answerId: string) => {
    setDeletingId(answerId);
    try {
      const res = await deleteExamQuestionAnswer(answerId);
      if (!res.success) {
        toast(res.error || "Could not delete answer.", "error");
        return;
      }
      setAnswers((prev) => prev.filter((a) => a.id !== answerId));
      setConfirmDeleteId(null);
      if (editingAnswerId === answerId) {
        handleCloseComposer();
      }
      toast("Answer deleted.", "success");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      id="community-answers"
      aria-labelledby="community-answers-heading"
      className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpenCheck className="h-4 w-4 text-slate-600 dark:text-slate-300" />
          <h3
            id="community-answers-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            Community Answers ({answers.length})
          </h3>
        </div>
        {!composerOpen ? (
          <button
            type="button"
            onClick={() => handleOpenComposer()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {myAnswer ? (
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
          </button>
        ) : null}
      </div>

      {composerOpen ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-900/70"
        >
          <div className="flex items-center justify-between gap-2">
            <FieldLabel tip="Share a step-by-step solution, cite a standard textbook or NTA final key, or explain why distractors are wrong.">
              {editingAnswerId ? "Edit Your Community Answer" : "Write a Community Answer"}
            </FieldLabel>
            <button
              type="button"
              onClick={handleCloseComposer}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Cancel
            </button>
          </div>

          {options.length > 0 ? (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Supports Option (optional)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {options.map((opt) => {
                  const active = proposedOptionIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleProposedOption(opt.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? "border-slate-950 bg-slate-950 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                      }`}
                    >
                      Option ({opt.label})
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-1">
            <Editor
              value={content}
              onChange={setContent}
              maxLength={MAX_QUESTION_ANSWER}
              showCharCount={false}
              className="max-h-64"
              scrollable
              onImageUpload={handleInlineImageUpload}
            />
            <CharacterCounter value={charCount} max={MAX_QUESTION_ANSWER} />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCloseComposer}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-950 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {submitting
                ? editingAnswerId
                  ? "Saving..."
                  : "Posting..."
                : editingAnswerId
                  ? "Save Answer"
                  : "Post Answer"}
            </button>
          </div>
        </form>
      ) : null}

      {answers.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          No community answers yet. Share a detailed solution or official key reference using “Add Answer”.
        </p>
      ) : (
        <div className="space-y-2.5">
          {answers.map((answer) => {
            const isOwner = Boolean(user && user.id === answer.authorId);
            const authorName =
              answer.author?.name ||
              (answer.author?.handle ? `@${answer.author.handle}` : "Scholar");
            const proposedLabels = (answer.proposedOptionIds ?? []).map(
              (id) => optionLabelById.get(id) ?? id,
            );

            return (
              <article
                key={answer.id}
                id={`answer-${answer.id}`}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-900/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Link
                      href={`/scholars/${answer.author?.id ?? answer.authorId}`}
                      prefetch={false}
                      className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-slate-200 dark:border-slate-700"
                    >
                      <UserAvatar
                        src={answer.author?.avatarUrl}
                        name={answer.author?.name}
                      />
                    </Link>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                      <Link
                        href={`/scholars/${answer.author?.id ?? answer.authorId}`}
                        prefetch={false}
                        className="truncate font-semibold text-slate-900 hover:underline dark:text-slate-100"
                      >
                        {authorName}
                      </Link>
                      {answer.author?.institutionVerifiedAt ? (
                        <VerifiedBadge className="h-3.5 w-3.5" />
                      ) : null}
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <time
                        dateTime={new Date(answer.createdAt).toISOString()}
                        className="text-slate-500 dark:text-slate-400"
                      >
                        {formatTimeAgo(answer.createdAt)}
                      </time>
                      {answer.editedAt ? (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          (edited)
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {proposedLabels.length > 0 ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Supports Option ({proposedLabels.join(", ")})
                      </span>
                    ) : null}
                    {answer.isFrozen ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        <Lock className="h-3 w-3" />
                        Frozen
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-2.5 min-w-0 sm:pl-9">
                  <AnswerBodyCollapse content={answer.content} />

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <VoteButton
                        targetId={answer.id}
                        module="EXAM_QUESTION_ANSWER"
                        initialTotalVotes={answer.totalVotes}
                        initialUserVote={answer.votes?.[0]?.voteType ?? null}
                        frozen={answer.isFrozen ?? false}
                        isOwnContent={isOwner}
                      />
                      <ShareButton
                        href={`/learn/questions/${questionSlug}#answer-${answer.id}`}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      />
                      <ReportMenu
                        entityId={answer.id}
                        entityType="POST"
                        module="EXAM_QUESTION_ANSWER"
                        ownerId={answer.authorId}
                        currentUserId={user?.id ?? null}
                        isFrozen={answer.isFrozen ?? false}
                      />
                    </div>

                    {isOwner ? (
                      <div className="flex items-center gap-1.5 text-xs">
                        {!answer.isFrozen ? (
                          <button
                            type="button"
                            onClick={() => handleOpenComposer(answer)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                        ) : null}
                        {confirmDeleteId === answer.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === answer.id}
                              onClick={() => void handleDelete(answer.id)}
                              className="rounded-md bg-rose-600 px-2 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              {deletingId === answer.id ? "Deleting..." : "Confirm"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md px-2 py-1 font-medium text-slate-500 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(answer.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
