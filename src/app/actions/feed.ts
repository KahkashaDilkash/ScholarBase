"use server";

import { reportError } from "@/lib/report-error";

import { cache } from "react";

import prisma from "@/lib/db";
import { resolvePostDeletePermission } from "@/lib/deletion";
import { getCurrentUser, requireCurrentUser, getActiveUser, isAuthorizedOrAdmin } from "@/lib/auth";
import { readFormValue } from "@/lib/form";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { isSearchableQuery } from "@/lib/search-guard";
import { allowSearchRequest } from "@/lib/search-rate-limit";

import { COMMENT_PAGE_SIZE, MAX_SOCIAL_POST_CONTENT } from "@/lib/constants";
import { getRichTextLength } from "@/lib/html";
import { formatNotificationPreview } from "@/lib/notification-text";
import { VISIBLE_PARENT_COMMENT_WHERE } from "@/lib/comment-visibility";
import {
  handleVoteTransaction,
  createCommentTransaction,
  deleteCommentTransaction,
} from "@/lib/transactions";
import { loadContentPage, revalidateContent } from "@/lib/tri-split/modules/registry";
import { revalidateBookmarkersForDeletedContent } from "@/lib/tri-split/modules/profile-tab";
import { hideContentActivity } from "@/lib/activity";
import { POST_METADATA_SELECT } from "@/types/feed";
import type { SocialPostFeedItem } from "@/types/feed";
import { VoteType, DeletedByType } from "@prisma/client";

import {
  notifyFollowersOfActivity,
  notifyMentionedUsers,
  resolveMentionedUsers,
  deleteAllNotificationsForContent,
} from "@/lib/notifications";
import {
  deleteContentImagePaths,
  extractCoverImagePath,
} from "@/lib/supabase-storage";
import { promoteContentImages } from "@/lib/content-images";
import { queueNotification } from "@/lib/qstash";
import type { SocialPostWithAuthor } from "@/types/cards";
import type { MentionUser } from "@/components/interactions/CommentThread";

// Reusable include for the materialized-counter post shape used by the
// client query cache (author + votes relationship; scalars like
// totalVotes/totalComments are returned automatically by `include`).
const socialPostInclude = {
  author: {
    select: {
      id: true,
      name: true,
      handle: true,
      avatarUrl: true, institutionVerifiedAt: true,
    },
  },
  votes: {
    select: { userId: true, voteType: true },
  },
  bookmarks: {
    select: { id: true },
  },
} as const;

// Helper to cast a Prisma SocialPost result to SocialPostWithAuthor.
// Prisma returns mentions as JsonValue; we cast it to MentionUser[] | null.
function castPost(post: {
  id: string;
  content: string;
  imageUrl: string | null;
  imageUrls: string[];
  authorId: string;
  createdAt: Date;
  updatedAt: Date;
  editedAt: Date | null;
  isFrozen: boolean;
  hasActiveAppeal: boolean;
  totalVotes: number;
  totalBookmarks: number;
  totalComments: number;
  trendingScore: number;
  isDeleted: boolean;
  deletedByType: DeletedByType | null;
  deletedById: string | null;
  reportCount: number;
  mentions?: unknown;
  author: {
    id: string;
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
  };
  votes: { userId: string; voteType: VoteType }[] | false;
  bookmarks: { id: string }[] | false;
}): SocialPostWithAuthor {
  return {
    ...post,
    mentions: Array.isArray(post.mentions)
      ? (post.mentions as MentionUser[])
      : null,
  };
}

/**
 * Loads one page of the Research Feed for the *current* viewer.
 *
 * Identity comes from the session, server-side — never from a client argument.
 * (The previous `getFeed` accepted a `userId` from the browser, so any caller
 * could read another user's vote/bookmark/follow state.)
 *
 * The split itself is configured under the `FEED` key in
 * `@/lib/tri-split/modules/registry`: a cached viewer-agnostic batch plus a
 * single-statement live overlay.
 */
