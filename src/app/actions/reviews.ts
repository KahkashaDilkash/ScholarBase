"use server";

import type { ManuscriptStatus, ReviewDecision } from "@prisma/client";
import { revalidatePath } from "next/cache";

import prisma from "@/lib/db";
import { getActiveUser, isUserAdmin } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { allowSearchRequest } from "@/lib/search-rate-limit";
import { isSearchableQuery } from "@/lib/search-guard";
import { readFormValue } from "@/lib/form";
import {
  MAX_DECISION_NOTE,
  MAX_REVIEW_COMMENTS,
  MAX_REVIEW_CONFLICT_REASON,
  MAX_REVIEW_SCORE,
  MIN_REVIEW_SCORE,
} from "@/lib/publishing/constants";
import {
  canAssignReviewer,
  canEditorSetStatus,
  isStatusAllowedForVenue,
  type EditorialActor,
} from "@/lib/publishing/permissions";
import { canTransition, nextStatuses } from "@/lib/publishing/transitions";
import { MANUSCRIPT_STATUS_LABELS } from "@/lib/publishing/labels";
import { notifyUserById } from "@/lib/notifications";
import { sendReviewerInvitationEmail } from "@/lib/emails/publishing";
import { storedAuthorEmails } from "@/lib/publishing/coauthors";

/**
 * The peer-review workflow: assign a reviewer, record a report, decide.
 *
 * Three separate actions rather than one, because they have three different
 * actors: an editor assigns, a reviewer reports, an editor decides. Each one
 * re-checks the seat it needs — the UI hiding a button is never the check.
 *
 * `PUBLISHED` is deliberately not reachable here. `publishManuscriptAction` is
 * the only writer of that status because it also records the citation locator;
 * a decision action that could set it would publish a paper with no volume.
 */

export type ReviewActionResult = {
  success: boolean;
  message: string;
};

/** Statuses in which a reviewer may still be added. */
const ASSIGNABLE_STATUSES: readonly ManuscriptStatus[] = [
  "SUBMITTED",
  "UNDER_REVIEW",
];

/** Statuses in which a reviewer may submit a report. */
const REPORTABLE_STATUSES: readonly ManuscriptStatus[] = [
  "UNDER_REVIEW",
  "REVISION_REQUIRED",
];

const DECISIONS: readonly ReviewDecision[] = [
  "ACCEPT",
  "MINOR_REVISION",
  "MAJOR_REVISION",
  "REJECT",
];

function fail(message: string): ReviewActionResult {
  return { success: false, message };
}

function revalidateManuscript(manuscriptId: string) {
  revalidatePath("/workspace/editorial");
  revalidatePath("/workspace/editorial/board");
  revalidatePath(`/workspace/editorial/manuscripts/${manuscriptId}`);
  revalidatePath(`/workspace/submissions/${manuscriptId}`);
}

/** Every editorial seat the actor holds on one venue, plus platform admin. */
async function actorFor(userId: string, venueId: string): Promise<EditorialActor> {
  const [isAdmin, roles] = await Promise.all([
    isUserAdmin(userId),
    prisma.editorialRole.findMany({
      where: { userId, venueId },
      select: { roleTitle: true },
    }),
  ]);

  return { isAdmin, roles: roles.map((role) => role.roleTitle) };
}

/** Desk recipients for one venue: every editorial seat holder, de-duplicated. */
async function deskRecipients(venueId: string): Promise<string[]> {
  const seats = await prisma.editorialRole.findMany({
    where: { venueId },
    select: { userId: true },
  });

  return [...new Set(seats.map((seat) => seat.userId))];
}

export type ReviewerLookupCandidate = {
  id: string;
  name: string | null;
  handle: string | null;
  email: string;
  unavailableReason?:
    | "already-assigned"
    | "declined-this-round"
    | "conflict-declared";
};

/**
 * Editorial-only reviewer lookup by name, handle, or email prefix.
 * Excludes the manuscript author and annotates conflicted or same-round
 * assigned/declined scholars so editors know why they cannot be invited.
 */
