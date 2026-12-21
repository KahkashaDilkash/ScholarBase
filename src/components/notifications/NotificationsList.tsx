"use client";

import { reportError } from "@/lib/report-error";

import { useMemo, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Notification } from "@prisma/client";
import {
  getNotifications,
  markNotificationRead,
} from "@/app/actions/notifications";
import { getNotificationLink } from "@/lib/notification-links";
import { formatPublishedContentTitle, canonicalizeActorPrefix, formatNotificationPreview } from "@/lib/notification-text";
import { formatTimeAgo } from "@/utils/time-ago";
import { CacheBackedList } from "@/components/layout/CacheBackedList";
import { UserAvatar } from "@/components/ui/UserAvatar";
import Link from "next/link";
import {
  MarkReadButton,
  MarkAllReadButton,
} from "@/components/notifications/MarkReadButton";

type NotificationWithActor = Notification & {
  actor: {
    id: string;
    name: string | null;
    handle: string | null;
    avatarUrl: string | null;
  };
};

function typeLabel(type: string) {
  switch (type) {
    case "content-upvoted":
    case "NEW_VOTE":
      return "Upvote";
    case "content-published":
      return "New post";
    case "comment-created":
    case "NEW_COMMENT":
      return "Comment";
    case "reply-created":
    case "NEW_REPLY":
      return "Reply";
    case "follow":
    case "NEW_FOLLOWER":
      return "Follow";
    case "mention":
      return "Mention";
    case "post-mention":
      return "Post Mention";
    case "survey-response":
      return "Survey response";
    case "message-received":
      return "New message";
    case "group-invite":
      return "Group invite";
    case "contribution-approved":
      return "Contribution approved";
    case "contribution-rejected":
      return "Contribution rejected";
    case "recommendation-created":
      return "Recommendation";
    case "journal-review-created":
      return "Review";
    case "manuscript-transfer-invited":
      return "Invitation";
    case "manuscript-transfer-accepted":
    case "manuscript-submitted":
      return "Submission";
    case "manuscript-transfer-declined":
      return "Declined";
    case "manuscript-published":
      return "Published";
    case "manuscript-doi":
      return "DOI registered";
    case "manuscript-review-assigned":
      return "Review requested";
    case "manuscript-review-accepted":
      return "Review accepted";
    case "manuscript-review-declined":
      return "Review declined";
    case "manuscript-review-completed":
      return "Review report";
    case "manuscript-revision-submitted":
      return "Revision";
    case "manuscript-decision":
      return "Decision";
    case "manuscript-status-update":
      return "Status update";
    case "manuscript-withdrawn":
      return "Withdrawn";
    case "editorial-role-granted":
    case "editorial-role-revoked":
      return "Editorial role";
    case "venue-published":
      return "Venue live";
    case "venue-unpublished":
      return "Venue offline";
    case "CONTENT_FROZEN":
    case "USER_FROZEN":
      return "Frozen";
    case "CONTENT_UNFROZEN":
    case "USER_UNFROZEN":
      return "Unfrozen";
    case "CONTENT_DELETED":
    case "USER_DELETED":
      return "Deleted";
    case "CONTENT_RECOVERED":
    case "USER_RECOVERED":
      return "Recovered";
    case "APPEAL_REJECTED":
    case "APPEAL_APPROVED":
      return "Appeal";
    default:
      return "Update";
  }
}

const EDITORIAL_OFFICE_NOTICE_TYPES = new Set([
  "manuscript-decision",
  "manuscript-review-assigned",
  "manuscript-published",
  "manuscript-doi",
  "manuscript-transfer-invited",
]);

