"use server";

import { Prisma, JournalOutcome } from "@prisma/client";
import prisma from "@/lib/db";
import { resolvePostDeletePermission } from "@/lib/deletion";
import { getActiveUser, requireCurrentUser, isAuthorizedOrAdmin, getCurrentUser } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { readFormValue, assertRichTextWithinLimit } from "@/lib/form";
import { MAX_JOURNAL_REVIEW_FEEDBACK } from "@/lib/constants";
import { revalidateBookmarkersForDeletedContent, revalidateProfileContent } from "@/lib/tri-split/modules/profile-tab";
import {
  CARD_AUTHOR_SELECT,
  cardRelationsFor,
} from "@/lib/tri-split/card-relations";
import { hideContentActivity } from "@/lib/activity";
import { notifyFollowersOfActivity, notifyUserById, deleteAllNotificationsForContent, deleteAuthorNotificationsForContent } from "@/lib/notifications";

import type { JournalReviewWithAuthor } from "@/types/cards";

/**
 * Paginated slice of a journal's reviews, used as a one-item-per-slide
 * carousel. Mirrors `getSupervisorRecommendations`.
 *
 * Identity comes from the session, server-side — never from a client argument.
 * (This loader used to accept `userId` from the browser, so any caller could
 * read another user's vote / bookmark / follow state.)
 *
 * Deliberately NOT cached: this is a `take: 1` carousel scoped to one
 * `journalId`, so a cache key per journal would mint an entry per journal for
 * ~1KB of data — a memory leak with none of the benefit the top-level lists get.
 */
export async function getJournalReviews(
  journalId: string,
  skip: number = 0,
  take: number = 1,
) {
  const user = await getCurrentUser();
  const userId = user?.id;

  return prisma.journalReview.findMany({
    where: { journalId, isDeleted: false },
    skip,
    take,
    orderBy: { createdAt: "desc" },
    select: {
      ...cardRelationsFor("JOURNAL_REVIEW"),
      id: true,
      createdAt: true,
      updatedAt: true,
      rating: true,
      feedback: true,
      outcome: true,
      turnaroundTimeDays: true,
      editorialQualityScore: true,
      peerReviewRigorScore: true,
      isAnonymous: true,
      journalId: true,
      authorId: true,
      author: {
        select: {
          ...CARD_AUTHOR_SELECT,
          followers: userId
            ? { where: { followerId: userId }, select: { followerId: true } }
            : false,
        },
      },
      totalVotes: true,
      totalBookmarks: true,
      totalComments: true,
      isDeleted: true,
      deletedByType: true,
      votes: userId ? { where: { userId }, select: { voteType: true } } : false,
      bookmarks: userId ? { where: { userId }, select: { id: true } } : false,
    },
  });
}

/**
 * Aggregate stats for the journal detail page: average rating, per-star
 * distribution, total count and the viewer's own review id. Mirrors
 * `getSupervisorRecommendationMeta`.
 */
export async function getJournalReviewMeta(journalId: string) {
  // Identity comes from the session, server-side — never from a client
  // argument. This used to accept `userId` and filter the author's
  // `followers` relation by it, so any caller could read another user's
  // follow relationships.
  const user = await getCurrentUser();
  const userId = user?.id;

  // NOTE: no `isAnonymous` filter here — mirrors
  // `getSupervisorRecommendationMeta`. Anonymous reviews still count toward
  // totals/distribution and toward the viewer's own-review detection; the
  // duplicate guard in `createJournalReview` uses the same unfiltered scope,
  // so filtering here would show "No reviews yet" while create reports
  // "You already have a review".
  const reviews = await prisma.journalReview.findMany({
    // Live rows plus engaged tombstones. The tombstone is reachable in the
    // carousel, but it must not count toward the rating or the heading.
    where: { journalId, isDeleted: false },
    select: { id: true, rating: true, authorId: true, isDeleted: true },
  });

  const live = reviews.filter((r) => !r.isDeleted);
  const total = live.length;
  const avgRating =
    total > 0 ? live.reduce((sum, r) => sum + r.rating, 0) / total : 0;
  const ratingDistribution = [5, 4, 3, 2, 1].map((stars) => {
    const count = live.filter((r) => r.rating === stars).length;
    return {
      stars,
      count,
      percentage: total > 0 ? (count / total) * 100 : 0,
    };
  });

  const ownReview = userId
    ? live.find((r) => r.authorId === userId)
    : undefined;

  return {
    totalCount: total,
    /** Live + engaged tombstones — what the carousel can page through. */
    visibleCount: reviews.length,
    avgRating,
    ratingDistribution,
    hasUserReview: !!ownReview,
    userReviewId: ownReview?.id ?? null,
  };
}
// __END_PART_1__

