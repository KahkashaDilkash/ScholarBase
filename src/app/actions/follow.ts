"use server";

import { reportError } from "@/lib/report-error";

import prisma from "@/lib/db";
import { FROZEN_ACTION_MESSAGE, getCurrentUser } from "@/lib/auth";
import { notifyUserById } from "@/lib/notifications";
import { handleFollowTransaction } from "@/lib/transactions";
import { revalidateProfileActivity } from "@/lib/tri-split/modules/profile-tab";
import { checkRateLimit, RATE_LIMIT_DEGRADED_ERROR, RATE_LIMIT_ERROR } from "@/lib/rate-limit";

export async function toggleFollow(
  followingId: string,
): Promise<{ success: boolean; isFollowing: boolean; error?: string }> {
  const authUser = await getCurrentUser();

  if (!authUser) {
    return { success: false, isFollowing: false, error: "UNAUTHORIZED" };
  }

  // Frozen accounts cannot create new follows (read/edit/delete own allowed only).
  // Uses the same getCurrentUser mock surface as before so unit tests don't need
  // a getActiveUser mock; a single indexed PK lookup checks the frozen flag.
  const dbUser = await prisma.user.findUnique({
    where: { id: authUser.id },
    select: { isFrozen: true },
  });
  if (dbUser?.isFrozen) {
    return { success: false, isFollowing: false, error: FROZEN_ACTION_MESSAGE };
  }

  if (!followingId || authUser.id === followingId) {
    return {
      success: false,
      isFollowing: false,
      error: "Invalid user to follow",
    };
  }

  const rateLimit = await checkRateLimit({
    namespace: "follow:toggle",
    key: authUser.id,
    limit: 30,
    window: "1 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return {
      success: false,
      isFollowing: false,
      error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR,
    };
  }

  try {
    const { wasFollowing } = await handleFollowTransaction(
      authUser.id,
      followingId,
    );

    const isNowFollowing = !wasFollowing;

    if (isNowFollowing) {
      // The follow wrote a FOLLOWED row for the follower; unfollowing leaves
      // that row in place, so only a new follow dirties the Activity tab.
      revalidateProfileActivity(authUser.id);

      const follower = await prisma.user.findUnique({
        where: { id: authUser.id },
        select: { name: true },
      });
      await notifyUserById({
        recipientId: followingId,
        actorId: authUser.id,
        type: "follow",
        targetType: "profile",
        // All new followers of the same recipient share one rollup key.
        targetId: followingId,
        title: `${follower?.name || "Someone"} started following you`,
        body: `You have a new follower: ${follower?.name || "a new user"}.`,
      });
    }

    return { success: true, isFollowing: isNowFollowing };
  } catch (error) {
    reportError("Error in toggleFollow:", error);
    return {
      success: false,
      isFollowing: false,
      error: "Something went wrong",
    };
  }
}

export async function getFollowers(
  userId: string,
  take: number = 50,
) {
  // The viewer is resolved server-side; this used to accept a client-supplied
  // `currentUserId` and filter each row's `followers` by it, leaking the
  // caller's ability to read another user's follow relationships.
  const viewer = await getCurrentUser();
  const currentUserId = viewer?.id;

  const follows = await prisma.follows.findMany({
    where: { followingId: userId },
    take,
    select: {
      follower: {
        select: {
          id: true,
          name: true,
          handle: true,
          avatarUrl: true, institutionVerifiedAt: true,
          followers: currentUserId
            ? {
              where: { followerId: currentUserId },
              select: { followerId: true },
            }
            : false,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return follows.map((f) => {
    const { followers, ...follower } = f.follower;
    return {
      ...follower,
      isFollowing: !!followers?.length,
      isOwnProfile: currentUserId === follower.id,
    };
  });
}

export async function getFollowersWithCursor(
  userId: string,
  take: number = 10,
  cursor?: string,
) {
  // The viewer is resolved server-side; this used to accept a client-supplied
  // `currentUserId` and filter each row's `followers` by it, leaking the
  // caller's ability to read another user's follow relationships.
  const viewer = await getCurrentUser();
  const currentUserId = viewer?.id;

  const follows = await prisma.follows.findMany({
    where: {
      followingId: userId,
      ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}),
    },
    take,
    select: {
      follower: {
        select: {
          id: true,
          name: true,
          handle: true,
          avatarUrl: true, institutionVerifiedAt: true,
          followers: currentUserId
            ? {
              where: { followerId: currentUserId },
              select: { followerId: true },
            }
            : false,
        },
      },
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const hasMore = follows.length === take;
  const nextCursor = hasMore
    ? follows[follows.length - 1].createdAt.toISOString()
    : null;

  return {
    users: follows.map((f) => {
      const { followers, ...follower } = f.follower;
      return {
        ...follower,
        isFollowing: !!followers?.length,
        isOwnProfile: currentUserId === follower.id,
      };
    }),
    nextCursor,
    hasMore,
  };
}

export async function getFollowing(
  userId: string,
  take: number = 50,
) {
  // The viewer is resolved server-side; this used to accept a client-supplied
  // `currentUserId` and filter each row's `followers` by it, leaking the
  // caller's ability to read another user's follow relationships.
  const viewer = await getCurrentUser();
  const currentUserId = viewer?.id;

  const follows = await prisma.follows.findMany({
    where: { followerId: userId },
    take,
    select: {
      following: {
        select: {
          id: true,
          name: true,
          handle: true,
          avatarUrl: true, institutionVerifiedAt: true,
          followers: currentUserId
            ? {
              where: { followerId: currentUserId },
              select: { followerId: true },
            }
            : false,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return follows.map((f) => {
    const { followers, ...following } = f.following;
    return {
      ...following,
      isFollowing: !!followers?.length,
      isOwnProfile: currentUserId === following.id,
    };
  });
}

export async function getFollowingWithCursor(
  userId: string,
  take: number = 10,
  cursor?: string,
) {
  // The viewer is resolved server-side; this used to accept a client-supplied
  // `currentUserId` and filter each row's `followers` by it, leaking the
  // caller's ability to read another user's follow relationships.
  const viewer = await getCurrentUser();
  const currentUserId = viewer?.id;

  const follows = await prisma.follows.findMany({
    where: {
      followerId: userId,
      ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}),
    },
    take,
    select: {
      following: {
        select: {
          id: true,
          name: true,
          handle: true,
          avatarUrl: true, institutionVerifiedAt: true,
          followers: currentUserId
            ? {
              where: { followerId: currentUserId },
              select: { followerId: true },
            }
            : false,
        },
      },
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const hasMore = follows.length === take;
  const nextCursor = hasMore
    ? follows[follows.length - 1].createdAt.toISOString()
    : null;

  return {
    users: follows.map((f) => {
      const { followers, ...following } = f.following;
      return {
        ...following,
        isFollowing: !!followers?.length,
        isOwnProfile: currentUserId === following.id,
      };
    }),
    nextCursor,
    hasMore,
  };
}
