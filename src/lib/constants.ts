export const MAX_ARTICLE_TITLE = 128;
export const MAX_ARTICLE_EXCERPT = 128;
export const MAX_ARTICLE_CONTENT = 8192;

export const MAX_PUBLICATION_TITLE = 128;
export const MAX_PUBLICATION_AUTHORS = 128;
export const MAX_PUBLICATION_JOURNAL = 64;
export const MAX_PUBLICATION_PUBLISHER = 128;
export const MAX_PUBLICATION_DOI = 32;
export const MAX_PUBLICATION_ISBN = 16;
export const MAX_PUBLICATION_URL = 128;
export const MAX_PUBLICATION_KEYWORDS = 256;
export const MAX_PUBLICATION_KEYWORD_LENGTH = 24;
export const MAX_PUBLICATION_KEYWORD_COUNT = 10;
export const MAX_PUBLICATION_DOMAIN = 32;
export const MAX_PUBLICATION_ABSTRACT = 512;
export const MAX_PUBLICATION_VOLUME = 4;
export const MAX_PUBLICATION_ISSUE = 4;
export const MAX_PUBLICATION_PAGES = 12;

export const MAX_POSITION_TITLE = 128;
export const MAX_POSITION_INSTITUTION = 128;
export const MAX_POSITION_DEPARTMENT = 128;
export const MAX_POSITION_SUBJECT = 128;
export const MAX_POSITION_SALARY = 128;
export const MAX_POSITION_DURATION = 128;
export const MAX_POSITION_LOCATION = 64;
export const MAX_POSITION_NOTIFICATION_LINK = 512;
export const MAX_POSITION_APPLY_LINK = 512;
export const MAX_POSITION_DESCRIPTION = 2048;

export const MAX_EVENT_TITLE = 128;
export const MAX_EVENT_PUBLISHER = 128;
export const MAX_EVENT_LOCATION = 128;
export const MAX_EVENT_NOTIFICATION_LINK = 512;
export const MAX_EVENT_APPLY_LINK = 512;
export const MAX_EVENT_DESCRIPTION = 2048;

export const MAX_HELP_POST_TITLE = 128;
export const MAX_HELP_POST_SUBJECT = 128;
export const MAX_HELP_POST_MESSAGE = 256;

export const MAX_JOURNAL_TITLE = 128;
export const MAX_JOURNAL_ISSN = 16;
export const MAX_JOURNAL_DESCRIPTION = 2048;
export const MAX_JOURNAL_PUBLISHER = 128;
export const MAX_JOURNAL_WEBSITE = 128;
export const MAX_JOURNAL_SUBJECT_AREA = 64;

export const MAX_EXAM_TITLE = 128;
export const MAX_EXAM_CATEGORY = 32;
export const MAX_EXAM_CONDUCTING_BODY = 32;
export const MAX_EXAM_SESSION = 32;
export const MAX_EXAM_DESCRIPTION = 2048;
export const MAX_EXAM_NOTIFICATION_LINK = 512;
export const MAX_EXAM_CHECK_OR_APPLY_LINK = 512;

export const MAX_SUPERVISOR_NAME = 128;
export const MAX_SUPERVISOR_UNIVERSITY = 128;
export const MAX_SUPERVISOR_DEPARTMENT = 128;
export const MAX_SUPERVISOR_ABOUT = 512;

export const MAX_RESEARCH_TOOL_NAME = 64;
export const MAX_RESEARCH_TOOL_DESCRIPTION = 2048;
export const MAX_RESEARCH_TOOL_WEBSITE = 128;
export const MAX_RESEARCH_TOOL_USE = 64;

export const MAX_NETNOKIT_URL = 256;
export const MAX_NETNOKIT_API_KEY = 128;
export const MAX_GROQ_API_KEY = 256;

export const MAX_RESEARCH_GRANT_TITLE = 128;
export const MAX_RESEARCH_GRANT_AMOUNT = 256;
export const MAX_COMPENSATION_VALUE_LENGTH = 12;
export const MAX_RESEARCH_GRANT_DESCRIPTION = 2048;
export const MAX_RESEARCH_GRANT_APPLY_LINK = 512;
export const MAX_RESEARCH_GRANT_INFO_LINK = 512;

export const MAX_COURSE_TITLE = 128;
export const MAX_COURSE_PROVIDER = 32;
export const MAX_COURSE_INSTRUCTOR = 128;
// Long enough for canonical course URLs; tracking-heavy affiliate links (e.g.
// Udemy's ~330-character share URLs) still need more than the old 128.
export const MAX_COURSE_URL = 512;
export const MAX_COURSE_DESCRIPTION = 2048;
export const MAX_QUESTION_STEM = 4096;

export const MAX_QUESTION_OPTION_TEXT = 400;

export const MAX_QUESTION_EXPLANATION = 8192;
export const MAX_QUESTION_TOPIC = 128;
export const MAX_CORRECTION_REASON = 1024;
export const MAX_CORRECTION_TEXT = 4096;

