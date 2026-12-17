"use client";

import { reportError } from "@/lib/report-error";

import { useState, useEffect, useRef } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  createComment,
  fetchCommentAnchor,
  fetchParentComments,
} from "@/app/actions/comments";
import { COMMENT_PAGE_SIZE, MAX_COMMENT_BODY } from "@/lib/constants";
import { SubmitBtnWithAuth } from "@/components/ui/SubmitBtnWithAuth";
import { useToast } from "@/components/ui/Toast";
import { useAuthModal } from "./AuthModal";
import { emitCommentCount } from "@/lib/comment-count-store";
import type { CommentWithAuthorAndVotes, CommentEntityType } from "@/types/comments";
import { CommentThread, type MentionUser } from "./CommentThread";
import { MentionComposer } from "./MentionComposer";
import { COMMENT_CONTENT_TIP } from "@/constants/tooltips";
import { useIsFrozen } from "./FrozenUserProvider";

interface CommentSectionProps {
  /** First page of parent comments (parentId === null), length <= 5. */
  comments: CommentWithAuthorAndVotes[];
  targetId: string;
  module: CommentEntityType;
  currentUserId: string | null;
  postAuthorId?: string | null;
  /**
   * Materialized totalComments for this entity. The header/footer badge shows
   * the TRUE total even though only one page of comments is loaded, and stays
   * accurate via +/- deltas as comments and replies are added or deleted.
   */
  totalComments?: number;
  /** Read-only mode (frozen post): hides the composer and reply buttons. */
  locked?: boolean;
}

