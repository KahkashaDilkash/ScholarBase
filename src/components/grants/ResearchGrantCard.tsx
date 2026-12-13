"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { RichContent } from "@/components/content/RichContent";
import { deleteResearchGrant } from "@/app/actions/grants";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { SmartExternalLink } from "@/components/ui/SmartExternalLink";
import type { ResearchGrantWithAuthor } from "@/types/cards";
import { formatDate } from "@/utils/date";

export function ResearchGrantCard({
  grant,
  currentUserId,
}: {
  grant: ResearchGrantWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === grant.authorId;
  const isFollowing = (grant.author?.followers?.length ?? 0) > 0;
  const userVote =
    (grant.votes || [])[0]?.voteType ?? null;
  const amountLabel = grant.amount;
  // Share payload: mirror grants/[id]/page.tsx generateMetadata().
  const shareTitle = grant.title;
  const shareText = amountLabel
    ? `${grant.title} funding opportunity: ${amountLabel}.`
    : `Research grant opportunity: ${grant.title}.`;

  return (
    <ListPageCardShell
      // The list card must surface the same moderation state as /grants/[id].
      isFrozen={grant.isFrozen ?? false}
      frozenEntityId={grant.id}
      frozenModule="RESEARCH_GRANT"
      frozenEntityType="POST"
      frozenOwnerId={grant.author?.id ?? null}
      frozenHasActiveAppeal={grant.hasActiveAppeal ?? false}
      authorHref={`/scholars/${grant.author?.id}`}
      authorName={grant.author?.name || "Scholar"}
      authorId={grant.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={grant.author?.handle || undefined}
      authorAvatarUrl={grant.author?.avatarUrl || undefined} authorVerified={!!(grant.author?.institutionVerifiedAt)}
      detailPageHref={`/grants/${grant.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/grants/${grant.id}/edit`}
            onDelete={async () => {
              try {
                const response = await deleteResearchGrant(grant.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete grant."), "error");
                  return { refresh: false };
                }
                removeFromList<ResearchGrantWithAuthor>(queryClient, ["grants"], response.data.deletedId);
                toast("Grant deleted successfully.", "success");
                return { refresh: false };
              } catch (error) {
                const message = friendlyActionError(error, "Unknown error");
                toast(message, "error");
                return { refresh: false };
              }
            }}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        )
      }
      createdDate={grant.createdAt}
      editedDate={
        grant.editedAt && grant.editedAt > grant.createdAt ? grant.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={grant.isFrozen === true}
          targetId={grant.id}
          module="RESEARCH_GRANT"
          initialTotalVotes={grant.totalVotes ?? 0}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={grant.isFrozen === true}
          targetId={grant.id}
          module="RESEARCH_GRANT"
          initialTotalBookmarks={grant.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(grant.bookmarks) && grant.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/grants/${grant.id}`}
      footerCommentsCount={grant.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={grant.id}
          entityType="POST"
          module="RESEARCH_GRANT"
          ownerId={grant.author?.id ?? grant.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={grant.isFrozen ?? false}
          hasActiveAppeal={grant.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
      bodyBottomContent={
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <SmartExternalLink
            url={grant.applyLink}
            className="flex-1 rounded-lg bg-slate-950 py-2 text-center text-xs font-semibold text-white transition-colors hover:bg-slate-800"
            urlLabel="Apply"
            emailLabel="Email to Apply"
          />
          <SafeExternalLink
            url={grant.infoLink}
            className="flex-1 rounded-lg border border-slate-200 py-2 text-center text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900"
          >
            More Info
          </SafeExternalLink>
        </div>
      }
    >
      <Link href={`/grants/${grant.id}`} prefetch={false} className="block group">
        <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
          {grant.title}
        </h2>
        {amountLabel && (
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Amount:
            </span>{" "}
            {amountLabel}
          </p>
        )}
        {(grant.deadline || grant.deadlineLabel) && (
          <p className="mb-1 text-sm text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Last date:
            </span>{" "}
            {grant.deadlineLabel || formatDate(grant.deadline)}
          </p>
        )}
        {grant.eligibility && (
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Eligibility:
            </span>{" "}
            {grant.eligibility}
          </p>
        )}
        <RichContent
          content={grant.description}
          compact
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        />
      </Link>
    </ListPageCardShell>
  );
}
