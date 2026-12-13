"use client";

import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { deleteExam } from "@/app/actions/exams";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { RichContent } from "@/components/content/RichContent";
import Link from "next/link";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import type { ExamWithAuthor } from "@/types/cards";
import {
  examBadgeLabel,
  examDeadlinePrefix,
  examLinkActions,
} from "@/lib/exams/post-types";
import { examEditHref, examHref } from "@/lib/exams/routes";
import { formatDate } from "@/utils/date";

export function ExamCard({
  exam,
  currentUserId,
}: {
  exam: ExamWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === exam.authorId;
  const isFollowing = (exam.author?.followers?.length ?? 0) > 0;
  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (exam.votes || [])[0]?.voteType ?? null;
  // Share payload: mirror exams/[id]/page.tsx generateMetadata().
  const shareTitle = exam.title;
  const shareText =
    (exam.description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() ||
    exam.title;
  const links = examLinkActions(exam.postType, {
    notificationLink: exam.notificationLink,
    checkOrApplyLink: exam.checkOrApplyLink,
  });

  return (
    <ListPageCardShell
      authorHref={`/scholars/${exam.author?.id}`}
      authorName={exam.author?.name || "Scholar"}
      authorId={exam.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={exam.author?.handle || undefined}
      authorAvatarUrl={exam.author?.avatarUrl || undefined}
      authorVerified={!!exam.author?.institutionVerifiedAt}
      isFrozen={exam.isFrozen ?? false}
      frozenEntityId={exam.id}
      frozenModule="EXAM"
      frozenEntityType="POST"
      frozenOwnerId={exam.author?.id ?? null}
      frozenHasActiveAppeal={exam.hasActiveAppeal ?? false}
      detailPageHref={examHref(exam.id)}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={examEditHref(exam.id)}
            isOwner={true}
            onDelete={async () => {
              try {
                const response = await deleteExam(exam.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete exam post."), "error");
                  return { refresh: false };
                }
                removeFromList<ExamWithAuthor>(queryClient, ["exams"], response.data.deletedId);
                toast("Exam post deleted successfully.", "success");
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
      createdDate={exam.createdAt}
      editedDate={
        exam.editedAt && exam.editedAt > exam.createdAt ? exam.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={exam.isFrozen === true}
          targetId={exam.id}
          module="EXAM"
          initialTotalVotes={exam.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={exam.isFrozen === true}
          targetId={exam.id}
          module="EXAM"
          initialTotalBookmarks={exam.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(exam.bookmarks) && exam.bookmarks.length > 0}
        />
      }
      footerCommentsHref={examHref(exam.id)}
      footerCommentsCount={exam.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={exam.id}
          entityType="POST"
          module="EXAM"
          ownerId={exam.author?.id ?? exam.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={exam.isFrozen ?? false}
          hasActiveAppeal={exam.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
      bodyBottomContent={
        (links.primary || links.secondary) && (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            {links.primary && (
              <SafeExternalLink
                url={links.primary.href}
                onClick={(e) => e.stopPropagation()}
                className="sb-button-primary flex-1 px-4 py-2 text-center text-xs"
              >
                {links.primary.label}
              </SafeExternalLink>
            )}
            {links.secondary && (
              <SafeExternalLink
                url={links.secondary.href}
                onClick={(e) => e.stopPropagation()}
                className="sb-button-soft flex-1 px-4 py-2 text-center text-xs"
              >
                {links.secondary.label}
              </SafeExternalLink>
            )}
          </div>
        )
      }
    >
      <Link href={examHref(exam.id)} prefetch={false} className="block group">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
            {examBadgeLabel(exam.postType)}
          </span>
          {exam.category && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {exam.category}
            </span>
          )}
        </div>

        <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
          {exam.title}
        </h2>

        <RichContent
          content={exam.description}
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        />

        {(exam.conductingBody || exam.session || exam.deadline) && (
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-medium text-slate-500">
            {exam.conductingBody && (
              <span className="wrap-anywhere">
                Conducting Body: {exam.conductingBody}
              </span>
            )}
            {exam.deadline && (
              <span className="wrap-break-word">
                {examDeadlinePrefix(exam.postType)}: {formatDate(exam.deadline)}
              </span>
            )}
            {exam.session && <span className="wrap-break-word">Session: {exam.session}</span>}
          </div>
        )}
      </Link>
    </ListPageCardShell>
  );
}