export const MAX_SURVEY_TITLE = 256;
export const MAX_SURVEY_DESCRIPTION = 2048;
export const MAX_SURVEY_QUESTION_TITLE = 256;
export const MAX_SURVEY_QUESTION_OPTION = 128;
export const MAX_SURVEY_ANSWER_SHORT = 256;
export const MAX_SURVEY_ANSWER_LONG = 2048;
export const MAX_SURVEY_CONSENT_TEXT = 2048;
export const MAX_SURVEY_BLOCKS = 10;
export const MAX_SURVEY_LINEAR_SCALE_VALUE = 10;

/**
 * Prefix for builder-local ids on entities that do not exist in the database
 * yet. The server uses it to tell "create this" apart from "the id you sent no
 * longer exists" (a stale/concurrent edit), and persists the key as
 * `clientKey` so a retried submit updates instead of duplicating.
 */
export const NEW_QUESTION_ID_PREFIX = "new_";

export const MAX_MATRIX_ROWS = 10;
export const MAX_MATRIX_COLUMNS = 10;

/**
 * Hard ceiling on the number of responses a single export may include.
 *
 * The export builds the ENTIRE workbook in memory before serialising it, so
 * cost is linear in responses and there is no streaming path. Measured on this
 * codebase: 5,000 responses is ~86MB of heap and ~385ms of exceljs work, which
 * extrapolates to roughly 1.7GB at 100,000. That is an out-of-memory crash on a
 * short-lived request, not a slow request — and because the endpoint had no
 * rate limit, any authenticated user could trigger it repeatedly on a shared
 * survey. See `docs/security-scale-checklist.md`.
 *
 * 10,000 is a deliberate ceiling rather than a comfortable one: it is generous
 * for an academic survey and still bounds the allocation to roughly 170MB. Above
 * it the endpoint REFUSES with a clear message rather than silently truncating,
 * because a truncated research dataset is worse than no download — the missing
 * rows are indistinguishable from real non-response.
 *
 * The scalable answer for a survey that outgrows this is an asynchronous export
 * (generate in a background job, e-mail a signed link), which is how the digest
 * pipeline already works. That is a larger change; this constant is the floor
 * that makes the current path safe in the meantime.
 */
export const MAX_SURVEY_EXPORT_RESPONSES = 100_000;

export const TEMPLATE_CONSENT_TEXT = `By participating in this survey, you consent to the collection and use of your responses for research purposes.

Purpose:
This survey is conducted as part of an academic research study. Your responses will help us understand [briefly describe the research topic].

Data Usage:
- Your responses will be used solely for research purposes
- Data may be published in aggregate form without identifying individuals
- Individual responses will not be shared with third parties

Risks and Benefits:
- There are no anticipated risks beyond those encountered in daily life
- Your participation contributes to academic knowledge in this field

Voluntary Participation:
Your participation is entirely voluntary. You may withdraw at any time without penalty by closing the survey.

Data Protection:
Your responses will be stored securely and handled in accordance with applicable data protection regulations.

Contact:
If you have any questions about this research, please contact the researcher at [contact information].`;

export const MAX_REJECTION_REASON = 64;
export const MAX_REPORT_DETAILS = 256;
export const MAX_APPEAL_REASON = 256;

// Structured appeal categories — single source of truth shared by the
// AppealButton UI and the `AppealReason` Prisma enum (schema.prisma).
// Keep the values in sync with the enum.
export const APPEAL_CATEGORIES = [
  {
    value: "MISTAKEN_MODERATION",
    label: "Mistaken Moderation",
    description: "I believe my content was moderated in error",
  },
  {
    value: "CONTEXT_MISSING",
    label: "Context Missing",
    description: "The moderation did not consider important context",
  },
  {
    value: "POLICY_CLARIFICATION",
    label: "Policy Clarification",
    description: "I believe my content does not violate the policy",
  },
  { value: "OTHER", label: "Other", description: "Something else" },
] as const;

export type AppealCategory = (typeof APPEAL_CATEGORIES)[number]["value"];

export const MAX_RECOMMENDATION_FEEDBACK = 512;

// Journal Reviews mirror the Recommendation architecture (rating + feedback +
// two sub-scores + anonymity) on top of a Journal.
export const MAX_JOURNAL_REVIEW_FEEDBACK = 512;

export const MAX_QUESTION_ANSWER = 4096;

export const MAX_ADMISSION_UNIVERSITY = 128;
export const MAX_ADMISSION_DEPARTMENT = 128;
export const MAX_ADMISSION_LOCATION = 64;
export const MAX_ADMISSION_DESCRIPTION = 2048;
export const MAX_ADMISSION_NOTIFICATION_LINK = 512;
export const MAX_ADMISSION_APPLY_LINK = 512;

export const MAX_PROFILE_NAME = 24;
export const MIN_PROFILE_NAME = 3;
export const MAX_PROFILE_HANDLE = 16;
export const MAX_PROFILE_BIO = 512;
export const MAX_PROFILE_URL = 128;
export const MAX_PROFILE_INTERESTS = 256;
export const MAX_PROFILE_INTEREST_LENGTH = 24;
export const MAX_PROFILE_INTEREST_COUNT = 10;

