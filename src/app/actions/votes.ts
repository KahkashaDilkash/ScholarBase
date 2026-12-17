"use server";

import { reportError } from "@/lib/report-error";

import {
  handleVoteTransaction,
  handleCommentVoteTransaction,
  ModuleKey,
} from "@/lib/transactions";
import { getActiveUser } from "@/lib/auth";
import { VoteType } from "@prisma/client";
import type { CommentEntityType } from "@/types/comments";
import { checkRateLimit, RATE_LIMIT_DEGRADED_ERROR, RATE_LIMIT_ERROR } from "@/lib/rate-limit";
import { queueNotification } from "@/lib/qstash";
import { revalidateProfileActivity } from "@/lib/tri-split/modules/profile-tab";

export async function voteOnContent(
  entityId: string,
  newVoteType: VoteType,
  module: ModuleKey,
) {
  // Graceful auth: frozen accounts must get a `{ success: false, error }`
  // payload (rendered as a toast) instead of a thrown Server Action error
  // that crashes the page. Logged-out users still redirect via
  // requireCurrentUser inside getActiveUser.
  const auth = await getActiveUser("You must be logged in to vote.");
  if (auth.frozen) {
    return {
      success: false,
      error: "Your account is frozen. You are restricted from voting on content.",
    };
  }
  const user = auth.user;

  if (!entityId || !newVoteType || !module) {
    throw new Error("Missing required parameters for voting.");
  }

  const rateLimit = await checkRateLimit({
    namespace: `vote:${module}`,
    key: user.id,
    limit: 120,
    window: "1 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return {
      success: false,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  try {
    const { totalVotes, userVote, notification } = await handleVoteTransaction(
      module,
      entityId,
      user.id,
      newVoteType,
    );

    // The transaction wrote a VOTED row for the voter. Activity is the only
    // cached surface it changes — the Content tab's counters are deliberately
    // left to their TTL — so expire just that tag.
    revalidateProfileActivity(user.id);

    if (notification) {
      void queueNotification({
        mode: "TARGETED",
        type: "NEW_VOTE",
        actorId: user.id,
        recipientId: notification.recipientId,
        targetType: notification.targetType,
        targetId: notification.targetId,
        title: "New Upvote",
        body: notification.body,
      }).catch((error) => reportError("QStash vote notification error:", error));
    }

    return { success: true, data: { totalVotes, userVote } };
  } catch (error) {
    reportError(`Error voting on ${module} (${entityId}):`, error);
    // Pass friendly guard errors (self-vote, frozen) through to the toast
    // instead of swallowing them behind a generic message.
    if (error instanceof Error && /own content|frozen/i.test(error.message)) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "An unexpected error occurred." };
  }
}

export async function toggleCommentVote(
  commentId: string,
  type: CommentEntityType,
  voteType: VoteType,
) {
  const auth = await getActiveUser("You must be logged in to vote.");
  if (auth.frozen) {
    return {
      success: false,
      error: "Your account is frozen. You are restricted from voting on content.",
    };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: `comment-vote:${type}`,
    key: user.id,
    limit: 120,
    window: "1 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return {
      success: false,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  try {
    const { totalVotes, userVote } = await handleCommentVoteTransaction(
      commentId,
      user.id,
      voteType,
      type,
    );

    // Same as a content vote: a comment-vote row is activity for the voter.
    revalidateProfileActivity(user.id);

    return { success: true, data: { totalVotes, userVote } };
  } catch (error) {
    reportError(`Error voting on comment (${commentId}):`, error);
    if (error instanceof Error && /own comment|frozen/i.test(error.message)) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "An unexpected error occurred." };
  }
}
