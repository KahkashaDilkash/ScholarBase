"use client";

import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { deleteAdmission } from "@/app/actions/admissions";
import { RichContent } from "@/components/content/RichContent";
import { CollapsibleMediaBody } from "@/components/cards/CollapsibleMediaBody";
import { CardChip } from "@/components/cards/CardChip";
import { getTimeLeft } from "@/utils/time-ago";
import { formatDate } from "@/utils/date";
import { Clock, MapPin } from "lucide-react";
import type { AdmissionWithAuthor } from "@/types/cards";
import { removeFromList } from "@/utils/cacheMutation";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { SmartExternalLink } from "@/components/ui/SmartExternalLink";
import { getAdmissionLevelLabel } from "@/lib/admissions";

export function AdmissionCard({
  admission,
  currentUserId,
  priority = false,
}: {
  admission: AdmissionWithAuthor;
  currentUserId?: string;
  priority?: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === admission.authorId;
  const isFollowing = (admission.author?.followers?.length ?? 0) > 0;
  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (admission.votes || [])[0]?.voteType ?? null;
  const urgency = getTimeLeft(admission.deadline);
  // Share payload: mirror admissions/[id]/page.tsx generateMetadata().
  const levelLabel = getAdmissionLevelLabel(admission.level);
  const departmentLabel = admission.department ?? "";
  const shareTitle = `${admission.university} - ${[departmentLabel, `${levelLabel} Admission`]
    .filter(Boolean)
    .join(" ")}`;
  const deadlineText = admission.isRolling
    ? "Applications are rolling"
    : admission.deadline
      ? `Deadline: ${new Date(admission.deadline).toLocaleDateString("en-US", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })}`
      : "No fixed deadline published";
  const shareText = `Apply for ${levelLabel} admission at ${admission.university}${
    departmentLabel ? ` (${departmentLabel})` : ""
  }. ${deadlineText}.`;

  return (
    <ListPageCardShell
      authorHref={`/scholars/${admission.author?.id}`}
      authorName={admission.author?.name || "Scholar"}
      authorId={admission.author?.id}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={admission.author?.handle || undefined}
      authorAvatarUrl={admission.author?.avatarUrl || undefined} authorVerified={!!(admission.author?.institutionVerifiedAt)}
      isFrozen={admission.isFrozen ?? false}
      frozenEntityId={admission.id}
      frozenModule="ADMISSION"
      frozenEntityType="POST"
      frozenOwnerId={admission.author?.id ?? null}
      frozenHasActiveAppeal={admission.hasActiveAppeal ?? false}
      detailPageHref={`/admissions/${admission.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/admissions/${admission.id}/edit`}
            isOwner={true}
            onDelete={async () => {
              const res = await deleteAdmission(admission.id);
              if (res?.success) {
                removeFromList<AdmissionWithAuthor>(
                  queryClient,
                  ["admissions"],
                  res.data.deletedId,
                );
                toast("Admission deleted successfully.", "success");
              }
              return { refresh: false };
            }}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        )
      }
      createdDate={admission.createdAt}
      editedDate={
        admission.editedAt && admission.editedAt > admission.createdAt
          ? admission.editedAt
          : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={admission.isFrozen === true}
          targetId={admission.id}
          module="ADMISSION"
          initialTotalVotes={admission.totalVotes ?? 0}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={admission.isFrozen === true}
          targetId={admission.id}
          module="ADMISSION"
          initialTotalBookmarks={admission.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(admission.bookmarks) && admission.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/admissions/${admission.id}`}
      footerCommentsCount={admission.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={admission.id}
          entityType="POST"
          module="ADMISSION"
          ownerId={admission.author?.id ?? admission.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={admission.isFrozen ?? false}
          hasActiveAppeal={admission.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
      constrainBody={false}
      bodyBottomContent={
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <SafeExternalLink
            url={admission.notificationLink}
            className="sb-button-soft flex-1 px-4 py-2 text-center text-xs"
          >
            View Circular
          </SafeExternalLink>
          <SmartExternalLink
            url={admission.applyLink}
            className="sb-button-primary flex-1 px-4 py-2 text-center text-xs"
            urlLabel="Go to Portal"
            emailLabel="Email to Apply"
          />
        </div>
      }
    >
      <CollapsibleMediaBody
        href={`/admissions/${admission.id}`}
        imageUrl={admission.imageUrl}
        priority={priority}
        contentKey={`${admission.description}|${admission.imageUrl ?? ""}`}
        header={
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <CardChip tone="info">{levelLabel}</CardChip>
              {urgency && (
                <CardChip tone={urgency.tone}>
                  <Clock className="h-3 w-3" strokeWidth={2.5} />
                  {urgency.label}
                </CardChip>
              )}
            </div>

            <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
              {admission.university}
            </h2>

            <div className="mb-2 space-y-1">
              {admission.department ? (
                <p className="text-sm font-semibold text-slate-950 wrap-anywhere dark:text-slate-50">
                  {admission.department}
                </p>
              ) : null}
              {admission.location ? (
                <div className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span className="wrap-anywhere">
                    {admission.location}
                  </span>
                </div>
              ) : null}
              <div className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  {admission.isRolling
                    ? "Rolling applications"
                    : admission.deadline
                      ? <>Deadline: <span className="font-medium">{formatDate(admission.deadline)}</span></>
                      : "No fixed deadline published"}
                </span>
              </div>
            </div>
          </>
        }
        text={
          <RichContent
            content={admission.description}
            className="text-base leading-relaxed text-slate-600 dark:text-slate-300"
          />
        }
      />
    </ListPageCardShell>
  );
}
