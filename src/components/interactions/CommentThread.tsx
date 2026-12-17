"use client";

import { reportError } from "@/lib/report-error";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { formatTimeAgo } from "@/utils/time-ago";
import {
  createComment,
  deleteComment,
  editComment,
  fetchReplies,
} from "@/app/actions/comments";

import CommentActionsDropdown from "@/components/interactions/CommentActionsDropdown";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { SubmitBtnWithAuth } from "@/components/ui/SubmitBtnWithAuth";
import { SubmitBtn } from "@/components/ui/SubmitBtn";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { CommentVoteButton } from "@/components/interactions/CommentVoteButton";
import { useToast } from "@/components/ui/Toast";
import { friendlyActionError } from "@/lib/utils";
import { MessageCircle, ChevronDown, ChevronUp } from "lucide-react";
import {
  MentionComposer,
  renderMentionContent,
  type MentionUser,
} from "./MentionComposer";
import type {
  CommentWithAuthorAndVotes,
  CommentEntityType,
} from "@/types/comments";
import type { ReportModule } from "@/types/reports";
import { COMMENT_CONTENT_TIP } from "@/constants/tooltips";
import { COMMENT_PAGE_SIZE, MAX_COMMENT_BODY } from "@/lib/constants";
import { useIsFrozen } from "./FrozenUserProvider";

export { type MentionUser };

type ToastFn = (options: {
  title: string;
  description: string;
  variant?: "default" | "destructive";
}) => void;

// ============================================
// COMMENT MODULE -> REPORT MODULE MAP
// ============================================
// When reporting a comment row, the underlying content model is resolved from
// the report `module`. Comments for each parent entity map to the matching
// comment module (defaulting to SOCIAL_COMMENT).
const COMMENT_REPORT_MODULE: Record<CommentEntityType, ReportModule> = {
  post: "SOCIAL_COMMENT",
  article: "ARTICLE_COMMENT",
  academicPosition: "ACADEMIC_POSITION_COMMENT",
  admission: "ADMISSION_COMMENT",
  callForPaper: "CALL_FOR_PAPER_COMMENT",
  supervisor: "SUPERVISOR_COMMENT",
    recommendation: "RECOMMENDATION_COMMENT",
  journalReview: "JOURNAL_REVIEW_COMMENT",
  help: "HELP_COMMENT",
  journal: "JOURNAL_COMMENT",
  researchTool: "RESEARCH_TOOL_COMMENT",
  researchGrant: "RESEARCH_GRANT_COMMENT",
  course: "COURSE_COMMENT",
  exam: "EXAM_COMMENT",
  examQuestion: "EXAM_QUESTION_COMMENT",
  contribution: "CONTRIBUTION_COMMENT",
  
  survey: "SURVEY_COMMENT",
};

// ============================================
// SHARED HELPERS (used by CommentSection too)
// ============================================

