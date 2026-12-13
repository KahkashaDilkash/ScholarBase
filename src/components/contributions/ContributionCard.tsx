"use client";

import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import Link from "next/link";
import { deleteContribution } from "@/app/actions/contributions";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { RichContent } from "@/components/content/RichContent";
import type { ContributionWithAuthor } from "@/types/cards";
import { stripHtmlTags } from "@/lib/html";

export function ContributionCard({
  contribution,
  currentUserId,
}: {
  contribution: ContributionWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === contribution.authorId;
  const isFollowing = (contribution.author?.followers?.length ?? 0) > 0;
  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (contribution.votes || [])[0]?.voteType ??
    null;
  // Share payload: mirror contributions/[id]/page.tsx generateMetadata().
  const shareTitle = contribution.title || "ScholarBase Contribution";
  const shareText =
    stripHtmlTags(contribution.message || "").trim() ||
    "A community contribution supporting ScholarBase.";

  return (
    <ListPageCardShell
      authorHref={`/scholars/${contribution.author?.id}`}
      authorName={contribution.author?.name || "Scholar"}
      authorId={contribution.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={contribution.author?.handle || undefined}
      authorAvatarUrl={contribution.author?.avatarUrl || undefined} authorVerified={!!(contribution.author?.institutionVerifiedAt)}
      isFrozen={contribution.isFrozen ?? false}
      frozenEntityId={contribution.id}
      frozenModule="CONTRIBUTION"
      frozenEntityType="POST"
      frozenOwnerId={contribution.author?.id ?? null}
      frozenHasActiveAppeal={contribution.hasActiveAppeal ?? false}
      detailPageHref={`/contributions/${contribution.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/contributions/${contribution.id}/edit`}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
            onDelete={async () => {
              try {
                const response = await deleteContribution(contribution.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete contribution."), "error");
                  return { refresh: false };
                }
                removeFromList<ContributionWithAuthor>(queryClient, ["contributions"], response.data.deletedId);
                toast("Contribution deleted successfully.", "success");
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
      createdDate={contribution.createdAt}
      editedDate={
        contribution.editedAt && contribution.editedAt > contribution.createdAt
          ? contribution.editedAt
          : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={contribution.isFrozen === true}
          targetId={contribution.id}
          module="CONTRIBUTION"
          initialTotalVotes={contribution.totalVotes ?? 0}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={contribution.isFrozen === true}
          targetId={contribution.id}
          module="CONTRIBUTION"
          initialTotalBookmarks={contribution.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(contribution.bookmarks) && contribution.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/contributions/${contribution.id}`}
      footerCommentsCount={contribution.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={contribution.id}
          entityType="POST"
          module="CONTRIBUTION"
          ownerId={contribution.author?.id ?? contribution.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={contribution.isFrozen ?? false}
          hasActiveAppeal={contribution.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
    >
      <Link href={`/contributions/${contribution.id}`} prefetch={false} className="block group">
        <div className="mb-2 flex flex-wrap items-center gap-2">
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

      <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
        {contribution.title}
      </h2>

      <RichContent
        content={contribution.message}
        className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
      />
      </Link>
    </ListPageCardShell>
  );
}