export async function searchReviewerCandidatesAction(
  query: string,
  manuscriptId: string,
): Promise<ReviewerLookupCandidate[]> {
  const term = query.trim();
  if (!manuscriptId || !isSearchableQuery(term)) return [];

  const auth = await getActiveUser();
  if (auth.frozen) return [];

  if (!(await allowSearchRequest("picker:reviewer", auth.user.id))) {
    return [];
  }

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: {
      id: true,
      venueId: true,
      authorId: true,
      round: true,
      reviews: {
        select: {
          reviewerId: true,
          round: true,
          invitationStatus: true,
          conflictDeclaredAt: true,
        },
      },
    },
  });
  if (!manuscript) return [];

  const actor = await actorFor(auth.user.id, manuscript.venueId);
  if (!canAssignReviewer(actor)) return [];

  const unavailableByReviewer = new Map<
    string,
    NonNullable<ReviewerLookupCandidate["unavailableReason"]>
  >();
  for (const review of manuscript.reviews) {
    if (review.conflictDeclaredAt) {
      unavailableByReviewer.set(review.reviewerId, "conflict-declared");
      continue;
    }
    if (review.round === manuscript.round) {
      unavailableByReviewer.set(
        review.reviewerId,
        review.invitationStatus === "DECLINED"
          ? "declined-this-round"
          : "already-assigned",
      );
    }
  }

  const users = await prisma.user.findMany({
    where: {
      isDeleted: false,
      id: { not: manuscript.authorId },
      OR: [
        { name: { contains: term, mode: "insensitive" } },
        { handle: { contains: term, mode: "insensitive" } },
        { email: { contains: term, mode: "insensitive" } },
      ],
    },
    orderBy: [{ reputation: "desc" }, { name: "asc" }],
    take: 8,
    select: {
      id: true,
      name: true,
      handle: true,
      email: true,
    },
  });

  return users.map((user) => {
    const unavailableReason = unavailableByReviewer.get(user.id);
    return unavailableReason ? { ...user, unavailableReason } : user;
  });
}

/**
 * Assign a reviewer by email address.
 *
 * The paper moves to `UNDER_REVIEW` the moment the first reviewer is attached —
 * an editor who has found a reader has already triaged the paper, so asking for
 * a second click would only let a submission sit in the queue looking untouched.
 */