function ReplyForm({
  targetId,
  module,
  parentComment,
  initialMention,
  onSuccess,
  toast,
}: {
  targetId: string;
  module: CommentEntityType;
  parentComment: CommentWithAuthorAndVotes;
  initialMention?: MentionUser;
  onSuccess: (reply: CommentWithAuthorAndVotes) => void;
  toast: ToastFn;
}) {
  const draftKey = `draft_reply_${module}_${targetId}_${parentComment.id}`;
  const initialMentionId = initialMention?.id;
  const initialMentionHandle = initialMention?.handle;
  const initialMentionText = initialMentionHandle ? `@${initialMentionHandle} ` : "";
  const [reply, setReply] = useState(initialMentionText);
  const [mentionedUsers, setMentionedUsers] = useState<MentionUser[]>(
    initialMention ? [initialMention] : [],
  );
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const { content: savedContent, mentionedUsers: savedMentionedUsers } =
          JSON.parse(saved);
        const draftMentions = Array.isArray(savedMentionedUsers)
          ? savedMentionedUsers
          : [];
        const mergedMentions = initialMentionId
          ? [
              ...draftMentions.filter(
                (user: MentionUser) => user.id !== initialMentionId,
              ),
              { id: initialMentionId, handle: initialMentionHandle ?? null },
            ]
          : draftMentions;
        const mergedContent =
          initialMentionHandle && !String(savedContent || "").includes(`@${initialMentionHandle}`)
            ? `${initialMentionText}${savedContent || ""}`
            : savedContent || "";
        setReply(mergedContent);
        setMentionedUsers(mergedMentions);
      }
    } catch (error) {
      reportError("Failed to read reply draft from localStorage", error);
    }
  }, [draftKey, initialMentionId, initialMentionHandle, initialMentionText]);

  const handleReplyChange = (value: string) => {
    const currentMentions = mentionedUsers.filter((u) =>
      value.includes(`@${u.handle}`),
    );
    if (currentMentions.length !== mentionedUsers.length) {
      setMentionedUsers(currentMentions);
    }
    setReply(value);
    try {
      const draft = JSON.stringify({
        content: value,
        mentionedUsers: currentMentions,
      });
      localStorage.setItem(draftKey, draft);
    } catch (error) {
      reportError("Failed to save reply draft to localStorage", error);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitting(true);

    const formData = new FormData();
    formData.append("content", reply);
    formData.append(
      "mentions",
      JSON.stringify(
        mentionedUsers.map((u) => ({ id: u.id, handle: u.handle })),
      ),
    );

    try {
      const response = await createComment(
        formData,
        targetId,
        module,
        parentComment.id,
      );

      if (!response?.success || !response.data) {
        const reason =
          response && "message" in response
            ? (response as { message?: string }).message
            : response && "error" in response
              ? (response as { error?: string }).error
              : "";
        toast({
          title: "Error",
          description: reason || "Failed to post reply. Please try again.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Success", description: "Reply posted successfully!" });
      setReply("");
      setMentionedUsers([]);
      localStorage.removeItem(draftKey);
      onSuccess(response.data as CommentWithAuthorAndVotes);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to post reply. Please try again.",
        variant: "destructive",
      });
      reportError(error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      ref={formRef}
      onSubmit={handleReplySubmit}
      className="mt-2 flex flex-col gap-2 animate-in fade-in slide-in-from-top-2 md:mt-3"
    >
      <div className="flex-1">
        <MentionComposer
          name="content"
          value={reply}
          onChange={handleReplyChange}
          placeholder={`Reply to ${parentComment.author?.name}...type @ to mention a scholar`}
          mentionedUsers={mentionedUsers}
          onMentionedUsersChange={setMentionedUsers}
          label="Add a reply"
          tooltip={COMMENT_CONTENT_TIP}
          maxLength={MAX_COMMENT_BODY}
          rows={3}
        />
      </div>
      <div className="flex justify-end">
        <SubmitBtnWithAuth
          className="sb-button-primary w-full justify-center px-3 py-1.5 text-xs font-bold md:w-auto md:px-5 md:py-2.5 md:text-sm"
          disabled={submitting}
          loadingText="Posting..."
        >
          Send
        </SubmitBtnWithAuth>
      </div>
    </form>
  );
}

// Maps the deletedByType tracker (RULE 4) to a human-readable tombstone.
function getDeletedMessage(
  deletedByType: CommentWithAuthorAndVotes["deletedByType"],
  isReply: boolean,
): string {
  switch (deletedByType) {
    case "ADMIN":
      return "This content was removed by a moderator.";
    case "POST_AUTHOR":
      return "This comment was removed by the author of the post.";
    case "PARENT_COMMENT_AUTHOR":
      return "This reply was removed by the author of the comment it replies to.";
    case "AUTHOR":
    default:
      return isReply
        ? "This reply was deleted by its author."
        : "This comment was deleted by its author.";
  }
}

// ============================================
// SINGLE COMMENT CARD (parent or reply)
// ============================================

interface CommentCardProps {
  comment: CommentWithAuthorAndVotes;
  isReply: boolean;
  module: CommentEntityType;
  targetId: string;
  currentUserId: string | null;
  postAuthorId?: string | null;
  /** Author of the parent comment — only set for replies, enables PARENT_COMMENT_AUTHOR deletion. */
  parentCommentAuthorId?: string | null;
  replyingToThis: boolean;
  onReply?: () => void;
  onEdited: (next: CommentWithAuthorAndVotes) => void;
  onTombstoned: (deletedByType?: CommentWithAuthorAndVotes["deletedByType"]) => void;
  onHardDeleted: () => void;
  onCountDelta: (delta: number) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  toast: ToastFn;
  /** Whole discussion locked (frozen parent post) — disables replying. */
  locked?: boolean;
}

function CommentCard({
  comment,
  isReply,
  module,
  currentUserId,
  postAuthorId,
  parentCommentAuthorId,
  replyingToThis,
  onReply,
  onEdited,
  onTombstoned,
  onHardDeleted,
  onCountDelta,
  editingId,
  setEditingId,
  toast,
  locked: _locked = false,
}: CommentCardProps) {
  const isOwner = !!currentUserId && comment.author?.id === currentUserId;
  // Mirrors src/lib/deletion.ts: the root post author and (for replies) the
  // parent comment author may delete without being the comment's own author.
  // Edit stays exclusive to the comment's own author.
  const isPostAuthor = !!currentUserId && !!postAuthorId && currentUserId === postAuthorId;
  const isParentCommentAuthor =
    isReply && !!currentUserId && !!parentCommentAuthorId && currentUserId === parentCommentAuthorId;
  const canDelete = isOwner || isPostAuthor || isParentCommentAuthor;
  const wasEdited =
    comment.editedAt != null &&
    new Date(comment.editedAt).getTime() -
      new Date(comment.createdAt).getTime() >
      1000;
  // RULE 4: soft-deleted comments (isDeleted) and legacy tombstones
  // (authorId: null) both render the muted "[deleted]" placeholder card.
  const isTombstone = comment.isDeleted || !comment.authorId || !comment.author;
  // Frozen comments stay visible but read-only: no voting, reporting,
  // editing or replying until an admin unfreezes them. NOTE: this is the
  // CONTENT-level freeze (comment.isFrozen), not the ACCOUNT-level freeze
  // (viewer isFrozen). Account-frozen owners CAN still edit/delete their own
  // comments via editComment/deleteComment (requireCurrentUser only).
  const isFrozen = comment.isFrozen === true;

  const [editedContent, setEditedContent] = useState(comment.content);
  const [editedMentions, setEditedMentions] = useState<MentionUser[]>(
    Array.isArray(comment.mentions) ? (comment.mentions as MentionUser[]) : [],
  );

  const handleEditSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const formData = new FormData();
    formData.append("content", editedContent);
    formData.append(
      "mentions",
      JSON.stringify(
        editedMentions.map((m) => ({ id: m.id, handle: m.handle })),
      ),
    );

    try {
      const response = await editComment(formData, comment.id, module);
      if (!response?.success || !response.data) {
        const serverMessage =
          response && "message" in response && typeof response.message === "string"
            ? response.message
            : response && "error" in response && typeof response.error === "string"
              ? response.error
              : "";
        toast({
          title: "Error",
          description: serverMessage || "Failed to update comment. Please try again.",
          variant: "destructive",
        });
        return;
      }

      // RULE 1: surgical local state update — no revalidatePath.
      onEdited({
        ...comment,
        content: response.data.content,
        editedAt: response.data.editedAt,
        mentions: response.data.mentions,
      });
      toast({ title: "Success", description: "Comment updated!" });
      setEditingId(null);
    } catch (e: unknown) {
      // Surface the real guard (Not authorized / Comment not found / rate limit)
      // instead of masking it behind a generic fallback.
      const message = friendlyActionError(
        e,
        "Failed to update comment. Please try again.",
      );
      toast({
        title: "Error",
        description: message,
        variant: "destructive",
      });
    }
  };

  const handleDeleteComment = async () => {
    try {
      const response = await deleteComment(comment.id, module);
      if (response?.success && response.data) {
        const deletedComment = response.data;
        // RULE 4: soft delete keeps the row alive (isDeleted = true);
        // the card stays in place as a "[deleted]" placeholder.
        if (deletedComment.wasTombstoned) {
          onTombstoned(deletedComment.deletedByType);
        } else {
          onHardDeleted();
        }
        onCountDelta(-1);
        toast({ title: "Success", description: "Comment Deleted!" });
      } else {
        const serverMessage =
          response && "message" in response && typeof response.message === "string"
            ? response.message
            : response && "error" in response && typeof response.error === "string"
              ? response.error
              : "";
        throw new Error(serverMessage || "Unknown error");
      }
    } catch (e: unknown) {
      const message =
        e instanceof Error
          ? e.message
          : "Failed to delete comment. Please try again.";
      toast({ title: "Error", description: message, variant: "destructive" });
    }
  };

  if (isTombstone) {
    return (
      <div id={`comment-${comment.id}`} className="group flex gap-1 md:gap-2">
        <div className="shrink-0 pt-1">
          <div
            className={`overflow-hidden rounded-full bg-slate-100 dark:border dark:border-slate-800 dark:bg-slate-900 ${isReply ? "h-8 w-8" : "h-9 w-9 md:h-10 md:w-10"}`}
          >
            <div
              className={`flex h-full w-full items-center justify-center font-bold text-slate-500 dark:text-slate-300 ${isReply ? "text-[10px] md:text-xs" : "text-xs md:text-sm"}`}
            >
              ?
            </div>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className={`rounded-2xl rounded-tl-none border p-2.5 md:p-3 ${isReply ? "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70" : "border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950/75"}`}
          >
            <p className="italic mt-2 text-xs text-slate-500 wrap-anywhere dark:text-slate-400 md:text-sm">
              {comment.isDeleted
                ? getDeletedMessage(comment.deletedByType, isReply)
                : comment.content}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id={`comment-${comment.id}`} className="group flex gap-1 md:gap-2">
      <Link
        href={`/scholars/${comment.author?.id ?? "#"}`}
        prefetch={false}
        className="shrink-0 pt-1"
      >
        <div
          className={`overflow-hidden rounded-full bg-slate-100 transition hover:ring-2 hover:ring-blue-200 dark:border dark:border-slate-800 dark:bg-slate-900 ${
            isReply ? "h-8 w-8" : "h-9 w-9 md:h-10 md:w-10"
          }`}
        >
          {comment.author?.avatarUrl ? (
            <UserAvatar
              src={comment.author.avatarUrl}
              name={comment.author?.name}
            />
          ) : (
            <div
              className={`flex h-full w-full items-center justify-center font-bold text-slate-500 dark:text-slate-300 ${
                isReply ? "text-[10px] md:text-xs" : "text-xs md:text-sm"
              }`}
            >
              {comment.author?.name?.charAt(0).toUpperCase() || "?"}
            </div>
          )}
        </div>
      </Link>

      <div className="min-w-0 flex-1">
        <div
          className={`rounded-2xl rounded-tl-none border p-2.5 md:p-3 ${
            isReply
              ? "border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70"
              : "border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950/75"
          }`}
        >
          <div className="mb-1 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Link
                  href={`/scholars/${comment.author?.id ?? "#"}`}
                  prefetch={false}
                  className="truncate text-xs font-bold text-slate-900 hover:text-blue-600 hover:underline dark:text-slate-50 dark:hover:text-blue-300 md:text-sm"
                >
                  {comment.author?.name || "Scholar"}
                </Link>
                {comment.author?.institutionVerifiedAt ? (
                  <VerifiedBadge className="h-3.5 w-3.5" />
                ) : null}
                {!_locked && postAuthorId && comment.author?.id === postAuthorId && (
                  <span className="inline-flex items-center rounded-md bg-blue-100 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 md:text-[10px]">
                    Author
                  </span>
                )}
              </div>
              {comment.author?.handle ? (
                <Link
                  href={`/scholars/${comment.author?.id ?? "#"}`}
                  prefetch={false}
                  className="mt-0.5 block truncate text-[11px] font-medium text-slate-600 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-300 md:text-xs"
                >
                  @{comment.author?.handle}
                </Link>
              ) : null}
            </div>
            <span
              suppressHydrationWarning
              className={`font-medium ${
                isReply
                  ? "text-[10px] text-slate-500 md:text-[11px]"
                  : "text-[11px] text-slate-500 md:text-xs"
              }`}
            >
              Created {formatTimeAgo(comment.createdAt)}
            </span>
          </div>

          {editingId === comment.id ? (
            <form onSubmit={handleEditSubmit}>
              <MentionComposer
                name="content"
                value={editedContent}
                onChange={setEditedContent}
                placeholder="Update your comment..."
                mentionedUsers={editedMentions}
                onMentionedUsersChange={setEditedMentions}
                label="Edit"
                maxLength={MAX_COMMENT_BODY}
                rows={3}
              />
              <div className="mt-3 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900"
                >
                  Cancel
                </button>
                <SubmitBtn className="rounded-xl bg-slate-950 px-4 py-1.5 text-sm font-bold text-white transition hover:bg-slate-800 dark:bg-slate-950 dark:hover:bg-slate-800">
                  Save
                </SubmitBtn>
              </div>
            </form>
          ) : (
            <>
              <p className="wrap-break-word whitespace-pre-wrap text-xs text-slate-800 mt-2 wrap-anywhere dark:text-slate-300 md:text-sm">
                {renderMentionContent(comment.content, comment.mentions)}
              </p>
              <div className="mt-3 flex items-center justify-between gap-3">
                {wasEdited && (
                  <span
                    suppressHydrationWarning
                    className="text-xs font-semibold text-slate-500 dark:text-slate-500"
                  >
                    {`Edited ${formatTimeAgo(comment.editedAt)}`}
                  </span>
                )}
                <div className="ml-auto flex items-center gap-2 md:gap-3">
                  {isFrozen && (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 md:text-xs">
                      ❄ Frozen by moderators
                    </span>
                  )}
                  {/* Rendered for frozen comments too — the owner appeals
                      THROUGH this menu (AppealButton), so hiding it on
                      frozen comments would make appeals unreachable. */}
                  {!_locked && !comment.isDeleted && (
                    <ReportMenu
                      entityId={comment.id}
                      entityType="COMMENT"
                      module={COMMENT_REPORT_MODULE[module]}
                      ownerId={comment.author?.id ?? null}
                      currentUserId={currentUserId ?? null}
                      isFrozen={comment.isFrozen}
                      isDeleted={comment.isDeleted}
                      hasActiveAppeal={comment.hasActiveAppeal}
                    />
                  )}
                  {(!isFrozen || isOwner || canDelete) && !comment.isDeleted && (
                    <>
                      <CommentActionsDropdown
                        isOwner={canDelete}
                        canEdit={isOwner}
                        onEdit={() => setEditingId(comment.id)}
                        onDelete={handleDeleteComment}
                        onReply={!isFrozen && !_locked ? onReply : undefined}
                      />
                      {!isFrozen && !_locked && (
                        <CommentVoteButton
                          commentId={comment.id}
                          type={module}
                          initialTotalVotes={comment.totalVotes}
                          initialUserVote={comment.votes?.[0]?.voteType ?? null}
                          isOwnContent={isOwner}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {replyingToThis && null}
      </div>
    </div>
  );
}

// ============================================
// COMMENT THREAD (one parent + its lazy replies)
// ============================================
// Owns ONLY its own reply slice. Loading replies here never re-renders other
// threads or the parent CommentSection list.
export function CommentThread({
  comment: initialComment,
  module,
  targetId,
  currentUserId,
  postAuthorId,
  locked = false,
  onCountDelta,
  onRemoved,
}: {
  comment: CommentWithAuthorAndVotes;
  module: CommentEntityType;
  targetId: string;
  currentUserId: string | null;
  postAuthorId?: string | null;
  locked?: boolean;
  onCountDelta: (delta: number) => void;
  onRemoved: () => void;
}) {
  const { toast } = useToast();
  const userFrozen = useIsFrozen();
  const [comment, setComment] = useState(initialComment);
  // Local reply slice — starts empty unless the server preloaded a page.
  const [replies, setReplies] = useState<CommentWithAuthorAndVotes[]>(
    initialComment.replies ?? [],
  );
  const [replySkip, setReplySkip] = useState(initialComment.replies?.length ?? 0);
  const [pagedReplyIds, setPagedReplyIds] = useState(
    () => new Set((initialComment.replies ?? []).map((reply) => reply.id)),
  );
  const [replyPagesExhausted, setReplyPagesExhausted] = useState(false);
  // Keep the collapsed baseline separate from the full, already-loaded slice.
  // Wrapping up must never depend on pagination state; it only controls display.
  const [repliesExpanded, setRepliesExpanded] = useState(
    (initialComment.replies?.length ?? 0) > 0,
  );
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [activeReplyId, setActiveReplyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const openReplyForm = (id: string) =>
    setActiveReplyId((current) => (current === id ? null : id));

  // Materialized counter decides button visibility — zero extra queries.
  const hasMoreReplies =
    !replyPagesExhausted && (comment.totalReplies ?? 0) > replies.length;

  const visibleReplies = repliesExpanded ? replies : [];

  // "Add a reply" needs an open thread; the reply pager does not. On a deleted
  // parent post (`locked`) the discussion is read-only, but its existing
  // replies must stay reachable — hiding the pager made them disappear while
  // totalComments still counted them.
  const canReply =
    comment.isFrozen !== true && !locked && !userFrozen && !comment.isDeleted;
  const hasReplyPager =
    replies.length > 0 || hasMoreReplies || repliesExpanded;

  const activeReplyTarget = activeReplyId
    ? activeReplyId === comment.id
      ? comment
      : replies.find((reply) => reply.id === activeReplyId) ?? null
    : null;

  const loadMoreReplies = async () => {
    if (loadingReplies || !hasMoreReplies) return;
    setLoadingReplies(true);
    try {
      // Offset pagination tracks server-loaded rows only; optimistic replies
      // already visible locally should not move the server cursor.
      // Viewer identity is resolved inside the action.
      const next = await fetchReplies(module, comment.id, replySkip);
      const fetchedReplies = next ?? [];
      setReplySkip((skip) => skip + fetchedReplies.length);
      setReplyPagesExhausted(fetchedReplies.length < COMMENT_PAGE_SIZE);
      setPagedReplyIds((prev) => {
        const ids = new Set(prev);
        fetchedReplies.forEach((reply) => ids.add(reply.id));
        return ids;
      });
      setRepliesExpanded(true);
      setReplies((prev) => {
        const uniqueReplies = new Map(prev.map((reply) => [reply.id, reply]));
        fetchedReplies.forEach((reply) => uniqueReplies.set(reply.id, reply));
        return [...uniqueReplies.values()].sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        );
      });
    } catch (error) {
      reportError(error);
      toast({
        title: "Error",
        description: "Failed to load replies.",
        variant: "destructive",
      });
    } finally {
      setLoadingReplies(false);
    }
  };

  const handleReplyPosted = (reply: CommentWithAuthorAndVotes) => {
    setReplies((prev) => [...prev, reply]);
    if (reply.parentId === comment.id) {
      setComment((c) => ({
        ...c,
        totalReplies: (c.totalReplies ?? 0) + 1,
      }));
    } else {
      setReplies((prev) =>
        prev.map((item) =>
          item.id === reply.parentId
            ? { ...item, totalReplies: (item.totalReplies ?? 0) + 1 }
            : item,
        ),
      );
    }
    setReplyPagesExhausted(false);
    setRepliesExpanded(true);
    onCountDelta(1);
    setActiveReplyId(null);
  };

  const handleReplyRemoved = (replyId: string) => {
    const wasServerPaged = pagedReplyIds.has(replyId);

    setReplies((prev) => {
      if (!prev.some((reply) => reply.id === replyId)) return prev;
      return prev.filter((reply) => reply.id !== replyId);
    });
    setComment((c) => ({
      ...c,
      totalReplies: Math.max(0, (c.totalReplies ?? 0) - 1),
    }));
    if (!wasServerPaged) return;
    setReplySkip((skip) => Math.max(0, skip - 1));
    setPagedReplyIds((prev) => {
      const ids = new Set(prev);
      ids.delete(replyId);
      return ids;
    });
  };

  return (
    <div>
      <CommentCard
        comment={comment}
        isReply={false}
        module={module}
        targetId={targetId}
        currentUserId={currentUserId}
        postAuthorId={postAuthorId}
        replyingToThis={activeReplyId === comment.id}
        locked={locked}
        onReply={
          comment.isDeleted || comment.isFrozen || locked || userFrozen
            ? undefined
            : () => openReplyForm(comment.id)
        }
        onEdited={(next) => setComment(next)}
        onTombstoned={(deletedByType) =>
          setComment((c) => ({
            ...c,
            // RULE 4: soft delete — toggle isDeleted, keep the row intact.
            isDeleted: true,
            deletedByType: deletedByType ?? c.deletedByType,
          }))
        }
        onHardDeleted={() => onRemoved()}
        onCountDelta={onCountDelta}
        editingId={editingId}
        setEditingId={setEditingId}
        toast={(...args) => toast(...args)}
      />

      {/* 🔥 WRAPPER ADDED HERE: Indents everything past the parent avatar */}
      <div className="ml-10 md:ml-12">
        {replies.length > 0 && (
          <div className="mt-2 space-y-2 border-l-2 border-slate-100 pl-2 dark:border-slate-800 md:mt-3 md:space-y-3 md:pl-4">
            {visibleReplies.map((reply) => (
              <CommentCard
                key={reply.id}
                comment={reply}
                isReply={true}
                module={module}
                targetId={targetId}
                currentUserId={currentUserId}
                postAuthorId={postAuthorId}
                parentCommentAuthorId={comment.authorId}
                replyingToThis={false}
                locked={locked}
                onReply={
                  comment.isDeleted ||
                  comment.isFrozen ||
                  reply.isDeleted ||
                  reply.isFrozen ||
                  locked ||
                  userFrozen
                    ? undefined
                    : () => openReplyForm(reply.id)
                }
                onEdited={(next) =>
                  setReplies((prev) =>
                    prev.map((r) => (r.id === next.id ? next : r)),
                  )
                }
                onTombstoned={() => handleReplyRemoved(reply.id)}
                onHardDeleted={() => handleReplyRemoved(reply.id)}
                onCountDelta={onCountDelta}
                editingId={editingId}
                setEditingId={setEditingId}
                toast={(...args) => toast(...args)}
              />
            ))}
          </div>
        )}

        {(canReply || hasReplyPager) ? (
          <div className="mt-2 flex w-full items-center gap-2">
            {canReply && (
              <button
                type="button"
                onClick={() => openReplyForm(comment.id)}
                className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-slate-800 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-300 md:text-xs"
              >
                 <MessageCircle className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                Add a reply
                {activeReplyTarget?.id === comment.id ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}

            {hasReplyPager && (
              <button
                type="button"
                onClick={() => {
                  // Pagination wins over the collapse toggle: while another page
                  // exists the click must fetch the NEXT 5 replies, not wrap up
                  // the ones already loaded. Wrapping up only becomes possible
                  // once every reply has been paged in.
                  if (hasMoreReplies) {
                    void loadMoreReplies();
                  } else if (repliesExpanded) {
                    setRepliesExpanded(false);
                  } else {
                    setRepliesExpanded(true);
                  }
                }}
                disabled={loadingReplies}
                className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 transition-colors hover:text-blue-700 disabled:opacity-50 dark:text-blue-300 dark:hover:text-blue-200 md:text-xs"
              >
                {loadingReplies ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : !hasMoreReplies && repliesExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                {loadingReplies
                  ? "Loading..."
                  : `${
                      hasMoreReplies
                        ? "Load more replies"
                        : repliesExpanded
                          ? "Wrap up replies"
                          : replies.length === 0
                            ? "View replies"
                            : "View all replies"
                    } (${
                      // While another page exists, count DOWN what's left
                      // (total minus loaded) so the badge shrinks with every
                      // page fetched; once every reply is in, settle on the
                      // full total.
                      hasMoreReplies
                        ? Math.max(0, (comment.totalReplies ?? 0) - replies.length)
                        : (comment.totalReplies ?? 0)
                    })`}
              </button>
            )}

          </div>
        ) : null}

        {activeReplyTarget && !activeReplyTarget.isDeleted && !locked && !userFrozen && (
          <ReplyForm
            key={activeReplyTarget.id}
            targetId={targetId}
            module={module}
            parentComment={activeReplyTarget}
            initialMention={
              activeReplyTarget.id === comment.id
                ? undefined
                : activeReplyTarget.author?.id && activeReplyTarget.author.handle
                  ? { id: activeReplyTarget.author.id, handle: activeReplyTarget.author.handle }
                  : undefined
            }
            onSuccess={handleReplyPosted}
            toast={toast}
          />
        )}
      </div>
    </div>
  );
}
