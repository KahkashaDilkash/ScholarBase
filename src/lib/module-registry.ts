/**
 * Shared metadata for profile content sections.
 *
 * The Prisma models still need separate queries because their selected fields
 * are not identical, but the section-to-model mapping belongs in one place.
 */
export const PROFILE_SECTION_CONFIG = {
  articles: { model: "article", bookmarkModel: "articleBookmark", bookmarkParent: "article" },
  socialPosts: { model: "socialPost", bookmarkModel: "socialPostBookmark", bookmarkParent: "socialPost" },
  academicPositions: { model: "academicPosition", bookmarkModel: "academicPositionBookmark", bookmarkParent: "academicPosition" },
  admissions: { model: "admission", bookmarkModel: "admissionBookmark", bookmarkParent: "admission" },
  callForPapers: { model: "callForPaper", bookmarkModel: "callForPaperBookmark", bookmarkParent: "callForPaper" },
  helpPosts: { model: "helpPost", bookmarkModel: "helpPostBookmark", bookmarkParent: "helpPost" },
  journals: { model: "journal", bookmarkModel: "journalBookmark", bookmarkParent: "journal" },
  researchTools: { model: "researchTool", bookmarkModel: "researchToolBookmark", bookmarkParent: "researchTool" },
  recommendations: { model: "recommendation", bookmarkModel: "recommendationBookmark", bookmarkParent: "recommendation" },
  journalReviews: { model: "journalReview", bookmarkModel: "journalReviewBookmark", bookmarkParent: "journalReview" },
  supervisors: { model: "supervisor", bookmarkModel: "supervisorBookmark", bookmarkParent: "supervisor" },
  exams: { model: "exam", bookmarkModel: "examBookmark", bookmarkParent: "exam" },
  examQuestions: { model: "examQuestion", bookmarkModel: "examQuestionBookmark", bookmarkParent: "question" },
  contributionPosts: { model: "contribution", bookmarkModel: "contributionBookmark", bookmarkParent: "contribution" },
  surveys: { model: "researchSurvey", bookmarkModel: "surveyBookmark", bookmarkParent: "researchSurvey" },
  researchGrants: { model: "researchGrant", bookmarkModel: "researchGrantBookmark", bookmarkParent: "researchGrant" },
  courses: { model: "course", bookmarkModel: "courseBookmark", bookmarkParent: "course" },
} as const;

export type ProfileSection = keyof typeof PROFILE_SECTION_CONFIG;

/**
 * Sections the scholar profile's Content tab does not list.
 *
 * Recommendations and journal reviews are parent-scoped: they belong to the
 * supervisor or journal they were written about, so the author's own profile
 * feed no longer repeats them. The Bookmarks tab still shows a scholar the rows
 * they saved, which is why the keys stay in the registry above.
 */
export const PROFILE_CONTENT_EXCLUDED_SECTIONS: ReadonlySet<ProfileSection> =
  new Set<ProfileSection>(["recommendations", "journalReviews"]);

/** Allowlisted parent tables used by maintenance jobs. */
export const CONTENT_TABLES = [
  "Article",
  "SocialPost",
  "HelpPost",
  "Contribution",
  "Publication",
  "ResearchTool",
  "ResearchGrant",
  "Course",
  "Journal",
  "Exam",
  "ExamQuestion",
  "ExamQuestionAnswer",
  "ResearchSurvey",
  "CallForPaper",
  "Admission",
  "AcademicPosition",
  "Recommendation",
  "JournalReview",
] as const;
