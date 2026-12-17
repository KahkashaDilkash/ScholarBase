"use server";

import type { ResearchGrantWithAuthor } from "@/types/cards";
import type { FilterValues } from "@/lib/list-filters/types";

import {
  loadContentPage,
  revalidateContent,
} from "@/lib/tri-split/modules/registry";
import { revalidateBookmarkersForDeletedContent } from "@/lib/tri-split/modules/profile-tab";
import { hideContentActivity } from "@/lib/activity";

import { cache } from "react";

import prisma from "@/lib/db";
import { resolvePostDeletePermission } from "@/lib/deletion";
import { getActiveUser, requireCurrentUser, isAuthorizedOrAdmin } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { readFormValue, readOptionalFormValue, assertRichTextWithinLimit } from "@/lib/form";
import { notifyFollowersOfActivity, deleteAllNotificationsForContent } from "@/lib/notifications";
import { validateExternalUrl } from "@/lib/external-url";
import {
  COMMENT_PAGE_SIZE,
  MAX_RESEARCH_GRANT_DESCRIPTION,
} from "@/lib/constants";
import { VISIBLE_PARENT_COMMENT_WHERE } from "@/lib/comment-visibility";

/** Parses the optional last date; returns null for rolling grants or throws on malformed input. */
function parseGrantDeadline(raw: string | null, isRolling: boolean): Date | null {
  if (isRolling || !raw?.trim()) return null;
  const deadline = new Date(raw);
  if (Number.isNaN(deadline.getTime())) {
    throw new Error("Last date to apply is not a valid date.");
  }
  return deadline;
}

export async function createResearchGrant(formData: FormData) {
  const auth = await getActiveUser("Please log in to share a research grant.");
  if (auth.frozen) return { success: false, error: auth.message, message: auth.message };
  const user = auth.user;
  const writeLimit = await enforceRateLimit({ namespace: "grant:create", key: user.id, limit: 10, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const title = readFormValue(formData, "title");
  const amount = readFormValue(formData, "amount");
  const description = readFormValue(formData, "description");
  assertRichTextWithinLimit(description, MAX_RESEARCH_GRANT_DESCRIPTION, "Description");
  const applyLink = readFormValue(formData, "applyLink");
  const infoLink = readFormValue(formData, "infoLink");
  const isRolling = formData.get("isRolling") === "on";
  let safeApplyLink: string | null;
  let safeInfoLink: string | null;
  let deadline: Date | null;
  try {
    safeApplyLink = validateExternalUrl(applyLink, "Apply link", undefined, true);
    safeInfoLink = validateExternalUrl(infoLink, "Information link");
    deadline = parseGrantDeadline(readOptionalFormValue(formData, "deadline"), isRolling);
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : "Invalid URL." };
  }

  const grant = await prisma.$transaction(async (tx) => {
    const newGrant = await tx.researchGrant.create({
      data: {
        title,
        amount: amount || null,
        description,
        applyLink: safeApplyLink,
        infoLink: safeInfoLink,
        deadline,
        isRolling,
        authorId: user.id,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            handle: true,
            avatarUrl: true, institutionVerifiedAt: true,
            followers: {
              where: { followerId: user.id },
              select: { followerId: true },
            },
          },
        },
        votes: { where: { userId: user.id }, select: { voteType: true } }, bookmarks: { where: { userId: user.id }, select: { id: true } },
      },
    });

    await tx.userActivity.create({
      data: {
        userId: user.id,
        action: "PUBLISHED",
        moduleType: "RESEARCH_GRANT",
        entityId: newGrant.id,
        entityTitle: newGrant.title,
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: { researchGrantCount: { increment: 1 } },
    });

    return newGrant;
  });

  await notifyFollowersOfActivity({
    actorId: user.id,
    type: "content-published",
    targetType: "ResearchGrant",
    targetId: grant.id,
    title: `${user.email?.split("@")[0] || "Someone"} shared a research grant`,
    body: amount ? `${title} - ${amount}` : title,
  });

  // Purge the cached research grant pages: publish must be visible at once, not after the TTL.
  revalidateContent("RESEARCH_GRANT", user.id);

  return { success: true, data: grant };
}

