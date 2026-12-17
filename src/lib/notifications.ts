import { reportError } from "@/lib/report-error";

import { Prisma } from "@prisma/client";
import type { ModuleKey } from "@/lib/transactions";
import {
  deleteNotificationsForContent,
  resolveNestedNotificationTargetId,
} from "@/lib/transactions";
import { getModuleLabel } from "@/lib/notification-links";
import prisma from "@/lib/db";
import { queueNotification } from "@/lib/qstash";


type NotifyUserByIdParams = {
  recipientId: string;
  actorId: string;
  type: string;
  targetType: string;
  targetId: string;
  title: string;
  body: string;
};

/**
 * Notification titles/bodies are denormalized for fast inbox reads. When a
 * user changes their public identity, update only snapshots authored by that
 * user so historical notifications continue to identify the current profile.
 * The caller must run this in the same transaction as the User update.
 */
export async function updateNotificationActorSnapshots(
  tx: Prisma.TransactionClient,
  actorId: string,
  previousValues: Array<string | null | undefined>,
  nextName: string | null,
  nextHandle: string | null,
  nextEmail: string,
) {
  const replacements = new Map<string, string>();
  const nextEmailLocalPart = nextEmail.split("@")[0] || null;
  const nextValues = [nextName, nextHandle, nextHandle ? `@${nextHandle}` : null, nextEmailLocalPart];

  previousValues.forEach((previous, index) => {
    const value = previous?.trim();
    if (!value) return;
    // The caller passes values in the same order as the canonical identity
    // fields. Keep each field paired with its replacement; never replace an
    // old name with a new handle just because the name itself did not change.
    const replacement = nextValues[index];
    if (replacement && replacement !== value) replacements.set(value, replacement);
  });

  for (const [previous, replacement] of replacements) {
    // Avoid opening a raw-SQL path when this actor has no notifications to
    // migrate. Besides saving a database round-trip in the common case, this
    // keeps profile updates compatible with lightweight action fakes.
    const matchingNotifications = await tx.notification.count({
      where: {
        actorId,
        OR: [
          { title: { contains: previous } },
          { body: { contains: previous } },
        ],
      },
    });
    if (matchingNotifications === 0) continue;

    await tx.$executeRaw`
      UPDATE "Notification"
      SET "title" = REPLACE("title", ${previous}, ${replacement}),
          "body" = REPLACE("body", ${previous}, ${replacement}),
          "updatedAt" = NOW()
      WHERE "actorId" = ${actorId}
        AND ("title" LIKE ${`%${previous}%`} OR "body" LIKE ${`%${previous}%`})
    `;
  }
}

// These event names are deliberately kept separate from the older, more
// descriptive notification types used by mentions and moderation notices.
// The worker uses them as the stable rollup key.
const ROLLUP_TYPES: Record<string, "NEW_COMMENT" | "NEW_REPLY" | "NEW_FOLLOWER"> = {
  "comment-created": "NEW_COMMENT",
  "reply-created": "NEW_REPLY",
  follow: "NEW_FOLLOWER",
};

export async function notifyUserById(params: NotifyUserByIdParams) {
  if (params.recipientId === params.actorId) return;

  try {
    // Await the enqueue. A fire-and-forget publish is dropped when the
    // request worker can stop as soon as the action returns — which is
    // exactly where the journal-review / recommendation author notices sit
    // (last statement before `return`). Fan-out already awaits its publish;
    // this helper must too, and an enqueue failure still must not roll back
    // the content mutation.
    await queueNotification({
      mode: "TARGETED",
      ...params,
      type: ROLLUP_TYPES[params.type] ?? params.type,
    });
  } catch (error) {
    reportError("QStash targeted notification error:", error);
  }
}

const MENTION_REGEX = /@(\w+)/g;
const MAX_MENTIONS_PER_ITEM = 10;

type NotifyMentionedUsersParams = {
  actorId: string;
  content: string;
  type: string;
  targetType: string;
  targetId: string;
  titleFactory: (handle: string) => string;
  bodyFactory: (handle: string) => string;
  mentions?: { id: string, handle: string | null }[];
};