export async function assignReviewerAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser();
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:reviewer",
    key: auth.user.id,
    limit: 40,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  if (!manuscriptId) return fail("Choose a manuscript first.");

  const email = readFormValue(formData, "reviewerEmail").toLowerCase();
  if (!email) return fail("Enter the reviewer's account email.");

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: {
      id: true,
      title: true,
      abstract: true,
      status: true,
      round: true,
      authorId: true,
      coAuthors: true,
      venueId: true,
      venue: { select: { name: true, emailSignature: true } },
    },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");

  let dueAt: Date | undefined;
  const dueDaysRaw = readFormValue(formData, "dueDays");
  if (dueDaysRaw) {
    const dueDays = Number(dueDaysRaw);
    if (!Number.isInteger(dueDays) || dueDays < 3 || dueDays > 90) {
      return fail("Review deadline must be between 3 and 90 days.");
    }
    dueAt = new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000);
  }

  const actor = await actorFor(auth.user.id, manuscript.venueId);
  if (!canAssignReviewer(actor)) {
    return fail("Only an editor of this venue can assign reviewers.");
  }

  const assigningRecusal = await prisma.manuscriptRecusal.findUnique({
    where: { manuscriptId_userId: { manuscriptId, userId: auth.user.id } },
    select: { id: true },
  });
  if (assigningRecusal) return fail("You recused from this manuscript and cannot assign its reviewers.");

  if (!ASSIGNABLE_STATUSES.includes(manuscript.status)) {
    return fail(
      `${MANUSCRIPT_STATUS_LABELS[manuscript.status]} manuscripts cannot take a new reviewer.`,
    );
  }

  const reviewer = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, handle: true, email: true, isFrozen: true, isDeleted: true },
  });
  if (!reviewer) {
    return fail(
      "No ScholarBase account uses that email. Ask the reviewer to create one first.",
    );
  }
  if (reviewer.isFrozen || reviewer.isDeleted) {
    return fail("That account cannot be assigned to review.");
  }
  if (reviewer.id === manuscript.authorId) {
    return fail("The author of a paper cannot review it.");
  }
  if (reviewer.email && storedAuthorEmails(manuscript.coAuthors).includes(reviewer.email.toLowerCase())) {
    return fail("A listed co-author cannot review this manuscript.");
  }
  if (reviewer.id === auth.user.id) {
    return fail("Assign someone else — self-review is a conflict of interest.");
  }

  const existing = await prisma.reviewTask.findUnique({
    where: {
      manuscriptId_reviewerId_round: {
        manuscriptId,
        reviewerId: reviewer.id,
        round: manuscript.round,
      },
    },
    select: { id: true, isCompleted: true, invitationStatus: true },
  });
  if (existing) {
    const label = reviewer.name ?? reviewer.handle ?? "That reviewer";
    if (existing.invitationStatus === "DECLINED") {
      return fail(`${label} already declined the invitation for this round.`);
    }
    return fail(
      existing.isCompleted
        ? `${label} has already reported on this round.`
        : `${label} is already assigned.`,
    );
  }

  const priorRecusal = await prisma.reviewTask.findFirst({
    where: {
      manuscriptId,
      reviewerId: reviewer.id,
      conflictDeclaredAt: { not: null },
    },
    select: { id: true },
  });
  if (priorRecusal) {
    return fail("That reviewer has previously recused from this manuscript.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.reviewTask.create({
      data: {
        manuscriptId,
        reviewerId: reviewer.id,
        round: manuscript.round,
        ...(dueAt ? { dueAt } : {}),
      },
    });

    await tx.manuscriptEvent.create({
      data: {
        manuscriptId,
        type: "REVIEW_ASSIGNED",
        actorId: auth.user.id,
        note: "Assigned for peer review.",
      },
    });

    // First reviewer on a submitted paper opens peer review. Conditional on the
    // status we read so two editors assigning at once cannot double-transition.
    if (manuscript.status === "SUBMITTED") {
      await tx.manuscript.updateMany({
        where: { id: manuscriptId, status: "SUBMITTED" },
        data: { status: "UNDER_REVIEW" },
      });
      await tx.manuscriptEvent.create({
        data: {
          manuscriptId,
          type: "STATUS_CHANGED",
          actorId: auth.user.id,
          fromStatus: "SUBMITTED",
          toStatus: "UNDER_REVIEW",
          note: "Peer review opened.",
        },
      });
    }
  });

  await Promise.all([
    notifyUserById({
      recipientId: reviewer.id,
      actorId: auth.user.id,
      type: "manuscript-review-assigned",
      targetType: "editorialManuscript",
      targetId: manuscriptId,
      title: `Review requested: ${manuscript.title}`,
      body: `You have been requested to review this submission for ${manuscript.venue.name}. Reports are recorded privately.`,
    }),
    sendReviewerInvitationEmail({
      to: reviewer.email,
      recipientName: reviewer.name,
      venueName: manuscript.venue.name,
      manuscriptId,
      manuscriptTitle: manuscript.title,
      abstractPreview: manuscript.abstract,
      ...(manuscript.venue.emailSignature
        ? { emailSignature: manuscript.venue.emailSignature }
        : {}),
    }),
  ]);

  revalidateManuscript(manuscriptId);

  return {
    success: true,
    message: `Assigned ${reviewer.name ?? reviewer.handle ?? email} to review this manuscript.`,
  };
}

/**
 * Reviewer accepts or declines an active review invitation for the current round.
 *
 * Separate from COI recusal: declining records availability/fit without falsely
 * logging an ethical conflict, removes the task from the reviewer's queue, and
 * keeps the PDF inaccessible unless accepted.
 */
