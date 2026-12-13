"use client";

import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { RichContent } from "@/components/content/RichContent";
import { deleteSurvey } from "@/app/actions/surveys";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import Link from "next/link";
import { BarChart2 } from "lucide-react";
import type { SurveyWithAuthor } from "@/types/cards";
import { stripHtmlTags } from "@/lib/html";

const PRIVACY_LABELS: Record<string, string> = {
  ANONYMOUS: "Anonymous",
  NON_ANONYMOUS: "Non-Anonymous",
  HYBRID: "Hybrid",
};

const STATUS_BADGES: Record<string, string> = {
  OPEN: "bg-green-100 text-green-700",
  CLOSED: "bg-red-100 text-red-700",
};

export function SurveyCard({
  survey,
  currentUserId,
}: {
  survey: SurveyWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === survey.authorId;
  const isFollowing = (survey.author?.followers?.length ?? 0) > 0;
  const userVote = (survey.votes || [])[0]?.voteType ?? null;
  // Share payload: mirror surveys/[id]/page.tsx generateMetadata().
  const shareTitle = survey.title;
  const shareText =
    stripHtmlTags(survey.description || "").trim() ||
    `Research survey: ${survey.title}.`;

  return (
    <ListPageCardShell
      authorHref={`/scholars/${survey.author?.id}`}
      authorName={survey.author?.name || "Scholar"}
      authorId={survey.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={survey.author?.handle || undefined}
      authorAvatarUrl={survey.author?.avatarUrl || undefined} authorVerified={!!(survey.author?.institutionVerifiedAt)}
      isFrozen={survey.isFrozen ?? false}
      frozenEntityId={survey.id}
      frozenModule="RESEARCH_SURVEY"
      frozenEntityType="POST"
      frozenOwnerId={survey.author?.id ?? null}
      frozenHasActiveAppeal={survey.hasActiveAppeal ?? false}
      detailPageHref={`/surveys/${survey.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      noBodyLink={true}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/surveys/${survey.id}/edit`}
            isOwner={true}
            onDelete={async () => {
              try {
                const response = await deleteSurvey(survey.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete survey."), "error");
                  return { refresh: false };
                }
                removeFromList<SurveyWithAuthor>(queryClient, ["surveys"], response.data.deletedId);
                toast("Survey deleted successfully.", "success");
                return { refresh: false };
              } catch (error) {
                const message = friendlyActionError(error, "Unknown error");
                toast(message, "error");
                return { refresh: false };
              }
            }}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        )
      }
      createdDate={survey.createdAt}
      editedDate={
        survey.editedAt && survey.editedAt > survey.createdAt ? survey.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={survey.isFrozen === true}
          targetId={survey.id}
          module="RESEARCH_SURVEY"
          initialTotalVotes={survey.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={survey.isFrozen === true}
          targetId={survey.id}
          module="RESEARCH_SURVEY"
          initialTotalBookmarks={survey.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(survey.bookmarks) && survey.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/surveys/${survey.id}`}
      footerCommentsCount={survey.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={survey.id}
          entityType="POST"
          module="RESEARCH_SURVEY"
          ownerId={survey.author?.id ?? survey.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={survey.isFrozen ?? false}
          hasActiveAppeal={survey.hasActiveAppeal ?? false}
        />
      }
    >
      <Link href={`/surveys/${survey.id}`} prefetch={false} className="block group">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              STATUS_BADGES[survey.status] || "bg-slate-100 text-slate-600"
            }`}
          >
            {survey.status}
          </span>
          <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-semibold text-purple-700">
            {PRIVACY_LABELS[survey.privacy] || survey.privacy}
          </span>
          {survey.loginRequired === false && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
              No sign-in required
            </span>
          )}
          <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
            {survey.totalResponses} response
            {survey.totalResponses !== 1 ? "s" : ""}
          </span>
          <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
            {survey.totalQuestions} question
            {survey.totalQuestions !== 1 ? "s" : ""}
          </span>
          <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-700">
            {survey.totalBlocks} section
            {survey.totalBlocks !== 1 ? "s" : ""}
          </span>
        </div>

        <h2 className="mb-2 text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50 wrap-anywhere">
          {survey.title}
        </h2>

        {survey.description && (
          <RichContent
            content={survey.description}
            className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
          />
        )}
      </Link>
      {survey.shareData && (
        <Link
          href={`/surveys/${survey.id}/results`}
          prefetch={false}
          className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline"
        >
          <BarChart2 className="w-4 h-4" />
          Data available for sharing — view results
        </Link>
      )}
    </ListPageCardShell>
  );
}
