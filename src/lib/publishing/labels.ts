import type {
  EditorialRoleTitle,
  ManuscriptEventType,
  ManuscriptStatus,
  ReviewDecision,
  ReviewModel,
} from "@prisma/client";

/**
 * Human labels for publishing enums.
 *
 * The database enums are the single source of truth; these maps only decide
 * copy, so a new status is a type error here until it is labelled.
 */
export const MANUSCRIPT_STATUS_LABELS: Record<ManuscriptStatus, string> = {
  SUBMITTED: "Submitted",
  DESK_REJECTED: "Desk rejected",
  UNDER_REVIEW: "Under review",
  REVISION_REQUIRED: "Revision required",
  ACCEPTED_PROCEDINGS: "Accepted to proceedings",
  ACCEPTED_JOURNAL: "Accepted",
  PUBLISHED: "Published",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

export type StatusTone = "neutral" | "progress" | "success" | "warning" | "danger";

export function manuscriptStatusTone(status: ManuscriptStatus): StatusTone {
  switch (status) {
    case "SUBMITTED":
      return "progress";
    case "UNDER_REVIEW":
      return "progress";
    case "REVISION_REQUIRED":
      return "warning";
    case "ACCEPTED_PROCEDINGS":
    case "ACCEPTED_JOURNAL":
    case "PUBLISHED":
      return "success";
    case "DESK_REJECTED":
    case "REJECTED":
      return "danger";
    case "WITHDRAWN":
    default:
      return "neutral";
  }
}

export const EDITORIAL_ROLE_LABELS: Record<EditorialRoleTitle, string> = {
  EDITOR_IN_CHIEF: "Editor-in-Chief",
  TRACK_CHAIR: "Track Chair",
  ASSOC_EDITOR: "Associate Editor",
};

/** Reviewer recommendations, as shown to the desk and to the reviewer. */
export const REVIEW_DECISION_LABELS: Record<ReviewDecision, string> = {
  ACCEPT: "Accept",
  MINOR_REVISION: "Minor revision",
  MAJOR_REVISION: "Major revision",
  REJECT: "Reject",
};

export const REVIEW_MODEL_LABELS: Record<ReviewModel, string> = {
  DOUBLE_BLIND: "Double-blind",
  SINGLE_BLIND: "Single-blind",
  OPEN: "Open review",
};

export const REVIEW_MODEL_DESCRIPTIONS: Record<ReviewModel, string> = {
  DOUBLE_BLIND: "Authors and reviewers are kept anonymous to one another during review.",
  SINGLE_BLIND: "Reviewers are anonymous to authors; author identities are shown once a reviewer accepts.",
  OPEN: "Author identities are visible after acceptance and review reports are transparent to the desk.",
};

/**
 * Timeline labels for the append-only manuscript event log.
 *
 * The author-facing detail page renders one row per event; a status change is
 * the only type whose label comes from the status map, so the rest live here.
 */
export const MANUSCRIPT_EVENT_LABELS: Record<ManuscriptEventType, string> = {
  SUBMITTED: "Submitted",
  STATUS_CHANGED: "Status changed",
  REVIEW_ASSIGNED: "Reviewer assigned",
  REVIEW_INVITATION_ACCEPTED: "Reviewer accepted invitation",
  REVIEW_INVITATION_DECLINED: "Reviewer declined invitation",
  REVIEW_SUBMITTED: "Review submitted",
  REVISION_UPLOADED: "Revision uploaded",
  REVIEW_RECUSAL_DECLARED: "Reviewer recused",
  EDITORIAL_RECUSAL_DECLARED: "Editor recused",
  PUBLICATION_NOTICE_ADDED: "Publication notice added",
  EDITORIAL_NOTE: "Internal editorial note",
  PRODUCTION_UPLOADED: "Production package uploaded",
  PROOF_APPROVED: "Author proof approved",
  TRANSFER_INVITED: "Extended-version invitation",
  TRANSFER_DECLINED: "Invitation declined",
  TRANSFERRED: "Extended version submitted",
  PUBLISHED: "Published",
  WITHDRAWN: "Withdrawn",
};

/** Readable display label for uploaded manuscript files across UI lists. */
export function formatManuscriptFileKind(kind: string): string {
  switch (kind) {
    case "MANUSCRIPT":
      return "Manuscript PDF";
    case "CAMERA_READY":
      return "Final PDF (camera-ready)";
    case "PRODUCTION_SOURCE":
      return "DOCX production source";
    default:
      return kind;
  }
}
