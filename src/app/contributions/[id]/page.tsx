import { notFound } from "next/navigation";
import { CommentSection } from "@/components/interactions/CommentSection";
import { createClient } from "@/utils/supabase/server";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";

import {
  deleteContribution,
  getContribution,
} from "@/app/actions/contributions";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { RichContent } from "@/components/content/RichContent";
import { RejectionReason } from "@/components/contributions/RejectionReason";

import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import { SEO_PAGES } from "@/constants/seo";
import { ComingSoon } from "@/components/contributions/ComingSoon";
import { isComingSoon } from "@/lib/feature-flags";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  if (isComingSoon) {
    return buildMetadata({
      title: SEO_PAGES.contributions.title,
      description: SEO_PAGES.contributions.description,
      path: SEO_PAGES.contributions.path,
      type: "website",
      section: SEO_PAGES.contributions.section,
    });
  }

  const { id } = await params;
  const contribution = await getContribution(id).catch(() => null);
  if (!contribution) {
    return buildNoindexMetadata("Removed content");
  }
  return buildMetadata({
    title: contribution.title || "ScholarBase Contribution",
    description:
      (contribution.message || "").replace(/<[^>]*>/g, " ") ||
      "A community contribution supporting ScholarBase.",
    path: `/contributions/${contribution.id}`,
    type: "article",
    publishedTime: contribution.createdAt,
    modifiedTime: contribution.editedAt,
    section: "Contributions",
  });
}

const ContributionDetailPage = async ({
  params,
}: {
  params: Promise<{ id: string }>;
}) => {
  if (isComingSoon) {
    return <ComingSoon />;
  }

  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const contribution = await getContribution(id, user?.id);

  if (!contribution) {
    const removed = await getModeratorDeletedContent("contribution", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/contributions"
        backLabel="Back to Contributions"
        entityId={removed.id}
        module="CONTRIBUTION"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="contribution"
      />
    );
  }

  const userVote =
    (contribution.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;

  const related = await getRelatedContent("CONTRIBUTION", contribution.id);

  const handleDelete = async () => {
    "use server";
    const res = await deleteContribution(id);
    if (res?.success === false) return res;
    return { redirect: "/contributions", invalidateQueries: [["contributions"]] };
  };

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.contribution,
              path: `/contributions/${contribution.id}`,
              name: contribution.title,
              // `message` only. The row also carries a UPI id, a screenshot and
              // a rejection reason; none of that belongs in public markup.
              description: contribution.message,
              author: {
                name: contribution.author?.name,
                path: contribution.author?.id
                  ? `/scholars/${contribution.author.id}`
                  : null,
              },
              datePublished: contribution.createdAt,
            }),
            buildBreadcrumbList([
              { name: "Contributions", path: "/contributions" },
              {
                name: contribution.title,
                path: `/contributions/${contribution.id}`,
              },
            ]),
          ]}
        />
      }
      relatedContent={
        <RelatedContent key="related-contributions" title="Related contributions" items={related} />
      }
      isFrozen={contribution.isFrozen ?? false}
      frozenEntityId={contribution.id}
      frozenModule="CONTRIBUTION"
      frozenEntityType="POST"
      frozenOwnerId={contribution.author?.id ?? null}
      frozenHasActiveAppeal={contribution.hasActiveAppeal ?? false}
      backHref="/contributions"
      backLabel="Back to Contributions"
      authorHref={`/scholars/${contribution.author?.id}`}
      authorName={contribution.author?.name || "Scholar"}
      authorHandle={contribution.author?.handle || undefined}
      authorAvatarUrl={contribution.author?.avatarUrl || undefined}
      authorVerified={!!contribution.author?.institutionVerifiedAt}
      managementControls={
        user?.id === contribution.author?.id ? (
          <OwnerActionsDropdown
            editHref={`/contributions/${contribution.id}/edit`}
            onDelete={handleDelete}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        ) : null
      }
      authorId={contribution.author?.id}
      isFollowing={
        (contribution.author as { followers?: { followerId: string }[] })
          ?.followers?.length
          ? true
          : false
      }
      currentUserId={user?.id}
      createdDate={contribution.createdAt}
      editedDate={
        contribution.editedAt && contribution.editedAt > contribution.createdAt
          ? contribution.editedAt
          : undefined
      }
      footerVoteButton={
        <VoteButton
          targetId={contribution.id}
          module="CONTRIBUTION"
          initialTotalVotes={contribution.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === contribution.author?.id}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={contribution.isFrozen === true}
          targetId={contribution.id}
          module="CONTRIBUTION"
          initialTotalBookmarks={contribution.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(contribution.bookmarks) &&
            contribution.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/contributions/${contribution.id}#comments`}
      footerCommentsCount={contribution.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={contribution.id}
          entityType="POST"
          module="CONTRIBUTION"
          ownerId={contribution.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={contribution.isFrozen}
          hasActiveAppeal={contribution.hasActiveAppeal}
        />
      }
      discussion={
        <CommentSection
          locked={contribution.isFrozen ?? false}
          comments={contribution.comments}
          totalComments={contribution.totalComments}
          targetId={contribution.id}
          module="contribution"
          currentUserId={user?.id || null}
          postAuthorId={contribution.author?.id}
        />
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            contribution.status === "APPROVED"
              ? "bg-green-100 text-green-700"
              : contribution.status === "PENDING"
                ? "bg-amber-100 text-amber-700"
                : "bg-red-100 text-red-700"
          }`}
        >
          {contribution.status}
        </span>
        {contribution.amount && (
          <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
            ₹{contribution.amount}
          </span>
        )}
      </div>

      {contribution.status === "REJECTED" && contribution.rejectionReason && (
        <RejectionReason reason={contribution.rejectionReason} />
      )}

      <h1 className="min-w-0 max-w-full text-lg sm:text-xl md:text-2xl font-bold text-slate-950 mb-1.5 sm:mb-2 wrap-anywhere">
        {contribution.title}
      </h1>

      <RichContent
        content={contribution.message}
        className="text-slate-800 leading-relaxed mb-4 sm:mb-6"
      />

      <div className="rounded-xl border border-blue-100/50 bg-blue-50/50 p-3 sm:p-4 text-xs sm:text-sm dark:border-blue-500/20 dark:bg-blue-500/10">
        <p className="font-semibold text-blue-700 mb-1 dark:text-blue-300">
          🚀 Empowering Research Through Your Support
        </p>
        <p className="text-slate-600 dark:text-slate-400">
          Your invaluable contributions directly fuel ScholarBase&apos;s
          operations, supporting critical server and database infrastructure,
          and enabling continuous development for the global research community.
        </p>
      </div>
    </DetailPageCardShell>
  );
};

export default ContributionDetailPage;