export async function respondToReviewInvitationAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser("Log in to respond to a review invitation.");
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:review-response",
    key: auth.user.id,
    limit: 40,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  if (!manuscriptId) return fail("Choose a manuscript first.");

  const decision = readFormValue(formData, "decision");
  if (decision !== "ACCEPT" && decision !== "DECLINE") {
    return fail("Choose whether to accept or decline this review invitation.");
  }

  const reason = readFormValue(formData, "reason").trim();
  if (decision === "DECLINE" && reason.length > MAX_REVIEW_CONFLICT_REASON) {
    return fail(`Keep the decline reason under ${MAX_REVIEW_CONFLICT_REASON} characters.`);
  }

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: {
      id: true,
      title: true,
      status: true,
      round: true,
      venueId: true,
      venue: { select: { name: true, emailSignature: true } },
    },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");
  if (!REPORTABLE_STATUSES.includes(manuscript.status)) {
    return fail(
      `${MANUSCRIPT_STATUS_LABELS[manuscript.status]} manuscripts are no longer open for review.`,
    );
  }

  const assignment = await prisma.reviewTask.findUnique({
    where: {
      manuscriptId_reviewerId_round: {
        manuscriptId,
        reviewerId: auth.user.id,
        round: manuscript.round,
      },
    },
    select: {
      id: true,
      isCompleted: true,
      conflictDeclaredAt: true,
      invitationStatus: true,
    },
  });
  if (!assignment) return fail("You are not assigned to review this manuscript.");
  if (assignment.isCompleted) return fail("A completed review cannot be changed.");
  if (assignment.conflictDeclaredAt) {
    return fail("You declared a conflict on this manuscript.");
  }
  if (assignment.invitationStatus === "DECLINED") {
    return fail("You have already declined this review invitation.");
  }

  if (decision === "ACCEPT") {
    if (assignment.invitationStatus === "ACCEPTED") {
      return { success: true, message: "Invitation accepted. The manuscript PDF is ready." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.reviewTask.update({
        where: { id: assignment.id },
        data: { invitationStatus: "ACCEPTED", respondedAt: new Date() },
      });
      await tx.manuscriptEvent.create({
        data: {
          manuscriptId,
          type: "REVIEW_INVITATION_ACCEPTED",
          note: "A reviewer accepted the review invitation.",
        },
      });
    });

    const recipients = (await deskRecipients(manuscript.venueId)).filter(
      (recipientId) => recipientId !== auth.user.id,
    );
    await Promise.all(
      recipients.map((recipientId) =>
        notifyUserById({
          recipientId,
          actorId: auth.user.id,
          type: "manuscript-review-accepted",
          targetType: "editorialManuscript",
          targetId: manuscriptId,
          title: `Reviewer accepted: ${manuscript.title}`,
          body: `An invited reviewer accepted to review this submission for ${manuscript.venue.name}.`,
        }),
      ),
    );

    revalidateManuscript(manuscriptId);
    return {
      success: true,
      message: "Invitation accepted. You can now open the manuscript PDF and submit your report.",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.reviewTask.update({
      where: { id: assignment.id },
      data: {
        invitationStatus: "DECLINED",
        respondedAt: new Date(),
        declineReason: reason || null,
      },
    });
    await tx.manuscriptEvent.create({
      data: {
        manuscriptId,
        type: "REVIEW_INVITATION_DECLINED",
        note: reason ? `Review invitation declined: ${reason}` : "Review invitation declined.",
      },
    });
  });

  const recipients = (await deskRecipients(manuscript.venueId)).filter(
    (recipientId) => recipientId !== auth.user.id,
  );
  await Promise.all(
    recipients.map((recipientId) =>
      notifyUserById({
        recipientId,
        actorId: auth.user.id,
        type: "manuscript-review-declined",
        targetType: "editorialManuscript",
        targetId: manuscriptId,
        title: `Reviewer declined: ${manuscript.title}`,
        body: reason
          ? `An invited reviewer declined (${reason}). Assign another reviewer.`
          : "An invited reviewer declined this request. Assign another reviewer.",
      }),
    ),
  );

  revalidateManuscript(manuscriptId);
  return {
    success: true,
    message: "Invitation declined. It has been removed from your review queue.",
  };
}

/**
 * Let an invited reviewer recuse themselves with a durable reason. The task is
 * retained rather than deleted so the desk can prove why the invitation did
 * not produce a report and can never accidentally reassign the same person.
 */