export async function notifyMentionedUsers(params: NotifyMentionedUsersParams): Promise<{ id: string; handle: string | null }[]> {
  const mentionedUsers = params.mentions ?? await resolveMentionedUsers(params.content);

  if (mentionedUsers.length === 0) return [];

  const actor = await prisma.user.findUnique({
    where: { id: params.actorId },
    select: { name: true, handle: true, email: true },
  });
  const actorName =
    actor?.name || (actor?.handle ? `@${actor.handle}` : actor?.email?.split("@")[0]) || "A scholar";
  const moduleName = getModuleLabel(params.targetType);

  for (const user of mentionedUsers) {
    if (user.id === params.actorId) continue;
    if (!user.handle) continue;

    void queueNotification({
      mode: "TARGETED",
      recipientId: user.id,
      actorId: params.actorId,
      type: params.type,
      targetType: params.targetType,
      targetId: params.targetId,
      title: params.type === "mention"
        ? `${actorName} tagged you in ${moduleName} discussion`
        : params.type === "post-mention"
        ? `${actorName} mentioned you in a post`
        : params.titleFactory(user.handle),
      body: params.bodyFactory(user.handle),
    }).catch((error) => {
      reportError("QStash mention notification error:", error);
    });
  }
  return mentionedUsers;
}

export async function resolveMentionedUsers(
  content: string,
): Promise<{ id: string; handle: string | null }[]> {
  const handles = [...new Set(
    Array.from(content.matchAll(MENTION_REGEX), ([, handle]) => handle),
  )].slice(0, MAX_MENTIONS_PER_ITEM);

  if (handles.length === 0) return [];

  return prisma.user.findMany({
    where: { handle: { in: handles } },
    select: { id: true, handle: true },
  });
}

type NotifyFollowersOfActivityParams = {
  actorId: string;
  type: string;
  targetType: string;
  targetId: string;
  title: string;
  body: string;
};

export async function notifyFollowersOfActivity(
  params: NotifyFollowersOfActivityParams,
): Promise<void> {
  try {
    await queueNotification({ mode: "FAN_OUT", ...params });
  } catch (error) {
    // Notification delivery must not roll back the content mutation. Callers
    // that await this helper still receive a successful content response while
    // enqueue failures remain visible in server logs.
    reportError("QStash fan-out notification error:", error);
  }
}

// ============================================================================
// Notification cleanup on delete / anonymity toggle.
//
// Notifications are denormalized rows keyed by `targetType` + `targetId`, so
// deleting content means deleting every notification whose `targetId` points at
// it. These helpers run inside the same transaction that already soft-deletes
// the row — no extra pool checkout, no extra round trip.
//
// `targetId` shapes:
//   * content-level (publish / vote / mention):    entityId
//   * nested rec/review:                           supervisorId/recId, journalId/reviewId
//   * comment / reply:                             <parentTargetId>::comment::<commentId>
// ============================================================================

/** Delete only notifications authored by `actorId` that point at these target
 * ids. Used on the non-anon → anon toggle so identity-bearing rows the author
 * published (fan-out "content-published", their mentions) disappear, while
 * votes/comments by other people on the same content stay. */
export async function deleteAuthorNotificationsForContent(
  tx: Prisma.TransactionClient,
  actorId: string,
  targetIds: string[],
): Promise<void> {
  if (targetIds.length === 0) return;
  await tx.notification.deleteMany({
    where: { targetId: { in: targetIds }, actorId },
  });
}

/** Delete every notification owned by this content row or its descendants.
 *
 * The normalized content keys make this one indexed delete for the content
 * and all descendants; no comment ids are loaded into application memory.
 */
export async function deleteAllNotificationsForContent(
  tx: Prisma.TransactionClient,
  moduleKey: ModuleKey,
  entityId: string,
): Promise<void> {
  const parentTargetId = await resolveNestedNotificationTargetId(
    tx,
    moduleKey,
    entityId,
  );

  const targetIds: string[] = [entityId];
  if (parentTargetId !== entityId) {
    targetIds.push(parentTargetId);
  }

  await deleteNotificationsForContent(tx, targetIds);
}
