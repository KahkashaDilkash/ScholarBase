import { notFound } from "next/navigation";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
  plainText,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { CommentSection } from "@/components/interactions/CommentSection";
import { PostContent } from "@/components/feed/PostContent";
import { FeedImage } from "@/components/feed/FeedImage";
import type { CommentWithAuthorAndVotes } from "@/types/comments";
import { getCurrentUser } from "@/lib/auth";
import { deleteSocialPost, getPost, getPostMetadata } from "@/app/actions/feed";
import { isValidImageUrl } from "@/lib/image-constants";
import type { MentionRef } from "@/lib/mentions";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";

import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const post = await getPostMetadata(id).catch(() => null);
  if (!post) {
    return buildNoindexMetadata("Removed content");
  }
  // Post bodies are rich text/HTML: the title must be plain text or the tab
  // shows literal <p> tags. `plainText` strips tags and collapses whitespace.
  const text = plainText(post.content) ?? "";
  return buildMetadata({
    title: text.slice(0, 58) || "Scholar Post",
    description: text || "Scholar Post",
    path: `/feed/${post.id}`,
    type: "article",
    author: post.author?.name || undefined,
    publishedTime: post.createdAt,
    modifiedTime: post.editedAt,
    image: post.imageUrl || undefined,
    section: "Scholar Community",
  });
}

export default async function SinglePostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();

  const post = await getPost(id, user?.id);

  if (!post) {
    const removed = await getModeratorDeletedContent("feed", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/feed"
        backLabel="Back to Research Feed"
        entityId={removed.id}
        module="SOCIAL_FEED"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="post"
      />
    );
  }

  const p = post;
  const userVote =
    (p.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;

  const related = await getRelatedContent("SOCIAL_POST", p.id);

  async function handleDelete() {
    "use server";
    const res = await deleteSocialPost(p.id);
    if (res?.success === false) return res;
    return { redirect: "/feed", invalidateQueries: [["feed"]] };
  }

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.socialPost,
              path: `/feed/${p.id}`,
              name: plainText(p.content, 58) ?? "Scholar post",
              description: p.content,
              author: {
                name: p.author?.name,
                path: p.author?.id ? `/scholars/${p.author.id}` : null,
              },
              datePublished: p.createdAt,
              dateModified: p.editedAt,
              image: p.imageUrl,
            }),
            buildBreadcrumbList([
              { name: "Research Feed", path: "/feed" },
              {
                name: plainText(p.content, 58) ?? "Post",
                path: `/feed/${p.id}`,
              },
            ]),
          ]}
        />
      }
      relatedContent={<RelatedContent key="related-posts" title="Related posts" items={related} />}
      isFrozen={p.isFrozen ?? false}
      frozenEntityId={p.id}
      frozenModule="SOCIAL_FEED"
      frozenEntityType="POST"
      frozenOwnerId={p.author?.id ?? null}
      frozenHasActiveAppeal={p.hasActiveAppeal ?? false}
      backHref="/feed"
      backLabel="Back to Research Feed"
      authorHref={`/scholars/${p.author?.id}`}
      authorName={p.author?.name || "Scholar"}
      authorHandle={p.author?.handle || undefined}
      authorAvatarUrl={p.author?.avatarUrl || undefined}
      authorVerified={!!p.author?.institutionVerifiedAt}
      managementControls={
        user?.id === p.authorId ? (
          <OwnerActionsDropdown
            editHref={`/feed/${p.id}/edit`}
            onDelete={handleDelete}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        ) : null
      }
      authorId={p.authorId}
      isFollowing={
        (p.author as { followers?: { followerId: string }[] })?.followers
          ?.length
          ? true
          : false
      }
      currentUserId={user?.id}
      createdDate={p.createdAt}
      editedDate={
        p.editedAt && p.editedAt > p.createdAt ? p.editedAt : undefined
      }
      footerVoteButton={(
        <VoteButton
          targetId={p.id}
          module="SOCIAL_POST"
          initialTotalVotes={p.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === p.authorId}
        />
      )}
      footerBookmarkButton={(
        <BookmarkButton
          frozen={p.isFrozen === true}
          targetId={p.id}
          module="SOCIAL_POST"
          initialTotalBookmarks={p.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(p.bookmarks) && p.bookmarks.length > 0
          }
        />
      )}
      footerCommentsHref={`/feed/${p.id}#comments`}
      footerCommentsCount={p.totalComments}
      footerReportMenu={(
        <ReportMenu
          entityId={p.id}
          entityType="POST"
          module="SOCIAL_FEED"
          ownerId={p.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={p.isFrozen}
          hasActiveAppeal={p.hasActiveAppeal}
        />
      )}
      discussion={
        <CommentSection
          locked={p.isFrozen ?? false}
          comments={p.comments as CommentWithAuthorAndVotes[]}
          totalComments={p.totalComments}
          targetId={p.id}
          module="post"
          currentUserId={user?.id ?? null}
          postAuthorId={p.authorId}
        />
      }
    >
      <PostContent
        content={p.content}
        mentions={Array.isArray(p.mentions) ? (p.mentions as MentionRef[]) : null}
      />

      {isValidImageUrl(p.imageUrl) && (
        <div className="mt-4 sm:mt-6">
          <FeedImage src={p.imageUrl} priority />
        </div>
      )}
    </DetailPageCardShell>
  );
}