export function CommentSection({
  comments: initialComments,
  targetId,
  module,
  currentUserId,
  postAuthorId,
  totalComments,
  locked = false,
}: CommentSectionProps) {
  // Parent slice ONLY. Replies live inside each CommentThread's local state.
  // Dedupe by id so offset pagination (which can overlap when a new comment is
  // inserted server-side at the head) never yields two rows with the same key.
  const [parents, setParents] = useState<CommentWithAuthorAndVotes[]>(() => {
    const seen = new Set<string>();
    return initialComments
      .slice(0, COMMENT_PAGE_SIZE)
      .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  });
  const [parentSkip, setParentSkip] = useState(
    Math.min(initialComments.length, COMMENT_PAGE_SIZE),
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(
    initialComments.length > COMMENT_PAGE_SIZE,
  );
  const [parentsExpanded, setParentsExpanded] = useState(false);
  const [canCollapseParents, setCanCollapseParents] = useState(
    initialComments.length > COMMENT_PAGE_SIZE,
  );

  const [content, setContent] = useState("");
  const [mentionedUsers, setMentionedUsers] = useState<MentionUser[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const draftKey = `draft_comment_${module}_${targetId}`;
  const { toast } = useToast();
  const { openAuthModal } = useAuthModal();
  const queryClient = useQueryClient();
  // Frozen accounts cannot post or reply — proactively block the composer.
  const isUserFrozen = useIsFrozen();
  const anchorLoaded = useRef<string | null>(null);

  useEffect(() => {
    const encodedCommentId = window.location.hash.match(/^#comment-(.+)$/)?.[1];
    if (!encodedCommentId) return;
    const commentId = decodeURIComponent(encodedCommentId);
    if (anchorLoaded.current === commentId) return;
    anchorLoaded.current = commentId;

    const existing = parents.find((comment) =>
      comment.id === commentId || comment.replies?.some((reply) => reply.id === commentId),
    );
    if (existing) {
      requestAnimationFrame(() => document.getElementById(`comment-${commentId}`)?.scrollIntoView({ block: "center" }));
      return;
    }

    void fetchCommentAnchor(module, commentId).then((anchor) => {
      if (!anchor) return;
      setParents((current) => current.some((comment) => comment.id === anchor.id)
        ? current.map((comment) => comment.id === anchor.id ? { ...comment, replies: anchor.replies } : comment)
        : [anchor, ...current]);
      setParentsExpanded(true);
      setCanCollapseParents(true);
      requestAnimationFrame(() => setTimeout(() => document.getElementById(`comment-${commentId}`)?.scrollIntoView({ block: "center" }), 0));
    }).catch(() => {
      anchorLoaded.current = null;
    });
  }, [module, parents]);

  // Track how many comments are visible so the header badge stays accurate
  // without ever recounting the DB. Seed with the materialized totalComments
  // when available (only one PAGE of comments is actually loaded); fall back
  // to counting what was shipped for callers that don't pass it.
  const [visibleCount, setVisibleCount] = useState(() =>
    totalComments ??
    initialComments.reduce(
      (sum, c) => sum + (c.authorId ? 1 : 0) + (c.replies?.length ?? 0),
      0,
    ),
  );

  useEffect(() => {
    emitCommentCount(visibleCount);
  }, [visibleCount]);

  // Central counter handler: every thread reports +/-1 deltas here so we can
  // surgically update the feed cache (RULE 1).
  //
  // Note: this deliberately patches ONLY `["feed"]`. Detail pages are server
  // components that ship a fresh `totalComments` on navigation, and no client
  // query is ever registered under `[module, targetId]`, so patching that key
  // was a silent no-op. The on-page badge is driven by `visibleCount` above.
  const handleCountDelta = (delta: number) => {
    setVisibleCount((v) => Math.max(0, v + delta));
    queryClient.setQueriesData({ queryKey: ["feed"] }, (oldData) => {
      if (!Array.isArray(oldData)) return oldData;
      return oldData.map((item) => {
        const feedItem = item as { id: string; totalComments?: number };
        if (feedItem.id !== targetId || typeof feedItem.totalComments !== "number")
          return item;
        return {
          ...feedItem,
          totalComments: Math.max(0, feedItem.totalComments + delta),
        };
      });
    });
  };

  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem(draftKey);
      if (savedDraft) {
        const { content: savedContent, mentionedUsers: savedMentionedUsers } =
          JSON.parse(savedDraft);
        setContent(savedContent || "");
        setMentionedUsers(savedMentionedUsers || []);
      }
    } catch (error) {
      reportError("Failed to read draft from localStorage", error);
    }
  }, [draftKey]);

  const handleContentChange = (value: string) => {
    const currentMentions = mentionedUsers.filter((u) =>
      value.includes(`@${u.handle}`),
    );
    if (currentMentions.length !== mentionedUsers.length) {
      setMentionedUsers(currentMentions);
    }
    setContent(value);
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({ content: value, mentionedUsers: currentMentions }),
      );
    } catch (error) {
      reportError("Failed to save draft to localStorage", error);
    }
  };

  const loadMoreComments = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      // Viewer identity is resolved inside the action.
      const next = await fetchParentComments(module, targetId, parentSkip);
      if (next && next.length > 0) {
        setParentsExpanded(true);
        setCanCollapseParents(true);
        // Drop any rows we already hold (offset overlap after a head insert).
        setParents((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...next.filter((c) => !seen.has(c.id))];
        });
        setParentSkip((s) => s + next.length);
        if (next.length < COMMENT_PAGE_SIZE) setHasMore(false);
      } else {
        setHasMore(false);
      }
    } catch (error) {
      reportError(error);
      toast({ title: "Error", description: "Failed to load comments.", variant: "destructive" });
    } finally {
      setLoadingMore(false);
    }
  };

  // Single removal path shared by every rendered parent, so the collapse
  // boundary below never has to be duplicated across two render blocks.
  const removeParent = (commentId: string) =>
    setParents((prev) => prev.filter((c) => c.id !== commentId));

  const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isUserFrozen) {
      toast({
        title: "Error",
        description:
          "Your account is frozen. Commenting is disabled.",
        variant: "destructive",
      });
      return;
    }
    if (!currentUserId) {
      openAuthModal();
      return;
    }

    setSubmitting(true);
    const formData = new FormData();
    formData.append('content', content);
    formData.append('mentions', JSON.stringify(mentionedUsers.map((u) => ({ id: u.id, handle: u.handle }))));

    try {
      const response = await createComment(formData, targetId, module);

      if (!response?.success || !response.data) {
        // Backend may have rejected the comment (e.g. frozen account or rate
        // limit) — surface the exact reason instead of a generic fallback.
        const reason =
          response && "message" in response
            ? (response as { message?: string }).message
            : response && "error" in response
              ? (response as { error?: string }).error
              : "";
        toast({
          title: "Error",
          description: reason || "Failed to post comment. Please try again.",
          variant: "destructive",
        });
        return;
      }

      // RULE 1: optimistic local prepend — no revalidatePath, no refetch.
      setParents((prev) => {
        const newComment = response.data as CommentWithAuthorAndVotes;
        if (prev.some((c) => c.id === newComment.id)) return prev;
        return [newComment, ...prev];
      });
      handleCountDelta(1);

      toast({ title: "Success", description: "Comment posted successfully!"});
      setContent("");
      setMentionedUsers([]);
      localStorage.removeItem(draftKey);
    } catch (error) {
      toast({ title: "Error", description: "Failed to post comment. Please try again.", variant: "destructive"});
      reportError(error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="mt-4 sm:mt-6 p-4 sm:p-6 md:p-8 md:mt-8 sb-surface-strong rounded-xl"
      id="comments"
    >
      <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-slate-950 mb-3 sm:mb-4 md:mb-6">
        Discussion
      </h2>
      <div className="space-y-4 md:space-y-6">
        {locked ? (
          <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400">
            <span aria-hidden>❄</span>
            Commenting is disabled while this post is under moderation.
          </p>
        ) : isUserFrozen ? (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400"
          >
            <span aria-hidden>❄</span>
            Your account is frozen. You are restricted from posting or
            commenting.
          </p>
        ) : (
          <form
            onSubmit={handleFormSubmit}
            className="flex flex-col gap-3 sm:flex-row"
          >
              <div className="flex-1 min-w-0 flex flex-col gap-2">
              <MentionComposer
                name="content"
                value={content}
                onChange={handleContentChange}
                placeholder="Share your thoughts on this...type @ to mention a scholar"
                mentionedUsers={mentionedUsers}
                onMentionedUsersChange={setMentionedUsers}
                label="Add a comment"
                tooltip={COMMENT_CONTENT_TIP}
                maxLength={MAX_COMMENT_BODY}
                rows={3}
              />
              <div className="flex justify-end">
                <SubmitBtnWithAuth className="sb-button-primary w-full justify-center px-4 py-2 text-sm font-bold md:w-auto md:px-6 md:py-2.5 md:text-base" disabled={submitting} loadingText="Posting...">
                  Post Comment
                </SubmitBtnWithAuth>
              </div>
            </div>
          </form>
        )}

        <div className="space-y-4 md:space-y-6">
          {(parentsExpanded ? parents : parents.slice(0, COMMENT_PAGE_SIZE)).map(
            (comment) => (
              <CommentThread
                key={comment.id}
                comment={comment}
                module={module}
                targetId={targetId}
                currentUserId={currentUserId}
                postAuthorId={postAuthorId}
                locked={locked}
                onCountDelta={handleCountDelta}
                onRemoved={() => removeParent(comment.id)}
              />
            ),
          )}

          {parents.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center md:py-10 dark:border-slate-800 dark:bg-slate-950/70">
              <p className="text-sm font-medium text-slate-500 md:text-base dark:text-slate-400">
                No comments yet. Start the academic discussion!
              </p>
            </div>
          )}

          {(hasMore || canCollapseParents) && (
            <button
              type="button"
              onClick={() => {
                // Pagination wins over the collapse toggle: while another page
                // exists the click must fetch the NEXT 5 comments, not wrap up
                // the ones already loaded. Wrapping up only becomes possible
                // once every comment has been paged in.
                if (hasMore) {
                  void loadMoreComments();
                } else if (parentsExpanded) {
                  setParentsExpanded(false);
                } else {
                  setParentsExpanded(true);
                }
              }}
              disabled={loadingMore}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-sm font-bold text-blue-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:text-blue-300 dark:hover:bg-slate-900"
            >
              {loadingMore ? (
                <ChevronDown className="h-4 w-4" />
              ) : !hasMore && parentsExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              {loadingMore
                ? "Loading..."
                : hasMore
                  ? "Load more comments"
                  : parentsExpanded
                    ? "Wrap up comments"
                    : "View all comments"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
