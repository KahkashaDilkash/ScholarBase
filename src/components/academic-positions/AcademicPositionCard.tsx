"use client";

import { Clock, BookOpen, MapPin, Banknote, CalendarClock } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { RichContent } from "@/components/content/RichContent";
import { CollapsibleMediaBody } from "@/components/cards/CollapsibleMediaBody";
import { CardChip } from "@/components/cards/CardChip";
import { SmartExternalLink } from "@/components/ui/SmartExternalLink";
import { deleteAcademicPosition } from "@/app/actions/academic-positions";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { getTimeLeft } from "@/utils/time-ago";
import { formatDate } from "@/utils/date";
import type { AcademicPositionWithAuthor } from "@/types/cards";
import { getPositionTypeLabel, getEmploymentTypeLabel } from "@/lib/academic-positions";

export function AcademicPositionCard({ academicPosition,
  currentUserId,
  priority = false,
}: {
  academicPosition: AcademicPositionWithAuthor;
  currentUserId?: string;
  priority?: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === academicPosition.authorId;
  const isFollowing = (academicPosition.author?.followers?.length ?? 0) > 0;
  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (academicPosition.votes || [])[0]?.voteType ?? null;
  const urgency = academicPosition.isRolling || !academicPosition.deadline
    ? null
    : getTimeLeft(academicPosition.deadline);
  const positionTypeLabel = getPositionTypeLabel(academicPosition.positionType);
  const employmentTypeLabel = getEmploymentTypeLabel(academicPosition.employmentType);
  const salaryLabel = academicPosition.salaryOrStipend;
  const durationLabel = academicPosition.contractDuration;
  // Compact affiliation line: "Dept. of Physics • Quantum Optics". Renders
  // whichever parts exist; hidden when both are null (pre-migration rows).
  const deptSubject = [academicPosition.department, academicPosition.subject]
    .map((part) => part?.trim())
    .filter((part): part is string => !!part)
    .join(" • ");
  // Share payload: mirror academicPositions/[id]/page.tsx generateMetadata().
  const shareAffiliation = [academicPosition.department, academicPosition.subject]
    .map((part) => part?.trim())
    .filter((part): part is string => !!part)
    .join(" • ");
  const shareTitle = `${academicPosition.title} at ${academicPosition.institution}`;
  const applicationTiming = academicPosition.isRolling
    ? "Applications are accepted on a rolling basis"
    : `Last date to apply: ${new Date(academicPosition.deadline!).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    })}`;
  const shareText = shareAffiliation
    ? `${academicPosition.title} at ${academicPosition.institution} (${shareAffiliation}). ${applicationTiming}.`
    : `${academicPosition.title} at ${academicPosition.institution}. ${applicationTiming}.`;

  return (
    <ListPageCardShell
      authorHref={`/scholars/${academicPosition.author?.id}`}
      authorName={academicPosition.author?.name || "Scholar"}
      authorId={academicPosition.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={academicPosition.author?.handle || undefined}
      authorAvatarUrl={academicPosition.author?.avatarUrl || undefined} authorVerified={!!(academicPosition.author?.institutionVerifiedAt)}
      isFrozen={academicPosition.isFrozen ?? false}
      frozenEntityId={academicPosition.id}
      frozenModule="ACADEMIC_POSITION"
      frozenEntityType="POST"
      frozenOwnerId={academicPosition.author?.id ?? null}
      frozenHasActiveAppeal={academicPosition.hasActiveAppeal ?? false}
      detailPageHref={`/academic-positions/${academicPosition.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/academic-positions/${academicPosition.id}/edit`}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
            onDelete={async () => {
              try {
                const response = await deleteAcademicPosition(academicPosition.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete this position."), "error");
                  return { refresh: false };
                }
                removeFromList<AcademicPositionWithAuthor>(queryClient, ["academicPositions"], response.data.deletedId);
                toast("Position deleted successfully.", "success");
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
      createdDate={academicPosition.createdAt}
      editedDate={
        academicPosition.editedAt && academicPosition.editedAt > academicPosition.createdAt ? academicPosition.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={academicPosition.isFrozen === true}
          targetId={academicPosition.id}
          module="ACADEMIC_POSITION"
          initialTotalVotes={academicPosition.totalVotes ?? 0}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={academicPosition.isFrozen === true}
          targetId={academicPosition.id}
          module="ACADEMIC_POSITION"
          initialTotalBookmarks={academicPosition.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(academicPosition.bookmarks) && academicPosition.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/academic-positions/${academicPosition.id}`}
      footerCommentsCount={academicPosition.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={academicPosition.id}
          entityType="POST"
          module="ACADEMIC_POSITION"
          ownerId={academicPosition.author?.id ?? academicPosition.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={academicPosition.isFrozen ?? false}
          hasActiveAppeal={academicPosition.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
      constrainBody={false}
      bodyBottomContent={
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <SmartExternalLink
                      url={academicPosition.notificationLink}
                      className="flex-1 sb-button-soft"
                      urlLabel="View Details"
                    />
                    <SmartExternalLink
                      url={academicPosition.applyLink}
                      className="flex-1 sb-button-primary"
                      urlLabel="Apply Now"
                      emailLabel="Email to Apply"
                    /> 
        </div>
      }
    >
      <CollapsibleMediaBody
        href={`/academic-positions/${academicPosition.id}`}
        imageUrl={academicPosition.imageUrl}
        priority={priority}
        contentKey={`${academicPosition.description}|${academicPosition.imageUrl ?? ""}`}
        header={
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <CardChip tone="info">{positionTypeLabel}</CardChip>
              <CardChip>{employmentTypeLabel}</CardChip>
              {urgency && (
                <CardChip tone={urgency.tone}>
                  <Clock className="h-3 w-3" strokeWidth={2.5} />
                  {urgency.label}
                </CardChip>
              )}
            </div>
            <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
              {academicPosition.title}
            </h2>
            <p className="mb-2 text-sm font-medium text-slate-600 dark:text-slate-300 wrap-anywhere">
              {academicPosition.institution}
            </p>
            {deptSubject && (
              <p className="mb-2 flex items-start gap-1.5 text-sm text-slate-500 dark:text-slate-400">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} />
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {deptSubject}
                </span>
              </p>
            )}

            {(salaryLabel ||
              durationLabel ||
              academicPosition.location ||
              academicPosition.isRemote) && (
              <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
                {salaryLabel && (
                  <span className="inline-flex items-start gap-1.5">
                    <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} />
                    {salaryLabel}
                  </span>
                )}
                {durationLabel && (
                  <span className="inline-flex items-start gap-1.5">
                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} />
                    {durationLabel}
                  </span>
                )}
                {(academicPosition.location || academicPosition.isRemote) && (
                  <span className="inline-flex items-start gap-1.5">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} />
                    {academicPosition.isRemote
                      ? academicPosition.location
                        ? `Remote — ${academicPosition.location}`
                        : "Remote"
                      : academicPosition.location}
                  </span>
                )}
              </div>
            )}

            <div className="mb-2 flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} />
              <span>
                {academicPosition.isRolling ? "Applications:" : "Last Date:"}{" "}
                <span className="font-medium">
                  {academicPosition.isRolling
                    ? "Accepted on a rolling basis"
                    : formatDate(academicPosition.deadline)}
                </span>
              </span>
            </div>
          </>
        }
        text={
          <RichContent
            content={academicPosition.description}
            className="text-base leading-relaxed text-slate-600 dark:text-slate-300"
          />
        }
      />
    </ListPageCardShell>
  );
}