export async function declareReviewConflictAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser();
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:review-conflict",
    key: auth.user.id,
    limit: 20,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  const reason = readFormValue(formData, "reason").trim();
  if (!manuscriptId) return fail("Choose a manuscript first.");
  if (reason.length < 10) return fail("Explain the conflict in at least 10 characters.");
  if (reason.length > MAX_REVIEW_CONFLICT_REASON) {
    return fail(`Keep the conflict explanation under ${MAX_REVIEW_CONFLICT_REASON} characters.`);
  }

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: { id: true, round: true, venueId: true, title: true },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");

  const assignment = await prisma.reviewTask.findUnique({
    where: {
      manuscriptId_reviewerId_round: {
        manuscriptId,
        reviewerId: auth.user.id,
        round: manuscript.round,
      },
    },
    select: {
      id: true,
      conflictDeclaredAt: true,
      isCompleted: true,
      invitationStatus: true,
    },
  });
  if (!assignment) return fail("You are not assigned to review this manuscript.");
  if (assignment.isCompleted) return fail("A completed report cannot be recused.");
  if (assignment.invitationStatus === "DECLINED") {
    return fail("You already declined this review invitation.");
  }
  if (assignment.conflictDeclaredAt) return fail("You have already recused from this manuscript.");

  await prisma.$transaction(async (tx) => {
    await tx.reviewTask.update({
      where: { id: assignment.id },
      data: { conflictDeclaredAt: new Date(), conflictReason: reason },
    });
    await tx.manuscriptEvent.create({
      data: {
        manuscriptId,
        type: "REVIEW_RECUSAL_DECLARED",
        actorId: auth.user.id,
        note: "Assigned reviewer declared a conflict and was recused.",
      },
    });
  });

  const recipients = (await deskRecipients(manuscript.venueId)).filter(
    (recipientId) => recipientId !== auth.user.id,
  );
  await Promise.all(
    recipients.map((recipientId) =>
      notifyUserById({
        recipientId,
        actorId: auth.user.id,
        type: "manuscript-review-conflict",
        targetType: "editorialManuscript",
        targetId: manuscriptId,
        title: `Reviewer recused: ${manuscript.title}`,
        body: "An assigned reviewer declared a conflict of interest. Assign a replacement reviewer.",
      }),
    ),
  );

  revalidateManuscript(manuscriptId);
  return { success: true, message: "Conflict recorded. You are recused from this manuscript." };
}

/**
 * Recuse an editorial seat from one manuscript. This does not remove the
 * venue role; it only creates a durable per-manuscript prohibition that every
 * assignment, decision, and publication path checks server-side.
 */
export async function declareEditorialRecusalAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser();
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:editorial-recusal",
    key: auth.user.id,
    limit: 20,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  const reason = readFormValue(formData, "reason").trim();
  if (!manuscriptId) return fail("Choose a manuscript first.");
  if (reason.length < 10) return fail("Explain the conflict in at least 10 characters.");
  if (reason.length > MAX_REVIEW_CONFLICT_REASON) {
    return fail(`Keep the conflict explanation under ${MAX_REVIEW_CONFLICT_REASON} characters.`);
  }

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: { id: true, title: true, venueId: true },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");

  const actor = await actorFor(auth.user.id, manuscript.venueId);
  if (!canAssignReviewer(actor)) return fail("Only an editor of this venue can recuse from a manuscript.");

  const existing = await prisma.manuscriptRecusal.findUnique({
    where: { manuscriptId_userId: { manuscriptId, userId: auth.user.id } },
    select: { id: true },
  });
  if (existing) return fail("You have already recused from this manuscript.");

  await prisma.$transaction(async (tx) => {
    await tx.manuscriptRecusal.create({
      data: { manuscriptId, userId: auth.user.id, reason },
    });
    await tx.manuscriptEvent.create({
      data: {
        manuscriptId,
        type: "EDITORIAL_RECUSAL_DECLARED",
        actorId: auth.user.id,
        note: "An editorial seat declared a conflict and recused from this manuscript.",
      },
    });
  });

  const recipients = (await deskRecipients(manuscript.venueId)).filter(
    (recipientId) => recipientId !== auth.user.id,
  );
  await Promise.all(
    recipients.map((recipientId) =>
      notifyUserById({
        recipientId,
        actorId: auth.user.id,
        type: "manuscript-editorial-conflict",
        targetType: "editorialManuscript",
        targetId: manuscriptId,
        title: `Editor recused: ${manuscript.title}`,
        body: "An editorial seat declared a conflict. Another editor must handle this manuscript.",
      }),
    ),
  );

  revalidateManuscript(manuscriptId);
  return { success: true, message: "Conflict recorded. You are recused from this manuscript." };
}