// ============================================
// CREATE
// ============================================
export async function createJournalReview(
  formData: FormData,
  journalId: string,
) {
  const auth = await getActiveUser(
    "Log in to share a journal review and help other scholars!",
  );
  if (auth.frozen) return { success: false, error: auth.message, message: auth.message };
  const user = auth.user;
  const writeLimit = await enforceRateLimit({
    namespace: "journalReview:create",
    key: user.id,
    limit: 10,
    window: "10 m",
  });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  // Deleted journals are read-only: the add-review page already 404s, but the
  // action is reachable directly, so reject it here too.
  const journal = await prisma.journal.findFirst({
    where: { id: journalId, isDeleted: false },
    select: { id: true, title: true, author: { select: { id: true } } },
  });
  if (!journal) {
    return {
      success: false as const,
      error: "This journal has been deleted.",
    };
  }

  const rating = Number.parseInt(readFormValue(formData, "rating"), 10);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { success: false as const, error: "Rating must be between 1 and 5." };
  }
  const feedback = readFormValue(formData, "feedback");
  assertRichTextWithinLimit(feedback, MAX_JOURNAL_REVIEW_FEEDBACK, "Feedback");
  const outcome = readFormValue(formData, "outcome") as JournalOutcome;
  const turnaroundTimeDays = Number.parseInt(
    readFormValue(formData, "turnaroundTimeDays"),
    10,
  );
  const editorialQualityScore = Number.parseInt(
    readFormValue(formData, "editorialQualityScore"),
    10,
  );
  const peerReviewRigorScore = Number.parseInt(
    readFormValue(formData, "peerReviewRigorScore"),
    10,
  );
  const isAnonymous = formData.has("isAnonymous");

  // Prevent duplicate reviews (defense-in-depth alongside the partial unique
  // index). Soft-deleted reviews are excluded so a scholar can resubmit.
  const existing = await prisma.journalReview.findFirst({
    where: { journalId, authorId: user.id, isDeleted: false },
    select: { id: true },
  });

  if (existing) {
    return { success: false as const, error: "You already have a review for this journal." };
  }

  let review;
  try {
    review = await prisma.$transaction(async (tx) => {
      const newReview = await tx.journalReview.create({
        data: {
          rating,
          feedback,
          outcome,
          turnaroundTimeDays,
          editorialQualityScore,
          peerReviewRigorScore,
          isAnonymous,
          journalId,
          authorId: user.id,
        },
        // Include the relations the client-side caches expect so optimistic
        // list updates render correctly (owner detection, header, etc.)
        include: {
          ...cardRelationsFor("JOURNAL_REVIEW"),
          author: {
            select: {
              ...CARD_AUTHOR_SELECT,
              followers: {
                where: { followerId: user.id },
                select: { followerId: true },
              },
            },
          },
          votes: { where: { userId: user.id }, select: { voteType: true } },
          bookmarks: { where: { userId: user.id }, select: { id: true } },
        },
      });

      if (!isAnonymous) {
        await tx.userActivity.create({
          data: {
            userId: user.id,
            action: "PUBLISHED",
            moduleType: "JOURNAL_REVIEW",
            entityId: `${journalId}/${newReview.id}`,
            entityTitle: `${journal.title}|||${feedback.substring(0, 512)}`,
          },
        });
      }

      await tx.user.update({
        where: { id: user.id },
        data: {
          ...(isAnonymous ? {} : { journalReviewCount: { increment: 1 } }),
        },
      });

      // Materialized journal aggregates (Rule 2/3)
      await tx.journal.update({
        where: { id: journalId },
        data: {
          reviewCount: { increment: 1 },
          ratingSum: { increment: rating },
        },
      });

      return newReview;
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        success: false as const,
        error: "You have already submitted a review for this journal.",
      };
    }
    throw error;
  }

  if (!isAnonymous) revalidateProfileContent(user.id);

  // Anonymous reviews stay out of follower feeds, mirroring the
  // supervisor/journal contract.
  if (!isAnonymous) {
    await notifyFollowersOfActivity({
      actorId: user.id,
      type: "content-published",
      targetType: "JournalReview",
      targetId: `${journalId}/${review.id}`,
      title: `${user.email?.split("@")[0] || "Someone"} reviewed a journal`,
      body: `${journal.title} — ${rating}/5`,
    });

    // Tell the journal author someone reviewed it — anonymous reviews skip all
    // notification, and self-review can't happen (one review per author).
    if (journal.author.id !== user.id) {
      await notifyUserById({
        recipientId: journal.author.id,
        actorId: user.id,
        type: "journal-review-created",
        targetType: "JournalReview",
        targetId: `${journalId}/${review.id}`,
        title: `${user.email?.split("@")[0] || "Someone"} added a review to your journal`,
        body: `${journal.title} — ${rating}/5`,
      });
    }
  }

  return { success: true as const, data: review as JournalReviewWithAuthor };
}
// __END_PART_2__