export async function fetchFeedPage(
  tab?: string,
  query?: string,
  pageSize?: number,
  cursor?: string,
): Promise<SocialPostFeedItem[]> {
  const user = await getCurrentUser();

  // P0-3: search is the only unbounded read on this route — anyone can call it
  // in a loop, and every call spends the shared Supabase connection pool. The
  // minimum-length guard lives in the `buildWhere` implementations; this is the
  // brake for long queries, via the same helper every other search surface uses
  // so the limit cannot drift between them.
  if (isSearchableQuery(query)) {
    if (!(await allowSearchRequest("feed", user?.id))) {
      // Return an empty page rather than throwing: this function feeds a server
      // component and the client's pagination loader, so an exception would
      // blow up the whole feed to communicate a throttle. The empty state
      // already reads as "nothing matched".
      return [];
    }
  }

  // `tab` is accepted for call-site compatibility but only "all" and
  // "trending" exist today; a viewer-scoped "following" tab is not built yet and
  // the shared factory keeps the viewer out of filters, so it arrives later as a
  // registry-wide capability rather than a feed-only special case.
  void tab;

  try {
    return (await loadContentPage("FEED", {
      query,
      pageSize,
      cursor,
    })) as SocialPostFeedItem[];
  } catch (err) {
    // Return an empty page rather than throwing: this function feeds a server
    // component and an exception would tear down the whole feed to communicate
    // a transient database or network failure. The empty state already reads
    // as "nothing matched".
    reportError("[fetchFeedPage] unexpected error loading feed:", err);
    return [];
  }
}

export const getPost = cache(async (id: string, userId?: string) => {
  return prisma.socialPost.findUnique({
    where: { id, isDeleted: false },
    select: {
      id: true,
      content: true,
      imageUrl: true,
      createdAt: true,
      updatedAt: true,
      editedAt: true,
      authorId: true,
      mentions: true,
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
      // RULE 6: Use materialized counters and filtered selects
      totalVotes: true,
      totalBookmarks: true,
      isFrozen: true,
      hasActiveAppeal: true,
      isDeleted: true,
      deletedByType: true,
      totalComments: true,
      votes: userId ? { where: { userId }, select: { voteType: true } } : false,
      bookmarks: userId ? { where: { userId }, select: { id: true } } : false,
      // LAZY PAGINATION: ship only the first page of parent comments.
      // Replies are fetched on demand by CommentThread via fetchReplies().
      comments: {
        where: VISIBLE_PARENT_COMMENT_WHERE,
        select: {
          id: true,
          content: true,
          createdAt: true,
          updatedAt: true,
          editedAt: true,
          parentId: true,
          authorId: true,
          isDeleted: true,
          isFrozen: true,
          hasActiveAppeal: true,
          deletedByType: true,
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
            ? { where: { userId }, select: { voteType: true } }
            : false,
          mentions: true,
        },
        orderBy: { createdAt: "desc" },
        take: COMMENT_PAGE_SIZE + 1,
      },
    },
  });
});

/**
 * Slim metadata row for the detail page's `generateMetadata`.
 *
 * Kept separate from the body query because `generateMetadata` and the page
 * call `getPost` with *different* argument tuples, so React's request-level
 * `cache()` cannot dedupe them and the full post query (comments, votes,
 * bookmarks, followers) ran twice per detail page request. Metadata needs none
 * of that.
 *
 * Lives beside `getPost` rather than in the listing registry: this is a
 * single-row detail read, not a cached list, so it has no business declaring a
 * cache tag, pagination, a live overlay or a search floor.
 */
export async function getPostMetadata(id: string) {
  return prisma.socialPost.findUnique({
    where: { id, isDeleted: false },
    select: POST_METADATA_SELECT,
  });
}