export const MAX_CONTACT_NAME = 32;
export const MAX_CONTACT_EMAIL = 64;
export const MAX_CONTACT_SUBJECT = 64;
export const MAX_CONTACT_MESSAGE = 512;

export const MAX_INVITE_NAME = 32;
export const MAX_INVITE_EMAIL = 64;
export const MAX_INVITE_MESSAGE = 512;

// Admin outreach contact list (see src/app/actions/outreach.ts). Kept here so
// the form, the server schema, the edit modal, and the CSV/XLSX importer share
// one limit. The importer truncates free-text fields to these bounds, and the
// email cap matches the RFC 5321 address length so a long address is flagged
// instead of truncated into a different recipient.
export const MAX_OUTREACH_NAME = 32;
export const MAX_OUTREACH_EMAIL = 64;
export const MAX_OUTREACH_INSTITUTION = 128;
export const MAX_OUTREACH_ROLE = 64;
export const MAX_OUTREACH_SOURCE = 32;
export const MAX_OUTREACH_NOTES = 512;
// Most contacts one batch send may email. Matches the admin table page size so
// "select all" is always a valid batch.
export const MAX_OUTREACH_BATCH_SIZE = 10;

// Importer bounds shared by the upload modal and the server action. 4 MB sits
// comfortably under the 6 MB Server Action body limit.
// 8192 fits the current 4 MB file / 6 MB Server Action envelope
// for normal contact exports while leaving room for validation and duplicate
// checks on the server. Larger files should still be split for a responsive
// preview and shorter update transactions.
export const MAX_OUTREACH_IMPORT_ROWS = 8192;
export const MAX_OUTREACH_IMPORT_FILE_BYTES = 6 * 1024 * 1024;

export const MAX_AUTH_EMAIL = 32;
export const MAX_AUTH_PASSWORD = 16;
export const ACCOUNT_RECOVERY_DAYS = 30;
export const MAX_INSTITUTION_NAME = 128;
export const MAX_INSTITUTION_REQUEST_EMAIL = 32;
export const MAX_INSTITUTION_WEBSITE = 128;
export const MAX_INSTITUTION_REQUEST_DETAILS = 512;
export const MAX_INSTITUTION_VERIFICATION_EMAIL = 32;

export const MAX_CONTRIBUTION_TITLE = 128;
export const MAX_CONTRIBUTION_UPI_ID = 64;
export const MAX_CONTRIBUTION_MESSAGE = 512;

export const MAX_SOCIAL_POST_CONTENT = 512;

export const MAX_MESSAGE_BODY = 512;

export const MAX_COMMENT_BODY = 256;

// Shallow page size for lazy comment/reply pagination (see fetchParentComments /
// fetchReplies in src/app/actions/comments.ts). Lives here because "use server"
// files may only export async functions.
export const COMMENT_PAGE_SIZE = 5;

// Rows per page in the admin panel tables (feeds, comments, users).
export const ADMIN_PAGE_SIZE = 10;
export const REVIEW_PAGE_SIZE = 10

// Map ReportModule values to the contentType keys expected by moderateContent
// and the admin content fetchers. Shared between client and server code so
// it lives in a plain module (not a "use server" file).
export const MODULE_TO_CONTENT_TYPE: Record<string, string> = {
  SOCIAL_FEED: "feed",
  ARTICLE_PAGE: "blog",
  JOURNAL: "journal",
  RESEARCH_TOOL: "researchTool",
  RESEARCH_GRANT: "researchGrant",
  COURSE: "course",
  EXAM: "exam",
  EXAM_QUESTION: "examQuestion",
  EXAM_QUESTION_ANSWER: "examQuestionAnswer",
  RESULT: "exam",
  CONTRIBUTION: "contribution",
  HELP_POST: "help",
  CALL_FOR_PAPER: "callForPaper",
  ADMISSION: "admission",
  ACADEMIC_POSITION: "academicPosition",
  SUPERVISOR: "supervisor",
  RECOMMENDATION: "recommendation",
  JOURNAL_REVIEW: "journalReview",
  RESEARCH_SURVEY: "survey",
  SCHOLAR_PROFILE: "SCHOLAR_PROFILE",
  SOCIAL_COMMENT: "socialComment",
  ARTICLE_COMMENT: "articleComment",
  HELP_COMMENT: "helpComment",
  CONTRIBUTION_COMMENT: "contributionComment",
  RESEARCH_TOOL_COMMENT: "researchToolComment",
  RESEARCH_GRANT_COMMENT: "researchGrantComment",
  COURSE_COMMENT: "courseComment",
  JOURNAL_COMMENT: "journalComment",
  EXAM_COMMENT: "examComment",
  EXAM_QUESTION_COMMENT: "examQuestionComment",
  RESULT_COMMENT: "examComment",
  SURVEY_COMMENT: "surveyComment",
  CALL_FOR_PAPER_COMMENT: "callForPaperComment",
  ADMISSION_COMMENT: "admissionComment",
  ACADEMIC_POSITION_COMMENT: "academicPositionComment",
  SUPERVISOR_COMMENT: "supervisorComment",
  RECOMMENDATION_COMMENT: "recommendationComment",
  JOURNAL_REVIEW_COMMENT: "journalReviewComment",
};
