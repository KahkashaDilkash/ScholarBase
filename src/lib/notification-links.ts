import type { Notification } from "@prisma/client";

import { examHref } from "@/lib/exams/routes";

/**
 * Everything we know about a notification target, in ONE registry.
 *
 * This file used to hold three parallel records keyed on the same target-type
 * strings — `targetLinks`, `moduleLabels` and `targetTypeAliases` — and making a
 * vote notification say what was voted on then needed a fourth (a singular
 * "noun") for its copy. Each addition was another list to keep in step, and a
 * target could be linkable but unlabelled (supervisor, profile) or labelled but
 * with no copy. One entry per target, three fields, no parallel maps.
 *
 * `targetTypeAliases` is the one map that stays separate, because its job is
 * different: it folds every spelling a stored `targetType` may use onto a
 * canonical key. It is typed against the registry's keys, so an alias pointing
 * at a target that does not exist is a compile error rather than a dead link
 * found in production.
 */
type TargetDef = {
  /** Where the target lives, given the id stored on the notification. */
  link: (targetId: string) => string | null;
  /** Section heading: the admin reports table and the digest email group on it. */
  label: string;
  /** Singular noun for notification copy: "upvoted your <noun>". */
  noun: string;
};

/**
 * Reviews and recommendations are nested under a parent (a journal, a
 * supervisor), so their notification target id is the composite
 * `parentId/childId`. They have no page of their own, so the link resolves to
 * the parent's section anchor; a bare child id still resolves to nothing.
 */
const nested = (build: (parentId: string, childId: string) => string) =>
  (targetId: string) => {
    const [parentId, childId] = targetId.split("/");
    return parentId && childId ? build(parentId, childId) : null;
  };

const TARGETS = {
  article: { link: (t: string) => `/blogs/${t}`, label: "Research Blogs", noun: "blog post" },
  post: { link: (t: string) => `/feed/${t}`, label: "Research Feed", noun: "feed post" },
  socialPost: { link: (t: string) => `/feed/${t}`, label: "Research Feed", noun: "feed post" },
  callForPaper: { link: (t: string) => `/call-for-papers/${t}`, label: "Call for Papers", noun: "call for papers" },
  academicPosition: { link: (t: string) => `/academic-positions/${t}`, label: "Academic Positions", noun: "academic position" },
  admission: { link: (t: string) => `/admissions/${t}`, label: "Admissions", noun: "admission" },
  recommendation: {
    link: nested((p) => `/supervisor/${p}`),
    label: "Supervisor recommendation",
    noun: "recommendation",
  },
  journalReview: {
    link: nested((p) => `/journal-finder/${p}`),
    label: "Journal review",
    noun: "journal review",
  },
  help: { link: (t: string) => `/help/${t}`, label: "Help", noun: "help post" },
  journal: { link: (t: string) => `/journal-finder/${t}`, label: "Journals", noun: "journal" },
  researchTool: { link: (t: string) => `/research-tools/${t}`, label: "Research Tools", noun: "research tool" },
  researchGrant: { link: (t: string) => `/grants/${t}`, label: "Research Grants", noun: "research grant" },
  course: { link: (t: string) => `/courses/${t}`, label: "Research Courses", noun: "course" },
  exam: { link: (t: string) => examHref(t), label: "Exam Updates", noun: "exam update" },
  examQuestion: { link: (t: string) => `/learn/questions/${t}`, label: "Question Bank", noun: "practice question" },
  examQuestionAnswer: {
    link: nested((qSlug, answerId) => `/learn/questions/${qSlug}#answer-${answerId}`),
    label: "Question Answer",
    noun: "answer",
  },
  contribution: { link: (t: string) => `/contributions/${t}`, label: "Contributions", noun: "contribution" },
  publication: { link: (t: string) => `/publications/${t}`, label: "Publications", noun: "publication" },
  survey: { link: (t: string) => `/surveys/${t}`, label: "Research Survey", noun: "survey" },
  supervisor: { link: (t: string) => `/supervisor/${t}`, label: "Supervisor", noun: "supervisor" },
  // Scholar profile — used by admin moderation notifications so a frozen,
  // deleted or recovered user lands on their own profile page.
  profile: { link: (t: string) => `/scholars/${t}`, label: "Scholar", noun: "scholar" },
  // Manuscript workflow notices for authors land on the submission itself,
  // which shows the status timeline and, once published, the public article.
  manuscript: {
    link: (t: string) => `/workspace/submissions/${t}`,
    label: "Submissions",
    noun: "submission",
  },
  // Editor-facing manuscript notices (a new submission, an accepted transfer)
  // land on the desk, where the editor actually has a list to act on.
  editorial: {
    link: () => `/workspace/editorial`,
    label: "Editorial",
    noun: "submission",
  },
  // One paper's review workspace. Editors and its assigned reviewers only.
  editorialManuscript: {
    link: (t: string) => `/workspace/editorial/manuscripts/${t}`,
    label: "Editorial",
    noun: "submission",
  },
  // A private group conversation. The invite itself lands on the inbox (the
  // invitee is not a member yet, so the thread URL would 404); every other
  // conversation notice opens the thread.
  conversation: { link: (t: string) => `/messages/${t}`, label: "Messages", noun: "group" },
} satisfies Record<string, TargetDef>;