/**
 * Record a reviewer's report.
 *
 * The report is stored on the reviewer's own `ReviewTask` row, and the timeline
 * event is written with no actor so the author's timeline never reveals who
 * reviewed the paper. Only the desk sees the name.
 */
export async function submitReviewReportAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser();
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:review-report",
    key: auth.user.id,
    limit: 20,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  if (!manuscriptId) return fail("Choose a manuscript first.");

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: {
      id: true,
      title: true,
      status: true,
      round: true,
      venueId: true,
      venue: { select: { name: true, emailSignature: true } },
    },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");

  if (!REPORTABLE_STATUSES.includes(manuscript.status)) {
    return fail(
      `${MANUSCRIPT_STATUS_LABELS[manuscript.status]} manuscripts are not accepting reports.`,
    );
  }

  const assignment = await prisma.reviewTask.findUnique({
    where: {
      manuscriptId_reviewerId_round: {
        manuscriptId,
        reviewerId: auth.user.id,
        round: manuscript.round,
      },
    },
    select: {
      id: true,
      isCompleted: true,
      conflictDeclaredAt: true,
      invitationStatus: true,
    },
  });
  if (!assignment) return fail("You are not assigned to review this manuscript.");
  if (assignment.conflictDeclaredAt) return fail("You are recused from this manuscript and cannot submit a report.");
  if (assignment.invitationStatus === "DECLINED") {
    return fail("You declined this review invitation and cannot submit a report.");
  }
  if (assignment.invitationStatus && assignment.invitationStatus !== "ACCEPTED") {
    return fail("Accept the review invitation before submitting a report.");
  }

  const score = Number(readFormValue(formData, "score"));
  if (
    !Number.isInteger(score) ||
    score < MIN_REVIEW_SCORE ||
    score > MAX_REVIEW_SCORE
  ) {
    return fail(
      `Give a whole-number score from ${MIN_REVIEW_SCORE} to ${MAX_REVIEW_SCORE}.`,
    );
  }

  const decision = readFormValue(formData, "decision") as ReviewDecision;
  if (!DECISIONS.includes(decision)) return fail("Choose a recommendation.");

  const body = readFormValue(formData, "comments");
  if (body.length < 40) {
    return fail("Write at least a short paragraph explaining the recommendation.");
  }
  if (body.length > MAX_REVIEW_COMMENTS) {
    return fail(`Keep the report under ${MAX_REVIEW_COMMENTS} characters.`);
  }

  try {
    await prisma.reviewTask.update({
      where: { id: assignment.id },
      data: {
        score,
        decision,
        // The stored shape is a list of anchored notes; a whole-report comment has
        // no page anchor, so the anchor fields are omitted rather than faked.
        inlineComments: [{ body }],
        isCompleted: true,
        completedAt: new Date(),
      },
    });

    await prisma.manuscriptEvent.create({
      data: {
        manuscriptId,
        // No actor: the author timeline must not identify the reviewer.
        type: "REVIEW_SUBMITTED",
        note: `A reviewer submitted a report recommending ${decision.replace(/_/g, " ").toLowerCase()}.`,
      },
    });
  } catch (error) {
    console.error("[submitReviewReportAction] database write failed:", error);
    return fail("Could not save your review report. Please try again.");
  }

  const recipients = (await deskRecipients(manuscript.venueId)).filter(
    (recipientId) => recipientId !== auth.user.id,
  );
  await Promise.all(
    recipients.map((recipientId) =>
      notifyUserById({
        recipientId,
        actorId: auth.user.id,
        type: "manuscript-review-completed",
        targetType: "editorialManuscript",
        targetId: manuscriptId,
        title: `A review landed: ${manuscript.title}`,
        body: `A reviewer recommended ${decision.replace(/_/g, " ").toLowerCase()} for this submission.`,
      }),
    ),
  );

  revalidateManuscript(manuscriptId);

  return {
    success: true,
    message: assignment.isCompleted
      ? "Report updated."
      : "Report submitted. Thank you.",
  };
}

