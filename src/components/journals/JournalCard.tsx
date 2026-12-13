"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { deleteJournal } from "@/app/actions/journals";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { StarRating } from "@/components/ui/StarRating";
import { RichContent } from "@/components/content/RichContent";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import type { JournalWithAuthor } from "@/types/cards";
import { stripHtmlTags } from "@/lib/html";

const CHIP_BASE = "rounded-full px-3 py-1 text-xs font-semibold";
const CHIP_BLUE = `${CHIP_BASE} bg-blue-100 text-blue-700`;
const CHIP_GREEN = `${CHIP_BASE} bg-green-100 text-green-700`;
const CHIP_AMBER = `${CHIP_BASE} bg-amber-100 text-amber-700`;
const CHIP_PURPLE = `${CHIP_BASE} bg-purple-100 text-purple-700`;

export function JournalCard({
  journal,
  currentUserId,
  viewWebsiteHref,
  matchRank,
}: {
  journal: JournalWithAuthor;
  currentUserId?: string;
  viewWebsiteHref?: string;
  matchRank?: number;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === journal.authorId;
  const isAnonymous = journal.isAnonymous === true;
  const isFollowing = (journal.author?.followers?.length ?? 0) > 0;
  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (journal.votes || [])[0]?.voteType ?? null;
  const reviewCount = journal.reviewCount ?? 0;

  const avgRating =
    reviewCount > 0 ? (journal.ratingSum ?? 0) / reviewCount : 0;

  // Community-generated summary: survives the author-body tombstone, so it is
  // passed as `preservedContent` and reused inside the live card body.
  const ratingSummary =
    reviewCount > 0 ? (
      <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-slate-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <StarRating rating={avgRating} size="sm" />
        <div className="text-sm">
          <span className="font-semibold">{avgRating.toFixed(1)}</span>
          <span className="text-slate-500"> / 5</span>
        </div>
        <span className="text-slate-500 text-xs">
          ({reviewCount} review
          {reviewCount !== 1 ? "s" : ""})
        </span>
      </div>
    ) : null;

  const websiteUrl =
    typeof viewWebsiteHref === "string"
      ? viewWebsiteHref
      : (journal.website as string | null | undefined);
  // Share payload: mirror journals/[id]/page.tsx generateMetadata().
  const shareTitle = journal.title;
  const shareText =
    stripHtmlTags(journal.about || "").trim() ||
    `${journal.title}${journal.publisher ? ` by ${journal.publisher}` : ""}${
      journal.issn ? ` (ISSN ${journal.issn})` : ""
    }`;

  const identifiers = [
    journal.issn ? `ISSN-L ${journal.issn}` : null,
    journal.printIssn ? `Print ISSN ${journal.printIssn}` : null,
    journal.electronicIssn ? `e-ISSN ${journal.electronicIssn}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Only the highest-signal facts stay as chips (publisher, indexing, JCR
  // quartile, ABDC). Everything else is one readable line below.
  const metrics = [
    journal.jcrImpactFactor != null
      ? `JCR IF ${journal.jcrImpactFactor}${journal.jcrYear ? ` (${journal.jcrYear})` : ""}`
      : journal.impactFactor != null
        ? `IF ${journal.impactFactor}`
        : null,
    journal.scopusQuartile && journal.scopusQuartile !== "NONE"
      ? `Scopus ${journal.scopusQuartile}`
      : null,
    journal.wosIndex && journal.wosIndex !== "NONE"
      ? `WoS ${journal.wosIndex}`
      : null,
    journal.wosQuartile && journal.wosQuartile !== "NONE"
      ? `WoS ${journal.wosQuartile}`
      : null,
    journal.sjrQuartile && journal.sjrQuartile !== "NONE"
      ? `SJR ${journal.sjrQuartile}`
      : null,
    journal.sjrScore != null
      ? `SJR ${journal.sjrScore}${journal.sjrYear ? ` (${journal.sjrYear})` : ""}`
      : null,
    journal.citeScore != null ? `CiteScore ${journal.citeScore}` : null,
  ]
    .filter((metric): metric is string => Boolean(metric))
    .join(" · ");

  return (
    <ListPageCardShell
      authorHref={isAnonymous ? undefined : `/scholars/${journal.author?.id}`}
      authorName={
        isAnonymous ? "Anonymous Scholar" : journal.author?.name || "Scholar"
      }
      authorId={isAnonymous ? undefined : journal.authorId}
      isFollowing={isAnonymous ? false : isFollowing}
      currentUserId={currentUserId}
      authorHandle={
        isAnonymous ? undefined : journal.author?.handle || undefined
      }
      authorAvatarUrl={
        isAnonymous ? null : journal.author?.avatarUrl || undefined
      }
      authorVerified={!isAnonymous && !!journal.author?.institutionVerifiedAt}
      isFrozen={journal.isFrozen ?? false}
      frozenEntityId={journal.id}
      frozenModule="JOURNAL"
      frozenEntityType="POST"
      frozenOwnerId={journal.author?.id ?? null}
      frozenHasActiveAppeal={journal.hasActiveAppeal ?? false}
      detailPageHref={`/journal-finder/${journal.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      noBodyLink={true}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/journal-finder/${journal.id}/edit`}
            isOwner={true}
            editLabel="Edit Journal"
            deleteLabel="Delete Journal"
            onDelete={async () => {
              try {
                const response = await deleteJournal(journal.id);
                if (!response?.success || !response.data) {
                  toast(
                    actionErrorMessage(response, "Failed to delete journal."),
                    "error",
                  );
                  return { refresh: false };
                }
                removeFromList<JournalWithAuthor>(
                  queryClient,
                  ["journals"],
                  response.data.deletedId,
                );
                toast("Journal deleted successfully.", "success");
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
      createdDate={journal.createdAt}
      editedDate={
        journal.editedAt && journal.editedAt > journal.createdAt
          ? journal.editedAt
          : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={journal.isFrozen === true}
          targetId={journal.id}
          module="JOURNAL"
          initialTotalVotes={journal.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={journal.isFrozen === true}
          targetId={journal.id}
          module="JOURNAL"
          initialTotalBookmarks={journal.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(journal.bookmarks) && journal.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/journal-finder/${journal.id}`}
      footerCommentsCount={journal.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={journal.id}
          entityType="POST"
          module="JOURNAL"
          ownerId={journal.author?.id ?? journal.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={journal.isFrozen ?? false}
          hasActiveAppeal={journal.hasActiveAppeal ?? false}
        />
      }
      bodyBottomContent={
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <SafeExternalLink
              url={websiteUrl}
              onClick={(e) => e.stopPropagation()}
              className="sb-button-primary flex-1 px-4 py-2 text-center text-xs"
            >
              View Website
            </SafeExternalLink>
          
        </div>
      }
    >
      <Link
        href={`/journal-finder/${journal.id}`}
        prefetch={false}
        className="block group"
      >
        {matchRank != null && (
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Best match {matchRank}
          </p>
        )}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {journal.publisher && (
            <span className={`${CHIP_BLUE} max-w-full wrap-anywhere`}>
              {journal.publisher}
            </span>
          )}
          {journal.openAccess &&
            journal.openAccess !== "UNKNOWN" &&
            journal.openAccess !== "CLOSED" && (
              <span className={CHIP_GREEN}>
                {journal.openAccess === "DIAMOND"
                  ? "Diamond OA"
                  : journal.openAccess === "GOLD"
                    ? "Gold OA"
                    : "Hybrid OA"}
              </span>
            )}
          {journal.openAlexDoajListed && (
            <span className={CHIP_GREEN}>DOAJ listed</span>
          )}
          {journal.scopusIndexStatus === "VERIFIED" && (
            <span className={CHIP_GREEN}>Scopus indexed</span>
          )}
          {journal.scopusIndexStatus === "STALE" && (
            <span className={CHIP_AMBER}>Formerly covered by Scopus</span>
          )}
          {journal.jcrQuartile && journal.jcrQuartile !== "NONE" && (
            <span className={CHIP_AMBER}>
              JCR {journal.jcrQuartile}
              {journal.jcrYear ? ` (${journal.jcrYear})` : ""}
            </span>
          )}
          {journal.abdcRanking && journal.abdcRanking !== "NONE" && (
            <span className={CHIP_PURPLE}>
              ABDC {journal.abdcRanking.replace("_STAR", "*")}
              {journal.abdcYear ? ` (${journal.abdcYear})` : ""}
            </span>
          )}
        </div>
        <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
          {journal.title}
        </h2>

        {journal.subjectArea && (
          <p className="mb-1 text-sm text-slate-600 dark:text-slate-400">
            {journal.subjectArea}
          </p>
        )}
        {identifiers && (
          <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
            {identifiers}
          </p>
        )}
        {metrics && (
          <p className="mb-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
            {metrics}
          </p>
        )}

        <RichContent
          content={journal.about}
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        />
        {journal.aboutGeneratedAt && (
          <p className="mt-1 text-xs text-slate-500">
            AI-generated summary; verify with the source
          </p>
        )}

        {ratingSummary ?? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            No reviews yet.
          </div>
        )}
      </Link>
    </ListPageCardShell>
  );
}
