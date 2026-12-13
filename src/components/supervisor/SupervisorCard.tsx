"use client";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { stripHtmlTags } from "@/lib/html";
import { deleteSupervisor } from "@/app/actions/supervisors";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { StarRating } from "@/components/ui/StarRating";
import type { SupervisorWithAuthor } from "@/types/cards";

export function SupervisorCard({
  supervisor,
  currentUserId,
}: {
  supervisor: SupervisorWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === supervisor.authorId;
  const isAnonymous = supervisor.isAnonymous === true;
  const recommendationCount = supervisor.recommendationCount ?? 0;

  const avgRating =
    recommendationCount > 0 ? (supervisor.ratingSum ?? 0) / recommendationCount : 0;

  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (supervisor.votes || [])[0]?.voteType ?? null;
  const isFollowing = (supervisor.author?.followers?.length ?? 0) > 0;
  // Share payload: mirror supervisor/[id]/page.tsx generateMetadata().
  const supervisorName = supervisor.name || "PhD Supervisor";
  const shareTitle = `${supervisorName}${
    supervisor.university ? ` at ${supervisor.university}` : ""
  } - PhD Supervisor`;
  const shareText =
    stripHtmlTags(supervisor.about || "").trim() ||
    `Profiles, ratings, and recommendations for PhD supervisor ${supervisor.name || ""}.`;

  // Community-generated summary: survives the author-body tombstone, so it is
  // passed as `preservedContent` and reused inside the live card body.
  const ratingSummary =
    recommendationCount > 0 ? (
      <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-slate-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <StarRating rating={avgRating} size="sm" />
        <div className="text-sm">
          <span className="font-semibold">{avgRating.toFixed(1)}</span>
          <span className="text-slate-500"> / 5</span>
        </div>
        <span className="text-slate-500 text-xs">
          ({recommendationCount} recommendation
          {recommendationCount !== 1 ? "s" : ""})
        </span>
      </div>
    ) : null;

  return (
    <ListPageCardShell
      authorHref={isAnonymous ? undefined : `/scholars/${supervisor.author?.id}`}
      authorName={isAnonymous ? "Anonymous Scholar" : supervisor.author?.name || "Supervisor"}
      authorId={isAnonymous ? undefined : supervisor.authorId}
      isFollowing={isAnonymous ? false : isFollowing}
      currentUserId={currentUserId}
      authorHandle={isAnonymous ? undefined : supervisor.author?.handle || undefined}
      authorAvatarUrl={isAnonymous ? null : supervisor.author?.avatarUrl || undefined}
      authorVerified={!isAnonymous && !!(supervisor.author?.institutionVerifiedAt)}
      isFrozen={supervisor.isFrozen ?? false}
      frozenEntityId={supervisor.id}
      frozenModule="SUPERVISOR"
      frozenEntityType="POST"
      frozenOwnerId={supervisor.author?.id ?? null}
      frozenHasActiveAppeal={supervisor.hasActiveAppeal ?? false}
      detailPageHref={`/supervisor/${supervisor.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/supervisor/${supervisor.id}/edit`}
            isOwner={true}
            editLabel="Edit Supervisor"
            deleteLabel="Delete Supervisor"
            onDelete={async () => {
              try {
                const response = await deleteSupervisor(supervisor.id);
                if (!response?.success) {
                  toast(
                    actionErrorMessage(response, "Failed to delete supervisor."),
                    "error",
                  );
                  return { refresh: false };
                }
                removeFromList<SupervisorWithAuthor>(
                  queryClient,
                  ["supervisors"],
                  response.data.deletedId,
                );
                toast("Supervisor deleted successfully.", "success");
                return { refresh: false };
              } catch (error) {
                const message = friendlyActionError(error, "Unknown error");
                toast(message, "error");
                return { refresh: false };
              }
            }}
          />
        )
      }
      createdDate={supervisor.createdAt}
      editedDate={
        supervisor.editedAt && supervisor.editedAt > supervisor.createdAt ? supervisor.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={supervisor.isFrozen === true}
          targetId={supervisor.id}
          module="SUPERVISOR"
          initialTotalVotes={supervisor.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={supervisor.isFrozen === true}
          targetId={supervisor.id}
          module="SUPERVISOR"
          initialTotalBookmarks={supervisor.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(supervisor.bookmarks) && supervisor.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/supervisor/${supervisor.id}#comments`}
      footerCommentsCount={supervisor.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={supervisor.id}
          entityType="POST"
          module="SUPERVISOR"
          ownerId={supervisor.author?.id ?? supervisor.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={supervisor.isFrozen ?? false}
          hasActiveAppeal={supervisor.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
    >
      <Link href={`/supervisor/${supervisor.id}`} prefetch={false} className="block group">
        <div className="min-w-0 w-full">
          <h3 className="max-w-full text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50 mb-2 wrap-anywhere">
            {supervisor.name}
          </h3>
          <p className="mb-2 whitespace-normal text-sm font-medium text-slate-600 dark:text-slate-300 wrap-anywhere">
            {supervisor.university}
          </p>
          {supervisor.department && (
            <p className="mb-4 whitespace-normal text-sm text-slate-500 dark:text-slate-400 wrap-anywhere">{supervisor.department}</p>
          )}

        {ratingSummary ?? (
          <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            No recommendations yet.
          </div>
        )}
        </div>
      </Link>
    </ListPageCardShell>
  );
}