/**
 * Record an editorial decision.
 *
 * Every edge comes from `MANUSCRIPT_TRANSITIONS`, the role check comes from
 * `STATUS_ACTOR_ROLES`, and the venue check from `isStatusAllowedForVenue`, so
 * this action cannot invent a path the state machine does not have.
 */
export async function decideManuscriptAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser();
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:decision",
    key: auth.user.id,
    limit: 40,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  if (!manuscriptId) return fail("Choose a manuscript first.");

  const toStatus = readFormValue(formData, "toStatus") as ManuscriptStatus;
  if (!toStatus) return fail("Choose a decision.");

  const note = readFormValue(formData, "note");
  if (note.length > MAX_DECISION_NOTE) {
    return fail(`Keep the decision letter under ${MAX_DECISION_NOTE} characters.`);
  }

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: {
      id: true,
      title: true,
      status: true,
      authorId: true,
      venueId: true,
      venue: { select: { name: true, type: true } },
    },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");

  if (manuscript.authorId === auth.user.id) {
    return fail("You cannot make an editorial decision on your own submission.");
  }

  // Publishing owns the citation locator, so it is not a decision.
  if (toStatus === "PUBLISHED") {
    return fail("Publish from the publication panel so the volume is recorded.");
  }

  if (!canTransition(manuscript.status, toStatus)) {
    const allowed = nextStatuses(manuscript.status)
      .filter((status) => status !== "PUBLISHED" && status !== "WITHDRAWN")
      .map((status) => MANUSCRIPT_STATUS_LABELS[status])
      .join(", ");
    return fail(
      `A ${MANUSCRIPT_STATUS_LABELS[manuscript.status].toLowerCase()} manuscript cannot become ${MANUSCRIPT_STATUS_LABELS[toStatus].toLowerCase()}. Available: ${allowed || "none"}.`,
    );
  }

  const actor = await actorFor(auth.user.id, manuscript.venueId);
  if (!canEditorSetStatus(actor, toStatus)) {
    return fail("Your editorial seat cannot record that decision.");
  }
  if (!isStatusAllowedForVenue(toStatus, manuscript.venue.type)) {
    return fail(
      `${MANUSCRIPT_STATUS_LABELS[toStatus]} is not available at a ${manuscript.venue.type.toLowerCase()}.`,
    );
  }

  const editorialRecusal = await prisma.manuscriptRecusal.findUnique({
    where: { manuscriptId_userId: { manuscriptId, userId: auth.user.id } },
    select: { id: true },
  });
  if (editorialRecusal) {
    return fail("You recused from this manuscript and cannot record its decision.");
  }

  const recusedAssignment = await prisma.reviewTask.findFirst({
    where: { manuscriptId, reviewerId: auth.user.id, conflictDeclaredAt: { not: null } },
    select: { id: true },
  });
  if (recusedAssignment) {
    return fail("You declared a conflict on this manuscript and cannot record its decision.");
  }

  if (toStatus === "DESK_REJECTED") {
    const reports = await prisma.reviewTask.count({
      where: { manuscriptId, isCompleted: true },
    });
    if (reports > 0) {
      return fail(
        "A manuscript with completed review reports cannot be desk rejected; record a peer-review rejection instead.",
      );
    }
  }

  const requiresReport =
    toStatus === "ACCEPTED_JOURNAL" ||
    toStatus === "ACCEPTED_PROCEDINGS" ||
    toStatus === "REJECTED";
  if (requiresReport) {
    const reports = await prisma.reviewTask.count({
      where: { manuscriptId, isCompleted: true },
    });
    if (reports === 0) {
      return fail(
        "Record at least one review report before accepting or rejecting. Use desk rejection for a paper that never reached review.",
      );
    }
  }

  if (
    (toStatus === "REJECTED" || toStatus === "DESK_REJECTED") &&
    note.length === 0
  ) {
    return fail("Add a decision letter so the author knows why.");
  }

  let updated = 0;
  try {
    await prisma.$transaction(async (tx) => {
      const result = await tx.manuscript.updateMany({
        where: { id: manuscriptId, status: manuscript.status },
        data: { status: toStatus },
      });
      updated = result.count;
      if (updated === 0) throw new DecisionConflict();

      await tx.manuscriptEvent.create({
        data: {
          manuscriptId,
          type: "STATUS_CHANGED",
          actorId: auth.user.id,
          fromStatus: manuscript.status,
          toStatus,
          note:
            note ||
            (toStatus === "UNDER_REVIEW"
              ? "Moved to peer review."
              : `Decision: ${MANUSCRIPT_STATUS_LABELS[toStatus]}.`),
        },
      });
    });
  } catch (error) {
    if (error instanceof DecisionConflict) {
      return fail("This manuscript changed in another session. Reload and retry.");
    }
    console.error("[decideManuscriptAction] database write failed:", error);
    return fail("Could not record the decision right now. Please try again.");
  }

  const isStatusNoticeOnly = toStatus === "UNDER_REVIEW";
  const isAcceptedNotice =
    toStatus === "ACCEPTED_JOURNAL" || toStatus === "ACCEPTED_PROCEDINGS";
  await notifyUserById({
    recipientId: manuscript.authorId,
    actorId: auth.user.id,
    type: isStatusNoticeOnly ? "manuscript-status-update" : "manuscript-decision",
    targetType: "manuscript",
    targetId: manuscriptId,
    title: isStatusNoticeOnly
      ? `Status update on ${manuscript.title}`
      : `Decision on ${manuscript.title}`,
    body: isStatusNoticeOnly
      ? `${manuscript.venue.name}: Moved to peer review.`
      : isAcceptedNotice
        ? `${manuscript.venue.name}: ${MANUSCRIPT_STATUS_LABELS[toStatus]}. Upload your final non-anonymous PDF and DOCX source on your submission page for publication.`
        : `${manuscript.venue.name}: ${MANUSCRIPT_STATUS_LABELS[toStatus]}.`,
  });

  revalidateManuscript(manuscriptId);

  return {
    success: true,
    message: `Recorded: ${MANUSCRIPT_STATUS_LABELS[toStatus]}.`,
  };
}

