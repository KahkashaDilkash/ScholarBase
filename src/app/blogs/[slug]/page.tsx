import { notFound } from "next/navigation";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { CommentSection } from "@/components/interactions/CommentSection";
import { RichContent } from "@/components/content/RichContent";
import { FeedImage } from "@/components/feed/FeedImage";
import { isValidImageUrl } from "@/lib/image-constants";
import { getCurrentUser } from "@/lib/auth";
import { deleteArticle, getArticle } from "@/app/actions/blog";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import type { Metadata } from "next";
import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const user = await getCurrentUser();
  const article = await getArticle(slug, user?.id).catch(() => null);
  if (!article) {
    return buildNoindexMetadata("Removed content");
  }
  return buildMetadata({
    title: article.title,
    description: article.excerpt || article.title,
    path: `/blogs/${article.slug}`,
    type: "article",
  });
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await getCurrentUser();

  const article = await getArticle(slug, user?.id);

  if (!article) {
    const removed = await getModeratorDeletedContent("blog", { slug });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/blogs"
        backLabel="Back to Research Blogs"
        entityId={removed.id}
        module="ARTICLE_PAGE"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="article"
      />
    );
  }

  const a = article;

  const related = await getRelatedContent("ARTICLE", a.id);

  const userVote =
    (a.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;

  async function handleDelete() {
    "use server";
    const res = await deleteArticle(a.id);
    if (res?.success === false) return res;
    return { redirect: "/blogs", invalidateQueries: [["articles"]] };
  }

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.article,
              path: `/blogs/${a.slug}`,
              name: a.title,
              description: a.excerpt || a.content,
              author: {
                name: a.author?.name,
                path: a.author?.id ? `/scholars/${a.author.id}` : null,
              },
              datePublished: a.createdAt,
              dateModified: a.editedAt,
              image: a.imageUrl,
            }),
            buildBreadcrumbList([
              { name: "Research Blogs", path: "/blogs" },
              { name: a.title, path: `/blogs/${a.slug}` },
            ]),
          ]}
        />
      }
      relatedContent={
        <RelatedContent key="related-articles" title="Related articles" items={related} />
      }
      isFrozen={a.isFrozen ?? false}
      frozenEntityId={a.id}
      frozenModule="ARTICLE_PAGE"
      frozenEntityType="POST"
      frozenOwnerId={a.author?.id ?? null}
      frozenHasActiveAppeal={a.hasActiveAppeal ?? false}
      backHref="/blogs"
      backLabel="Back to Research Blogs"
      authorHref={`/scholars/${a.author?.id}`}
      authorName={a.author?.name || "Scholar"}
      authorHandle={a.author?.handle || undefined}
      authorAvatarUrl={a.author?.avatarUrl || undefined}
      authorVerified={!!a.author?.institutionVerifiedAt}
      managementControls={
        user?.id === a.authorId ? (
          <OwnerActionsDropdown
            editHref={`/blogs/${a.slug}/edit`}
            onDelete={handleDelete}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        ) : null
      }
      authorId={a.authorId}
      isFollowing={
        (a.author as { followers?: { followerId: string }[] })?.followers
          ?.length
          ? true
          : false
      }
      currentUserId={user?.id}
      createdDate={a.createdAt}
      editedDate={
        a.editedAt && a.editedAt > a.createdAt ? a.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          targetId={a.id}
          module="ARTICLE"
          initialTotalVotes={a.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === a.authorId}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={a.isFrozen === true}
          targetId={a.id}
          module="ARTICLE"
          initialTotalBookmarks={a.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(a.bookmarks) && a.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/blogs/${a.slug}#comments`}
      footerCommentsCount={a.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={a.id}
          entityType="POST"
          module="ARTICLE_PAGE"
          ownerId={a.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={a.isFrozen}
          hasActiveAppeal={a.hasActiveAppeal}
        />
      }
      discussion={
        <CommentSection
          locked={a.isFrozen ?? false}
          comments={a.comments}
          totalComments={a.totalComments}
          targetId={a.id}
          module="article"
          currentUserId={user?.id ?? null}
          postAuthorId={a.authorId}
        />
      }
    >
      <h1 className="mb-2 min-w-0 max-w-full text-2xl md:text-3xl font-bold text-slate-950 dark:text-slate-100 wrap-anywhere">
        {article.title}
      </h1>
      <p className="min-w-0 max-w-full text-sm leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-3 wrap-anywhere">
        {article.excerpt}
      </p>

      <div className="mb-6 flex items-center gap-2 text-sm font-medium text-slate-500 dark:text-slate-400">
        <span>
          {new Date(article.createdAt).toLocaleDateString("en-US", {
            dateStyle: "medium",
          })}
        </span>
      </div>

      {isValidImageUrl(article.imageUrl) && (
        <div className="mb-8">
          <FeedImage src={article.imageUrl} alt={article.title} priority />
        </div>
      )}

      {/* RichContent already renders its own single `prose` wrapper — do not nest
          another one here or typography sizes compound (double-prose bug). */}
      <div className="mb-10">
        <RichContent content={article.content} />
      </div>
    </DetailPageCardShell>
  );
}