type CanonicalTarget = keyof typeof TARGETS;

/** Registry lookup by canonical key. */
function targetFor(key: string): TargetDef | undefined {
  return (TARGETS as Record<string, TargetDef>)[key];
}

/** Every spelling a stored `targetType` may use, folded onto a registry key. */
const targetTypeAliases: Record<string, CanonicalTarget> = {
  article: "article",
  post: "post",
  socialpost: "socialPost",
  callforpaper: "callForPaper",
  event: "callForPaper",
  researchevent: "callForPaper",
  vacancy: "academicPosition",
  jobvacancy: "academicPosition",
  academicposition: "academicPosition",
  admission: "admission",
  phdadmission: "admission",
  recommendation: "recommendation",
  journalreview: "journalReview",
  help: "help",
  helppost: "help",
  journal: "journal",
  researchtool: "researchTool",
  researchgrant: "researchGrant",
  course: "course",
  exam: "exam",
  examquestion: "examQuestion",
  examquestionanswer: "examQuestionAnswer",
  result: "exam",
  contribution: "contribution",
  publication: "publication",
  survey: "survey",
  researchsurvey: "survey",
  supervisor: "supervisor",
  profile: "profile",
  manuscript: "manuscript",
  editorial: "editorial",
  editorialmanuscript: "editorialManuscript",
  conversation: "conversation",
  group: "conversation",
};

function normalizeTargetType(targetType: string) {
  return targetTypeAliases[targetType.toLowerCase()] ?? targetType;
}

export function getNotificationLink(notification: Notification) {
  if (!notification.targetType || !notification.targetId) {
    return null;
  }

  const target = targetFor(normalizeTargetType(notification.targetType));
  const [routeTargetId, commentId] = notification.targetId.split("::comment::");
  const pathFor = (targetId: string) => target?.link(targetId) ?? null;
  const discussionPath = () => {
    const basePath = pathFor(routeTargetId);
    if (!basePath) return null;
    // Targets that already resolve to a parent section anchor (a review or a
    // recommendation, which have no page of their own) have no discussion to
    // jump to; keep the single valid fragment instead of appending a second.
    if (basePath.includes("#")) return basePath;
    return commentId
      ? `${basePath}#comment-${encodeURIComponent(commentId)}`
      : `${basePath}#comments`;
  };

  switch (notification.type) {
    case "follow":
    case "NEW_FOLLOWER":
      return `/scholars/${notification.actorId}`;
    case "post-mention":
      // Post mention: link directly to the post (not comments)
      return pathFor(notification.targetId);
    case "mention":
      return discussionPath();
    case "NEW_COMMENT":
    case "NEW_REPLY":
      return discussionPath();
    case "message-received":
      return `/messages/${notification.targetId}`;
    case "group-invite":
      // The invitee is not a participant yet, so the thread itself is not
      // readable. The inbox surfaces the pending invite card.
      return `/messages`;
    default:
      return pathFor(notification.targetId);
  }
}

/**
 * Section heading for a target, e.g. "Journals" or "Journal review".
 *
 * Deliberately NOT normalized: the admin reports table passes a report's coarse
 * `contentType` ("POST" / "COMMENT"), which has no registry entry and must keep
 * rendering verbatim instead of silently resolving to some other section.
 */
export function getModuleLabel(targetType: string): string {
  return targetFor(targetType)?.label ?? targetType;
}

/**
 * Singular noun for notification copy, e.g. "upvoted your journal review".
 *
 * `label` is deliberately not reused here — it is a section heading ("Journals",
 * "Admissions"), which would read "upvoted your journals". An unknown or
 * missing target type falls back to "post", the wording this copy used before
 * it was module-aware.
 */
export function getModuleNoun(targetType?: string | null): string {
  if (!targetType) return "post";
  return targetFor(normalizeTargetType(targetType))?.noun ?? "post";
}