export async function updateResearchGrant(formData: FormData, grantId: string) {
  // Frozen owners may edit (to correct content before appealing).
  const user = await requireCurrentUser("Log in to edit this research grant.");
  const writeLimit = await enforceRateLimit({ namespace: "grant:edit", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const title = readFormValue(formData, "title");
  const amount = readFormValue(formData, "amount");
  const description = readFormValue(formData, "description");
  assertRichTextWithinLimit(description, MAX_RESEARCH_GRANT_DESCRIPTION, "Description");
  const applyLink = readFormValue(formData, "applyLink");
  const infoLink = readFormValue(formData, "infoLink");
  const isRolling = formData.get("isRolling") === "on";
  let safeApplyLink: string | null;
  let safeInfoLink: string | null;
  let deadline: Date | null;
  try {
    safeApplyLink = validateExternalUrl(applyLink, "Apply link", undefined, true);
    safeInfoLink = validateExternalUrl(infoLink, "Information link");
    deadline = parseGrantDeadline(readOptionalFormValue(formData, "deadline"), isRolling);
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : "Invalid URL." };
  }

  const grant = await prisma.researchGrant.findUnique({
    where: { id: grantId },
    select: { authorId: true },
  });

  if (!grant) {
    throw new Error("Research grant not found.");
  }
  if (!(await isAuthorizedOrAdmin(grant.authorId, user.id))) {
    throw new Error("Not authorized to edit this research grant.");
  }

  const updatedGrant = await prisma.researchGrant.update({
    where: { id: grantId },
    data: {
      title,
      amount: amount || null,
      description,
      applyLink: safeApplyLink,
      infoLink: safeInfoLink,
      deadline,
      isRolling,
      deadlineLabel: null,
      eligibility: null,
      editedAt: new Date(),
    },
  });

  // Purge the cached research grant pages: edit must be visible at once, not after the TTL.
  revalidateContent("RESEARCH_GRANT", grant.authorId);

  return { success: true, data: updatedGrant };
}

export async function deleteResearchGrant(grantId: string) {
  // Frozen owners may delete own content (read/edit/delete allowed, create blocked).
  const user = await requireCurrentUser("Log in to delete this research grant.");
  const writeLimit = await enforceRateLimit({ namespace: "grant:delete", key: user.id, limit: 20, window: "10 m" });
  if (!writeLimit.allowed) return { success: false as const, error: writeLimit.error };

  const grant = await prisma.researchGrant.findUnique({
    where: { id: grantId },
    select: { authorId: true, totalVotes: true, totalComments: true },
  });

  if (!grant) {
    throw new Error("Research grant not found.");
  }
  const deletedByType = await resolvePostDeletePermission(
    user.id,
    grant.authorId,
  );

  await prisma.$transaction(async (tx) => {
    await tx.researchGrant.update({
      where: { id: grantId },
      data: { isDeleted: true, deletedByType, deletedById: user.id },
    });

    await tx.user.update({
      where: { id: grant.authorId },
      data: { researchGrantCount: { decrement: 1 } },
    });

    if (grant.totalVotes !== 0) {
      await tx.user.update({
        where: { id: grant.authorId },
        data: { reputation: { decrement: grant.totalVotes } },
      });
    }

    // Hide this content's activity so a deleted grant stops appearing in
    // anyone's activity feed at once (not after the cache TTL).
    await hideContentActivity(tx, "RESEARCH_GRANT", grantId)

    // Delete every notification pointing at this grant and its comments.
    await deleteAllNotificationsForContent(tx, "RESEARCH_GRANT", grantId)
  });

  // Purge the cached research grant pages: soft delete must be visible at once, not after the TTL.
  revalidateContent("RESEARCH_GRANT", grant.authorId);

  // Purge every bookmarker's Bookmarks tab so a soft-deleted grant stops
  // inflating their bookmark count or showing a phantom "show more" arrow.
  await revalidateBookmarkersForDeletedContent("RESEARCH_GRANT", grantId);

  return { success: true, data: { deletedId: grantId, isDeleted: true as const, deletedByType, totalComments: grant.totalComments } };
}

/**
 * Loads one page of research grant rows for the
 * *current* viewer.
 *
 * Identity comes from the session, server-side — never from a client argument.
 * (This loader used to accept `userId` from the browser, so any caller could
 * read another user's vote / bookmark / follow state.)
 *
 * The cached viewer-agnostic batch plus the single-statement live overlay live
 * in `@/lib/tri-split/modules/registry`.
 */
export async function getResearchGrants(
  q?: string,
  limit = 10,
  cursor?: string,
  filters?: FilterValues,
  sort?: string,
) {
  return loadContentPage("RESEARCH_GRANT", {
    query: q,
    pageSize: limit,
    cursor,
    filters,
    sort,
  }) as Promise<ResearchGrantWithAuthor[]>;
}

export const getResearchGrantById = cache(
  async (grantId: string, userId?: string) => {
    return prisma.researchGrant.findUnique({
    where: { id: grantId, isDeleted: false },
      select: {
        id: true,
        title: true,
        amount: true,
        description: true,
        applyLink: true,
        infoLink: true,
        deadline: true,
        isRolling: true,
        deadlineLabel: true,
        createdAt: true,
        updatedAt: true,
        editedAt: true,
        authorId: true,
        author: {
          select: {
            id: true,
            name: true,
            handle: true,
            avatarUrl: true, institutionVerifiedAt: true,
            followers: userId
              ? { where: { followerId: userId }, select: { followerId: true } }
              : false,
          },
        },
        totalVotes: true,
        totalBookmarks: true,
        isFrozen: true,
        hasActiveAppeal: true,
        isDeleted: true,
        deletedByType: true,
        totalComments: true,
        votes: userId
          ? { where: { userId }, select: { voteType: true } }
          : false,
        bookmarks: userId ? { where: { userId }, select: { id: true } } : false,
        comments: {
          where: VISIBLE_PARENT_COMMENT_WHERE,
          // LAZY PAGINATION: first page of parents only; replies load on demand.
          orderBy: { createdAt: "desc" },
          take: COMMENT_PAGE_SIZE + 1,
          select: {
            isDeleted: true,
            isFrozen: true,
            hasActiveAppeal: true,
            deletedByType: true,
            id: true,
            content: true,
            createdAt: true,
            updatedAt: true,
            editedAt: true,
            parentId: true,
            authorId: true,
            author: {
              select: {
                id: true,
                name: true,
                handle: true,
                avatarUrl: true, institutionVerifiedAt: true,
              },
            },
            totalVotes: true,
            totalReplies: true,
            votes: userId
              ? { where: { userId }, select: { userId: true, voteType: true } }
              : false,
            mentions: true,
          },
        },
      },
    });
  },
);
