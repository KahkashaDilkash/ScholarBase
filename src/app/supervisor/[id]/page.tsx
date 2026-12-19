import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { CommentSection } from "@/components/interactions/CommentSection";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";

import { RecommendationsSection } from "@/components/supervisor/RecommendationsSection";
import { OverallRatingSection } from "@/components/supervisor/OverallRatingSection";
import { SupervisorHeaderActions } from "@/components/supervisor/SupervisorHeaderActions";
import {
  deleteSupervisor,
  getSupervisor,
  getSupervisorRecommendationMeta,
} from "@/app/actions/supervisors";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { RichContent } from "@/components/content/RichContent";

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
  const user = await getCurrentUser();
  const supervisor = await getSupervisor(id, user?.id).catch(() => null);
  if (!supervisor) {
    return buildNoindexMetadata("Removed content");
  }
  const name = supervisor.name || "PhD Supervisor";
  const university = supervisor.university
    ? ` at ${supervisor.university}`
    : "";
  return buildMetadata({
    title: `${name}${university} - PhD Supervisor`,
    description: (
      supervisor.about ||
      `Profiles, ratings, and recommendations for PhD supervisor ${supervisor.name || ""}.`
    ).replace(/<[^>]*>/g, " "),
    path: `/supervisor/${supervisor.id}`,
    type: "profile",
    // Anonymous supervisors must not leak the author through metadata
    // (og:author / JSON-LD), mirroring the card and detail-page contract.
    author: supervisor.isAnonymous
      ? undefined
      : supervisor.author?.name || undefined,
    publishedTime: supervisor.createdAt,
    section: "Supervisor Suggest",
  });
}