// ============================================
// UPDATE
// ============================================
export async function updateJournalReview(
  formData: FormData,
  reviewId: string,
) {
  // Frozen owners may edit (to correct content before appealing).
  const user = await requireCurrentUser("Log in to edit this review.");
  const writeLimit = await enforceRateLimit({
    namespace: "journalReview:edit",
    key: user.id,
    limit: 20,
    window: "10 m",
  });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const rating = Number.parseInt(readFormValue(formData, "rating"), 10);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { success: false as const, error: "Rating must be between 1 and 5." };
  }
  const feedback = readFormValue(formData, "feedback");
  assertRichTextWithinLimit(feedback, MAX_JOURNAL_REVIEW_FEEDBACK, "Feedback");
  const outcome = readFormValue(formData, "outcome") as JournalOutcome;
  const turnaroundTimeDays = Number.parseInt(
    readFormValue(formData, "turnaroundTimeDays"),
    10,
  );
  const editorialQualityScore = Number.parseInt(
    readFormValue(formData, "editorialQualityScore"),
    10,
  );
  const peerReviewRigorScore = Number.parseInt(
    readFormValue(formData, "peerReviewRigorScore"),
    10,
  );
  const isAnonymous = formData.has("isAnonymous");

  try {
    const review = await prisma.journalReview.findUnique({
      where: { id: reviewId },
      select: {
        authorId: true,
        journalId: true,
        isAnonymous: true,
        rating: true,
        outcome: true,
        feedback: true,
        turnaroundTimeDays: true,
        editorialQualityScore: true,
        peerReviewRigorScore: true,
        journal: { select: { author: { select: { id: true } } } },
      },
    });

    if (!review) {
      return { success: false as const, error: "Review not found." };
    }
    if (!(await isAuthorizedOrAdmin(review.authorId, user.id))) {
      return { success: false as const, error: "Not authorized to edit this review." };
    }

    const updatedReview = await prisma.$transaction(async (tx) => {
      const updated = await tx.journalReview.update({
        where: { id: reviewId },
        data: {
          rating,
          feedback,
          outcome,
          turnaroundTimeDays,
          editorialQualityScore,
          peerReviewRigorScore,
          isAnonymous,
          editedAt: new Date(),
        },
        include: {
          ...cardRelationsFor("JOURNAL_REVIEW"),
        },
      });

      // Anonymity toggle: keep the profile content counter honest (Rule 3).
      if (!review.isAnonymous && isAnonymous) {
        await tx.user.update({
          where: { id: review.authorId },
          data: { journalReviewCount: { decrement: 1 } },
        });
        await tx.userActivity.deleteMany({
          where: {
            userId: review.authorId,
            action: "PUBLISHED",
            moduleType: "JOURNAL_REVIEW",
            OR: [
              { entityId: reviewId },
              { entityId: `${review.journalId}/${reviewId}` },
            ],
          },
        });
        // Identity toggle: remove the author's own notifications for this
        // review so a non-anon → anon switch doesn't leak who published it.
        await deleteAuthorNotificationsForContent(
          tx,
          review.authorId,
          [reviewId, `${review.journalId}/${reviewId}`],
        );
      } else if (review.isAnonymous && !isAnonymous) {
        await tx.user.update({
          where: { id: review.authorId },
          data: { journalReviewCount: { increment: 1 } },
        });
        await tx.userActivity.create({
          data: {
            userId: review.authorId,
            action: "PUBLISHED",
            moduleType: "JOURNAL_REVIEW",
            entityId: `${review.journalId}/${reviewId}`,
            entityTitle: `${updated.journal.title}|||${feedback.substring(0, 512)}`,
          },
        });
      }

      // Materialized journal aggregates (Rule 2/3): a rating edit shifts the
      // running sum; an anonymity flip does not touch the journal aggregates.
      const ratingDelta = rating - review.rating;
      if (ratingDelta !== 0) {
        await tx.journal.update({
          where: { id: review.journalId },
          data: { ratingSum: { increment: ratingDelta } },
        });
      }

      return updated;
    });

    // Anonymous → public flip-back re-announces to followers AND the journal
    // author (the non-anon → anon path deleted all of the reviewer's own rows
    // for this content via deleteAuthorNotificationsForContent). A plain edit
    // of an already-public review stays silent.
    if (review.isAnonymous && !isAnonymous) {
      await notifyFollowersOfActivity({
        actorId: user.id,
        type: "content-published",
        targetType: "JournalReview",
        targetId: `${review.journalId}/${reviewId}`,
        title: `${user.email?.split("@")[0] || "Someone"} reviewed a journal`,
        body: `${updatedReview.journal.title} — ${rating}/5`,
      });
      if (review.journal?.author.id !== user.id) {
        await notifyUserById({
          recipientId: review.journal.author.id,
          actorId: user.id,
          type: "journal-review-created",
          targetType: "JournalReview",
          targetId: `${review.journalId}/${reviewId}`,
          title: `${user.email?.split("@")[0] || "Someone"} added a review to your journal`,
          body: `${updatedReview.journal.title} — ${rating}/5`,
        });
      }
    }

    return { success: true as const, data: updatedReview as JournalReviewWithAuthor };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes("authorized") || error.message.includes("not found"))
    ) {
      return { success: false as const, error: error.message };
    }
    throw error;
  }
}
// __END_PART_3__