export function NotificationCard({
  notification,
}: {
  notification: NotificationWithActor;
}) {
  const link = getNotificationLink(notification);
  const useEditorialBadge = EDITORIAL_OFFICE_NOTICE_TYPES.has(notification.type);
  const actorName = notification.actor.handle || notification.actor.name || "A researcher";
  const displayTitle = notification.type === "content-published"
    ? formatPublishedContentTitle(notification.title, actorName, notification.targetType)
    : canonicalizeActorPrefix(notification.title, actorName);
  const displayBody = canonicalizeActorPrefix(
    formatNotificationPreview(notification.body),
    actorName,
  );
  const markReadOnOpen = () => {
    if (notification.readAt) return;
    window.dispatchEvent(
      new CustomEvent("notification-read", {
        detail: { delta: 1, notificationId: notification.id },
      }),
    );
    void markNotificationRead(notification.id).catch((error) => {
      reportError("Failed to mark notification read on open:", error);
    });
  };
  const content = (
    <div className="flex items-start gap-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-950 text-sm font-semibold text-white dark:bg-slate-800 dark:text-slate-200">
        {useEditorialBadge ? (
          // Editorial-office notices use the existing app mark, clipped to the
          // same circular boundary as member avatars.
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/favicon.svg" alt="ScholarBase Editorial Office" className="h-9 w-9 rounded-full object-cover" />
        ) : notification.actor.avatarUrl ? (
          <UserAvatar
            src={notification.actor.avatarUrl}
            name={notification.actor.name}
            imageClassName="rounded-full"
          />
        ) : (
          notification.actor.name?.charAt(0).toUpperCase() || "@"
        )}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-slate-950 dark:text-slate-100 wrap-anywhere">
            {displayTitle}
          </p>
          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            {typeLabel(notification.type)}
          </span>
        </div>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-600 dark:text-slate-400 wrap-anywhere">
          {displayBody}
        </p>
        <p
          suppressHydrationWarning
          className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400"
        >
          {formatTimeAgo(notification.createdAt)}
        </p>
      </div>
    </div>
  );

  const markReadButton = !notification.readAt && (
    <MarkReadButton notificationId={notification.id} />
  );

  return (
    <div
      className={`sb-card flex flex-col gap-4 md:flex-row md:items-start md:justify-between ${
        notification.readAt
          ? "bg-slate-50/20 dark:bg-slate-800/20"
          : "border-blue-200 bg-blue-50/40 dark:border-blue-500/30 dark:bg-blue-500/10"
      }`}
    >
      {link ? (
        <Link
          prefetch={false}
          href={link}
          onClick={markReadOnOpen}
          className="flex-1 min-w-0"
        >
          {content}
        </Link>
      ) : (
        <div className="flex-1 min-w-0">{content}</div>
      )}
      {markReadButton}
    </div>
  );
}

export function NotificationsList({
  userId,
  initialNotifications,
  initialUnreadCount,
}: {
  userId: string;
  initialNotifications: NotificationWithActor[];
  initialUnreadCount: number;
}) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ["notifications", userId] as const, [userId]);

  useEffect(() => {
    const handleRead = (event: Event) => {
      const { delta, notificationId } = (event as CustomEvent<{ delta: number; notificationId: string }>).detail || {};
      if (typeof delta === "number" && delta > 0 && notificationId) {
        queryClient.setQueryData<NotificationWithActor[]>(
          queryKey,
          (oldData = []) =>
            oldData.map((notification) =>
              notification.id === notificationId
                ? { ...notification, readAt: new Date() }
                : notification,
            ),
        );
      }
    };

    const handleAllRead = () => {
      queryClient.setQueryData<NotificationWithActor[]>(
        queryKey,
        (oldData = []) =>
          oldData.map((notification) => ({
            ...notification,
            readAt: new Date(),
          })),
      );
    };

    window.addEventListener("notification-read", handleRead);
    window.addEventListener("all-notifications-read", handleAllRead);
    return () => {
      window.removeEventListener("notification-read", handleRead);
      window.removeEventListener("all-notifications-read", handleAllRead);
    };
  }, [queryClient, queryKey]);

  return (
    <div>
      {initialUnreadCount > 0 && (
        <div className="mb-4 flex justify-end">
          <MarkAllReadButton />
        </div>
      )}

      <CacheBackedList<NotificationWithActor>
        queryKey={queryKey}
        initialItems={initialNotifications}
        chunkSize={10}
        staleTime={30 * 1000}
        fetchPage={(cursor) => getNotifications(10, cursor)}
        renderItem={(notification) => (
          <NotificationCard key={notification.id} notification={notification} />
        )}
        className="space-y-4"
        emptyState={
          <div className="sb-surface-strong p-10 text-center">
            <p className="text-lg font-semibold text-slate-950 dark:text-slate-100">
              No notifications yet
            </p>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              Votes, comments, follows, mentions, and activity from people you
              follow will appear here.
            </p>
          </div>
        }
        onLoadError={(error) => {
          reportError("Failed to load more notifications:", error);
        }}
      />
    </div>
  );
}
