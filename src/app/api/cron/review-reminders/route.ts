import { reportError } from "@/lib/report-error";

import { NextResponse } from "next/server";

import { verifyCronSecret } from "@/lib/cron";
import prisma from "@/lib/db";
import { sendReviewReminderEmail } from "@/lib/emails/publishing";
import { notifyUserById } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const BATCH_LIMIT = 50;
const LOOKAHEAD_MS = 48 * 60 * 60 * 1000;
const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Automated reminder sweep for open peer-review tasks nearing or past `dueAt`.
 * Runs weekly/daily via cron with a 7-day cooldown per task so reviewers are
 * never spammed.
 */
export async function GET() {
  if (!(await verifyCronSecret())) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const threshold = new Date(now.getTime() + LOOKAHEAD_MS);
  const cooldownCutoff = new Date(now.getTime() - COOLDOWN_MS);

  try {
    const tasks = await prisma.reviewTask.findMany({
      where: {
        isCompleted: false,
        conflictDeclaredAt: null,
        invitationStatus: { in: ["INVITED", "ACCEPTED"] },
        dueAt: { lte: threshold },
        manuscript: { status: "UNDER_REVIEW" },
        OR: [
          { lastReminderAt: null },
          { lastReminderAt: { lt: cooldownCutoff } },
        ],
      },
      orderBy: { dueAt: "asc" },
      take: BATCH_LIMIT,
      select: {
        id: true,
        dueAt: true,
        invitationStatus: true,
        reviewer: { select: { id: true, email: true, name: true } },
        manuscript: {
          select: {
            id: true,
            title: true,
            venue: { select: { name: true, emailSignature: true } },
          },
        },
      },
    });

    let reminded = 0;
    for (const task of tasks) {
      if (!task.dueAt) continue;
      const isOverdue = task.dueAt.getTime() < now.getTime();
      const actionNeeded =
        task.invitationStatus === "INVITED"
          ? "accept or decline the invitation"
          : "submit your review report";

      await Promise.all([
        notifyUserById({
          recipientId: task.reviewer.id,
          actorId: task.reviewer.id,
          type: "manuscript-review-assigned",
          targetType: "editorialManuscript",
          targetId: task.manuscript.id,
          title: isOverdue
            ? `Overdue review reminder: ${task.manuscript.title}`
            : `Review due soon: ${task.manuscript.title}`,
          body: `Please ${actionNeeded} for ${task.manuscript.venue.name}.`,
        }),
        sendReviewReminderEmail({
          to: task.reviewer.email,
          recipientName: task.reviewer.name,
          venueName: task.manuscript.venue.name,
          manuscriptId: task.manuscript.id,
          manuscriptTitle: task.manuscript.title,
          dueAt: task.dueAt,
          isOverdue,
          invitationPending: task.invitationStatus === "INVITED",
          emailSignature: task.manuscript.venue.emailSignature,
        }),
        prisma.reviewTask.update({
          where: { id: task.id },
          data: { lastReminderAt: now },
        }),
      ]);
      reminded++;
    }

    return NextResponse.json({ success: true, checked: tasks.length, reminded });
  } catch (error) {
    reportError("[cron/review-reminders]", error);
    return NextResponse.json(
      { success: false, error: "Review reminder sweep failed" },
      { status: 500 },
    );
  }
}