export async function createSocialPost(formData: FormData) {
  const auth = await getActiveUser("You must be logged in to post.");
  if (auth.frozen) {
    return { success: false, error: auth.message, message: auth.message };
  }
  const authUser = auth.user;

  try {
    const rateLimit = await checkRateLimit({
    namespace: "post:create",
    key: authUser.id,
    limit: 10,
    window: "10 m",
    onDegraded: "closed",
  });

    if (!rateLimit.allowed) {
      return { success: false, error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR };
    }

  const [content, user] = await Promise.all([
    readFormValue(formData, "content"),
    prisma.user.findUnique({
      where: { id: authUser.id },
      select: { name: true, email: true },
    }),
  ]);

  const imageUrl = formData.get("imageUrl") as string | null;

  const contentLength = getRichTextLength(content);
  if (contentLength === 0) {
    return { success: false, message: "Content cannot be empty." };
  }
  if (contentLength > MAX_SOCIAL_POST_CONTENT) {
    return {
      success: false,
      message: `Post content cannot exceed ${MAX_SOCIAL_POST_CONTENT} characters.`,
    };
  }
  if (!user) {
    throw new Error("User not found in database.");
  }

  const mentions = await resolveMentionedUsers(content);
  let publishedImageUrl: string | null = null;
  if (imageUrl) {
    const promoted = await promoteContentImages({
      coverKind: "social",
      imageUrl,
      html: "",
      userId: authUser.id,
    });
    if (!promoted.ok) throw new Error("Invalid post image.");
    publishedImageUrl = promoted.coverUrl;
  }

  const plainPreview = formatNotificationPreview(content);

  const post = await prisma.$transaction(async (tx) => {
    const newPost = await tx.socialPost.create({
      data: {
        content,
        imageUrl: publishedImageUrl || undefined,
        imageUrls: publishedImageUrl ? [publishedImageUrl] : [],
        authorId: authUser.id,
        mentions: mentions ?? undefined,
      },
      include: socialPostInclude,
    });

    await tx.userActivity.create({
      data: {
        userId: authUser.id,
        action: "PUBLISHED",
        moduleType: "SOCIAL_POST",
        entityId: newPost.id,
        entityTitle: plainPreview.slice(0, 100),
      },
    });

    await tx.user.update({
      where: { id: authUser.id },
      data: { socialPostCount: { increment: 1 } },
    });

    return newPost;
  });

  await Promise.all([
    notifyFollowersOfActivity({
      actorId: authUser.id,
      type: "content-published",
      targetType: "post",
      targetId: post.id,
      title: `${user.name || user.email?.split("@")[0] || "Someone"} posted an update`,
      body: plainPreview.slice(0, 120),
    }),
    notifyMentionedUsers({
      actorId: authUser.id,
      content,
      type: "post-mention",
      targetType: "post",
      targetId: post.id,
      titleFactory: (handle) => `@${handle} mentioned you in a post`,
      bodyFactory: () => plainPreview.slice(0, 120),
      mentions,
    }),
  ]);

  // Read-your-own-writes: purge the cached public feed so the new post is
  // visible to everyone on the very next request, and name the author so their
  // own profile Content and Activity tabs go with it.
  revalidateContent("FEED", authUser.id);

  return { success: true, data: castPost(post) };
  } catch (error) {
    reportError("[CreateSocialPostAction Error]:", error);
    return {
      success: false,
      message: "Unable to publish post. Please check the image and try again.",
    };
  }
}