// ============================================
// DELETE (soft) — mirrors deleteRecommendation
// ============================================
export async function deleteJournalReview(reviewId: string) {
  // Frozen owners may delete own content (read/edit/delete allowed, create blocked).
  const user = await requireCurrentUser("Log in to delete this review.");
  const writeLimit = await enforceRateLimit({
    namespace: "journalReview:delete",
    key: user.id,
    limit: 20,
    window: "10 m",
  });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const review = await prisma.journalReview.findUnique({
    where: { id: reviewId },
    select: {
      authorId: true,
      journalId: true,
      totalVotes: true,
      totalBookmarks: true,
      totalComments: true,
      isAnonymous: true,
      rating: true,
    },
  });

  if (!review) {
    throw new Error("Review not found.");
  }
  const deletedByType = await resolvePostDeletePermission(
    user.id,
    review.authorId,
  );

  await prisma.$transaction(async (tx) => {
    await tx.journalReview.update({
      where: { id: reviewId },
      data: { isDeleted: true, deletedByType, deletedById: user.id },
    });

    // Materialized journal aggregates (Rule 2/3): the journal-level rating
    // average is unaffected by anonymity, but the author profile counter is.
    await tx.journal.update({
      where: { id: review.journalId },
      data: {
        reviewCount: { decrement: 1 },
        ratingSum: { decrement: review.rating },
      },
    });

    await tx.user.update({
      where: { id: review.authorId },
      data: {
        ...(review.isAnonymous ? {} : { journalReviewCount: { decrement: 1 } }),
      },
    });

    if (review.totalVotes !== 0) {
      await tx.user.update({
        where: { id: review.authorId },
        data: { reputation: { decrement: review.totalVotes } },
      });
    }

    // Hide this content's activity so a deleted review stops appearing in
    // anyone's activity feed at once (not after the cache TTL). COMMENTED rows
    // store the bare id while publish / vote rows store the nested route id,
    // so hide against both.
    const reviewNested =
      review.journalId ? `${review.journalId}/${reviewId}` : undefined;
    await hideContentActivity(
      tx,
      "JOURNAL_REVIEW",
      reviewId,
      ...(reviewNested ? [reviewNested] : [])
    )

    // Delete every notification pointing at this review and its comments,
    // using both the bare id and the nested journalId/reviewId composite.
    await deleteAllNotificationsForContent(tx, "JOURNAL_REVIEW", reviewId)
  });

  revalidateProfileContent(review.authorId);

  // Purge every bookmarker's Bookmarks tab so a soft-deleted review stops
  // inflating their bookmark count or showing a phantom "show more" arrow.
  await revalidateBookmarkersForDeletedContent("JOURNAL_REVIEW", reviewId);

  return {
    success: true,
    data: {
      deletedId: reviewId,
      journalId: review.journalId,
      isDeleted: true as const,
      deletedByType,
      totalComments: review.totalComments,
      // Used by both delete UIs to decrement the right star bucket.
      rating: review.rating,
    },
  };
}
