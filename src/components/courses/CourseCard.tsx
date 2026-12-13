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

  const details = [
    ["Provider", course.provider],
    ["Instructor", course.instructor],
    ["Language", course.language],
    ["Format", course.format],
    ["Level", course.level],
    ["Pricing", pricingLabel],
    ["Price", course.price != null && course.price > 0 ? priceLabel : null],
    ["Duration", formatCourseDuration(course.durationValue, course.durationUnit)],
  ].filter(([, value]) => Boolean(value)) as [string, string][];
  // Share payload: title + the same detail line the card renders.
  const shareTitle = course.title;
  const shareText =
    details.map(([label, value]) => `${label}: ${value}`).join(" · ") ||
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
        <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
          {course.title}
        </h2>
        {details.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            {details.map(([label, value]) => (
              <span
                key={label}
                className="max-w-full rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-slate-700 wrap-anywhere dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <span className="font-semibold">{label}:</span> {value}
              </span>
            ))}
          </div>
        )}
        <RichContent
          content={course.description}
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        />
      </Link>
    </ListPageCardShell>
  );
}