export default async function SupervisorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();

  const supervisor = await getSupervisor(id, user?.id);

  if (!supervisor) {
    const removed = await getModeratorDeletedContent("supervisor", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/supervisor"
        backLabel="Back to Supervisor Suggest"
        entityId={removed.id}
        module="SUPERVISOR"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="supervisor profile"
      />
    );
  }

  const recMeta = await getSupervisorRecommendationMeta(id);

  async function handleDelete() {
    "use server";
    const res = await deleteSupervisor(supervisor!.id);
    if (res?.success === false) return res;
    return { redirect: "/supervisor", invalidateQueries: [["supervisors"]] };
  }

  const userVote =
    (supervisor.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;

  const hasUserRecommendation = recMeta.hasUserRecommendation;
  const isFollowing = (supervisor.author?.followers?.length ?? 0) > 0;

  const related = await getRelatedContent("SUPERVISOR", supervisor.id);

  const recommendationCount = recMeta.totalCount;
  const avgRating = recMeta.avgRating;
  const ratingDistribution = recMeta.ratingDistribution;

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.supervisor,
              path: `/supervisor/${supervisor.id}`,
              name: supervisor.name,
              description:
                supervisor.about ||
                [supervisor.department, supervisor.university]
                  .filter(Boolean)
                  .join(", "),
              datePublished: supervisor.createdAt,
              extra: {
                ...(supervisor.university
                  ? {
                      affiliation: {
                        "@type": "Organization",
                        name: supervisor.university,
                      },
                    }
                  : {}),
              },
            }),
            buildBreadcrumbList([
              { name: "Supervisor Suggest", path: "/supervisor" },
              { name: supervisor.name, path: `/supervisor/${supervisor.id}` },
            ]),
          ]}
        />
      }
      relatedContent={
        <RelatedContent key="related-supervisors" title="Related supervisors" items={related} />
      }
      preservedContent={
        <>
          <OverallRatingSection
            supervisorId={supervisor.id}
            initialCount={recommendationCount}
            initialVisibleCount={recMeta.visibleCount}
            initialAvgRating={avgRating}
            initialDistribution={ratingDistribution}
          />

          {/* Recommendations List — reactive count/empty-state, no server refetch */}
          <RecommendationsSection
            supervisorId={supervisor.id}
            supervisorName={supervisor.name}
            initialRecommendations={supervisor.recommendations}
            initialCount={recommendationCount}
            initialVisibleCount={recMeta.visibleCount}
            currentUserId={user?.id}
          />
        </>
      }
      isFrozen={supervisor.isFrozen ?? false}
      frozenEntityId={supervisor.id}
      frozenModule="SUPERVISOR"
      frozenEntityType="POST"
      frozenOwnerId={supervisor.author?.id ?? null}
      frozenHasActiveAppeal={supervisor.hasActiveAppeal ?? false}
      backHref="/supervisor"
      backLabel="Back to Supervisor Suggest"
      authorId={supervisor.isAnonymous ? undefined : supervisor.authorId}
      isFollowing={supervisor.isAnonymous ? false : isFollowing}
      currentUserId={user?.id}
      authorHref={
        supervisor.isAnonymous
          ? undefined
          : `/scholars/${supervisor.authorId}`
      }
      authorName={
        supervisor.isAnonymous
          ? "Anonymous Scholar"
          : supervisor.author?.name || "Scholar"
      }
      authorHandle={
        supervisor.isAnonymous
          ? undefined
          : supervisor.author?.handle || undefined
      }
      authorAvatarUrl={
        supervisor.isAnonymous
          ? null
          : supervisor.author?.avatarUrl || undefined
      }
      authorVerified={
        !supervisor.isAnonymous && !!supervisor.author?.institutionVerifiedAt
      }
      createdDate={supervisor.createdAt}
      editedDate={
        supervisor.editedAt && supervisor.editedAt > supervisor.createdAt
          ? supervisor.editedAt
          : undefined
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={supervisor.isFrozen === true}
          targetId={supervisor.id}
          module="SUPERVISOR"
          initialTotalBookmarks={supervisor.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(supervisor.bookmarks) &&
            supervisor.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/supervisor/${supervisor.id}#comments`}
      footerCommentsCount={supervisor.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={supervisor.id}
          entityType="POST"
          module="SUPERVISOR"
          ownerId={supervisor.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={supervisor.isFrozen}
          hasActiveAppeal={supervisor.hasActiveAppeal}
        />
      }
      footerVoteButton={
        <VoteButton
          targetId={supervisor.id}
          module="SUPERVISOR"
          initialTotalVotes={supervisor.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === supervisor.author?.id}
        />
      }
      discussion={
        <CommentSection
          locked={supervisor.isFrozen ?? false}
          comments={supervisor.comments}
          totalComments={supervisor.totalComments}
          targetId={supervisor.id}
          module="supervisor"
          currentUserId={user?.id ?? null}
          postAuthorId={
            supervisor.isAnonymous ? undefined : supervisor.authorId
          }
        />
      }
    >
      <div className="bg-white rounded-2xl sm:rounded-3xl shadow-sm border border-slate-200/60 p-4 sm:p-6 md:p-8 lg:p-10 mb-6 sm:mb-8">
        <div className="min-w-0 w-full">
          {supervisor.isAnonymous ? (
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
              Anonymous supervisor
            </p>
          ) : null}
          <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="min-w-0 flex-1">
              <h1 className="max-w-full text-xl sm:text-2xl md:text-3xl lg:text-4xl font-extrabold text-slate-900 tracking-tight mb-1.5 sm:mb-2 wrap-anywhere">
                {supervisor.name}
              </h1>
              <p className="text-base sm:text-lg text-slate-500 font-medium wrap-anywhere">
                {supervisor.university}
              </p>
              {supervisor.department && (
                <p className="text-xs sm:text-sm text-slate-400 mt-1 wrap-anywhere">
                  {supervisor.department}
                </p>
              )}
            </div>

            <div className="flex w-full shrink-0 justify-start pt-0 sm:w-auto sm:justify-end sm:pt-1">
              <SupervisorHeaderActions
                supervisorId={supervisor.id}
                isSupervisorOwner={user?.id === supervisor.authorId}
                supervisorEditHref={`/supervisor/${supervisor.id}/edit`}
                onDeleteSupervisor={handleDelete}
                initialHasRecommendation={hasUserRecommendation}
                initialUserRecommendationId={recMeta.userRecommendationId}
              />
            </div>
          </div>

          {supervisor.about && (
            <RichContent
              content={supervisor.about}
              className="mt-3 sm:mt-4 w-full max-w-full text-xs sm:text-sm leading-6 text-slate-700 wrap-anywhere [&_*]:max-w-full [&_*]:wrap-anywhere"
            />
          )}
        </div>
      </div>
    </DetailPageCardShell>
  );
}