export async function updateSocialPost(formData: FormData, postId: string) {
  // Frozen owners may edit (to correct content before appealing).
  const user = await requireCurrentUser("Log in to edit this post.");

  try {
    const rateLimit = await checkRateLimit({
    namespace: "post:edit",
    key: user.id,
    limit: 20,
    window: "10 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return { success: false, message: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR };
  }

  const content = readFormValue(formData, "content");
  const contentLength = getRichTextLength(content);
  if (contentLength === 0) {
    return { success: false, message: "Content cannot be empty." };
  }
  if (contentLength > MAX_SOCIAL_POST_CONTENT) {
    return {
      success: false,
      message: `Post content cannot exceed ${MAX_SOCIAL_POST_CONTENT} characters.`,
    };
  }

  const hasImageField = formData.has("imageUrl");
  const requestedImageUrl = hasImageField
    ? (formData.get("imageUrl") as string | null)?.trim() || null
    : null;

  const post = await prisma.socialPost.findUnique({
    where: { id: postId },
    select: { authorId: true, imageUrl: true },
  });

  if (!post) return { success: false, message: "Post not found." };
  if (!(await isAuthorizedOrAdmin(post.authorId, user.id))) {
    throw new Error("Not authorized to edit this post.");
  }

  const mentions = await resolveMentionedUsers(content);

  // Persist the edit first so the DB is the source of truth. Then delete the
  // old image from Storage only after the update has succeeded — so if the
  // user changes their mind before saving, the original image is preserved,
  // and if the update fails, the old image is never deleted.
  const oldImage = post.imageUrl;
  let newImage: string | null = null;
  if (!hasImageField) {
    newImage = oldImage;
  } else if (requestedImageUrl) {
    if (requestedImageUrl === oldImage) {
      newImage = requestedImageUrl;
    } else {
      const promoted = await promoteContentImages({
        coverKind: "social",
        imageUrl: requestedImageUrl,
        html: "",
        userId: user.id,
      });
      newImage = promoted.ok ? promoted.coverUrl : null;
    }
  }

  if (requestedImageUrl && !newImage) {
    throw new Error("Invalid post image.");
  }

  const updatedPost = await prisma.socialPost.update({
    where: { id: postId },
    data: {
      content,
      imageUrl: newImage,
      imageUrls: newImage ? [newImage] : [],
      editedAt: new Date(),
      mentions: mentions ?? undefined,
    },
    include: {
      ...socialPostInclude,
      author: {
        ...socialPostInclude.author,
        select: {
          ...socialPostInclude.author.select,
          followers: {
            where: { followerId: user.id },
            select: { followerId: true },
          },
        },
      },
    },
  });

  if (oldImage && oldImage !== newImage) {
    const oldPath = extractCoverImagePath(oldImage);
    if (oldPath) {
      await deleteContentImagePaths([oldPath]);
    }
  }

  // The edited body/mentions/editedAt are part of the cached public payload.
  revalidateContent("FEED", post.authorId);

  return { success: true, data: castPost(updatedPost) };
  } catch (error) {
    reportError("[UpdateSocialPostAction Error]:", error);
    return {
      success: false,
      message: "Unable to update post. Please check the image and try again.",
    };
  }
}

export async function getPostEditData(id: string) {
  const user = await requireCurrentUser("Log in to edit this post.");

  const post = await prisma.socialPost.findUnique({
    where: { id, isDeleted: false },
    select: {
      content: true,
      imageUrl: true,
      authorId: true,
      mentions: true,
    },
  });

  if (!post) {
    throw new Error("Post not found");
  }

  if (post.authorId !== user.id) {
    throw new Error("You are not authorized to edit this post.");
  }

  return {
    content: post.content,
    imageUrl: post.imageUrl,
    mentions: post.mentions,
  };
}

export async function deleteSocialPost(postId: string) {
  // Frozen owners may delete own content (read/edit/delete allowed, create blocked).
  const user = await requireCurrentUser("Log in to delete this post.");

  const rateLimit = await checkRateLimit({
    namespace: "post:delete",
    key: user.id,
    limit: 20,
    window: "10 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return { success: false, error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR };
  }

  const post = await prisma.socialPost.findUnique({
    where: { id: postId, isDeleted: false },
    select: { authorId: true, totalVotes: true, totalComments: true },
  });

  if (!post) return;
  const deletedByType = await resolvePostDeletePermission(
    user.id,
    post.authorId,
  );

  await prisma.$transaction(async (tx) => {
    await tx.socialPost.update({
      where: { id: postId },
      data: { isDeleted: true, deletedByType, deletedById: user.id },
    });

    await tx.user.update({
      where: { id: post.authorId },
      data: { socialPostCount: { decrement: 1 } },
    });

    if (post.totalVotes !== 0) {
      await tx.user.update({
        where: { id: post.authorId },
        data: { reputation: { decrement: post.totalVotes } },
      });
    }

    // Hide this content's activity so a deleted post stops appearing in
    // anyone's activity feed at once (not after the cache TTL).
    await hideContentActivity(tx, "SOCIAL_POST", postId)

    // Delete every notification pointing at this post (votes, publishes,
    // mentions, and every comment/reply on it) so nothing links to a tombstone.
    await deleteAllNotificationsForContent(tx, "SOCIAL_POST", postId)
  });

  // Soft delete (RULE 4) must disappear from the cached public feed at once.
  revalidateContent("FEED", post.authorId);

  // Purge every bookmarker's Bookmarks tab so a soft-deleted post stops
  // inflating their bookmark count or showing a phantom "show more" arrow.
  await revalidateBookmarkersForDeletedContent("SOCIAL_POST", postId);

  return {
    success: true,
    data: {
      id: postId,
      isDeleted: true as const,
      deletedByType,
      totalComments: post.totalComments,
    },
  };
}

export async function voteOnSocialPost(postId: string, voteType: VoteType) {
  const auth = await getActiveUser("You must be logged in to vote.");
  if (auth.frozen) {
    return { success: false, error: auth.message };
  }
  const user = auth.user;

  const rateLimit = await checkRateLimit({
    namespace: "post-vote",
    key: user.id,
    limit: 120,
    window: "1 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return { success: false, error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR };
  }
  const { notification } = await handleVoteTransaction("SOCIAL_POST", postId, user.id, voteType);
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
}

export async function createSocialPostComment(
  postId: string,
  content: string,
  parentId?: string,
) {
  const auth = await getActiveUser("You must be logged in to comment.");
  if (auth.frozen) return { success: false, error: auth.message, message: auth.message };
  const user = auth.user;
  const rateLimit = await checkRateLimit({
    namespace: "post-comment",
    key: user.id,
    limit: 20,
    window: "1 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return { success: false, error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR };
  }
  await createCommentTransaction(
    "SOCIAL_POST",
    postId,
    user.id,
    content,
    parentId,
  );
}

export async function deleteSocialPostComment(commentId: string) {
  // Frozen owners may delete own content (read/edit/delete allowed, create blocked).
  const user = await requireCurrentUser("You must be logged in to delete comments.");
  const rateLimit = await checkRateLimit({
    namespace: "post-comment:delete",
    key: user.id,
    limit: 20,
    window: "1 m",
    onDegraded: "closed",
  });

  if (!rateLimit.allowed) {
    return { success: false, error: rateLimit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR };
  }
  const { parentId } = await deleteCommentTransaction(
    "SOCIAL_POST",
    commentId,
    user.id,
  );
  return { success: true, parentId };
}
