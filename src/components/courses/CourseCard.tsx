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
import { deleteCourse } from "@/app/actions/courses";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import type { CourseWithAuthor } from "@/types/cards";
import { formatCoursePrice } from "@/lib/course-currency";
import { formatCourseDuration } from "@/lib/course-duration";
import {
  METADATA_CHIP_AMBER,
  METADATA_CHIP_BLUE,
  METADATA_CHIP_GREEN,
  METADATA_CHIP_PURPLE,
} from "@/components/cards/chipStyles";

export function CourseCard({
  course,
  currentUserId,
}: {
  course: CourseWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === course.authorId;
  const isFollowing = (course.author?.followers?.length ?? 0) > 0;
  const userVote =
    (course.votes || [])[0]?.voteType ?? null;
  const priceLabel = formatCoursePrice(course.price, course.currency);
  const pricingLabel =
    course.pricing === "PAID" ? "Paid" : course.pricing === "FREE" ? "Free" : null;
  const durationLabel = formatCourseDuration(course.durationValue, course.durationUnit);

  const shareDetails = [
    ["Provider", course.provider],
    ["Instructor", course.instructor],
    ["Language", course.language],
    ["Format", course.format],
    ["Level", course.level],
    ["Pricing", pricingLabel],
    ["Price", course.price != null && course.price > 0 ? priceLabel : null],
    ["Duration", durationLabel],
  ].filter(([, value]) => Boolean(value)) as [string, string][];

  // Only high-signal facts (provider, pricing, level) stay as chips above
  // the title; the rest render as readable text below, matching JournalCard.
  const metadataLine = [
    course.language ? `Language: ${course.language}` : null,
    course.format ? `Format: ${course.format}` : null,
    course.price != null && course.price > 0 && priceLabel ? `Price: ${priceLabel}` : null,
    durationLabel ? `Duration: ${durationLabel}` : null,
  ]
    .filter((item): item is string => Boolean(item))
    .join(" · ");

  // Share payload: title + the same detail line the card renders.
  const shareTitle = course.title;
  const shareText =
    shareDetails.map(([label, value]) => `${label}: ${value}`).join(" · ") ||
    `Course on ScholarBase: ${course.title}.`;

  return (
    <ListPageCardShell
      // The list card must surface the same moderation state as /courses/[id].
      isFrozen={course.isFrozen ?? false}
      frozenEntityId={course.id}
      frozenModule="COURSE"
      frozenEntityType="POST"
      frozenOwnerId={course.author?.id ?? null}
      frozenHasActiveAppeal={course.hasActiveAppeal ?? false}
      authorHref={`/scholars/${course.author?.id}`}
      authorName={course.author?.name || "Scholar"}
      authorId={course.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={course.author?.handle || undefined}
      authorAvatarUrl={course.author?.avatarUrl || undefined} authorVerified={!!(course.author?.institutionVerifiedAt)}
      detailPageHref={`/courses/${course.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/courses/${course.id}/edit`}
            onDelete={async () => {
              try {
                const response = await deleteCourse(course.id);
                if (!response?.success || !response.data) {
                  toast(
                    actionErrorMessage(response, "Failed to delete course."),
                    "error",
                  );
                  return { refresh: false };
                }
                removeFromList<CourseWithAuthor>(queryClient, ["courses"], response.data.deletedId);
                toast("Course deleted successfully.", "success");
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
      createdDate={course.createdAt}
      editedDate={
        course.editedAt && course.editedAt > course.createdAt ? course.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          frozen={course.isFrozen === true}
          targetId={course.id}
          module="COURSE"
          initialTotalVotes={course.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={course.isFrozen === true}
          targetId={course.id}
          module="COURSE"
          initialTotalBookmarks={course.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(course.bookmarks) && course.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/courses/${course.id}`}
      footerCommentsCount={course.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={course.id}
          entityType="POST"
          module="COURSE"
          ownerId={course.author?.id ?? course.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={course.isFrozen ?? false}
          hasActiveAppeal={course.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
      bodyBottomContent={
        <SafeExternalLink
          url={course.link}
          className="mt-6 block rounded-lg bg-slate-950 py-2 text-center text-xs font-semibold text-white transition-colors hover:bg-slate-800"
        >
          View Course
        </SafeExternalLink>
      }
    >
      <Link href={`/courses/${course.id}`} prefetch={false} className="block group">
        {(course.provider || pricingLabel || course.level) && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {course.provider && (
              <span className={`${METADATA_CHIP_BLUE} max-w-full wrap-anywhere`}>
                {course.provider}
              </span>
            )}
            {pricingLabel && (
              <span
                className={
                  course.pricing === "FREE"
                    ? METADATA_CHIP_GREEN
                    : METADATA_CHIP_AMBER
                }
              >
                {pricingLabel}
              </span>
            )}
            {course.level && (
              <span className={`${METADATA_CHIP_PURPLE} max-w-full wrap-anywhere`}>
                {course.level}
              </span>
            )}
          </div>
        )}
        <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
          {course.title}
        </h2>
        {course.instructor && (
          <p className="mb-1 text-sm text-slate-600 dark:text-slate-400 wrap-anywhere">
            Instructor: {course.instructor}
          </p>
        )}
        {metadataLine && (
          <p className="mb-2 text-xs leading-5 text-slate-500 dark:text-slate-400 wrap-anywhere">
            {metadataLine}
          </p>
        )}
        <RichContent
          content={course.description}
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        />
      </Link>
    </ListPageCardShell>
  );
}