const MAX_EDITORIAL_NOTE = 2000;

/**
 * Records a private internal editorial note on a manuscript.
 * Strictly visible only to editorial seats at the venue and never shown to
 * authors or reviewers.
 */
export async function addEditorialNoteAction(
  _previous: ReviewActionResult,
  formData: FormData,
): Promise<ReviewActionResult> {
  const auth = await getActiveUser();
  if (auth.frozen) return fail(auth.message);

  const limit = await enforceRateLimit({
    namespace: "manuscript:editorial-note",
    key: auth.user.id,
    limit: 40,
    window: "1 h",
  });
  if (!limit.allowed) return { success: false, message: limit.error };

  const manuscriptId = readFormValue(formData, "manuscriptId");
  const note = readFormValue(formData, "note");
  if (!manuscriptId) return fail("Choose a manuscript first.");
  if (note.length < 3) return fail("Write a brief editorial note first.");
  if (note.length > MAX_EDITORIAL_NOTE) {
    return fail(`Keep the editorial note under ${MAX_EDITORIAL_NOTE} characters.`);
  }

  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: { id: true, venueId: true },
  });
  if (!manuscript) return fail("That manuscript no longer exists.");

  const actor = await actorFor(auth.user.id, manuscript.venueId);
  if (!canAssignReviewer(actor)) {
    return fail("Only editorial seats of this venue can add internal notes.");
  }

  await prisma.manuscriptEvent.create({
    data: {
      manuscriptId,
      type: "EDITORIAL_NOTE",
      actorId: auth.user.id,
      note,
    },
  });

  revalidateManuscript(manuscriptId);
  return { success: true, message: "Editorial note saved." };
}

class DecisionConflict extends Error {}
