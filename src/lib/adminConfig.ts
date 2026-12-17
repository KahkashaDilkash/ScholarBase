import { EXAMS_BASE_PATH } from "@/lib/exams/routes";

/** Posts vs Comments vs Recommendations vs Journal Reviews sub-view toggle used across the admin content tables. */
export type ContentView = "posts" | "comments" | "recommendations" | "journalReviews";

export interface AdminSection {
  id: string;
  title: string;
  href: string;
}

/** Sidebar + stats-card sections. Ordered by precedence; "appeals" and
 *  "users" have no public route (they're admin-only). */
export const ADMIN_SECTIONS: AdminSection[] = [
  { id: "institutionDomains", title: "Institution Domains", href: "#" },
  { id: "invites", title: "Email Outreach", href: "#" },
  { id: "appeals", title: "Appeals", href: "#" },
  { id: "reports", title: "Reports", href: "/admin/reports" },
  { id: "feed", title: "Research Feed", href: "/feed" },
  { id: "blog", title: "Research Blogs", href: "/blogs" },
  { id: "journals", title: "Journals", href: "/journal-finder" },
  { id: "researchTools", title: "Research Tools", href: "/research-tools" },
  { id: "researchGrants", title: "Research Grants", href: "/grants" },
  { id: "courses", title: "Research Courses", href: "/courses" },
  { id: "admissions", title: "Admissions", href: "/admissions" },
  { id: "events", title: "Call for Papers", href: "/call-for-papers" },
  { id: "academicPositions", title: "Academic Positions", href: "/academic-positions" },
  { id: "help", title: "Scholar Suggest", href: "/help" },
  { id: "exams", title: "Exam Updates", href: EXAMS_BASE_PATH },
  { id: "examQuestions", title: "Question Bank", href: "/learn?tab=questions" },
  { id: "contributions", title: "Contributions", href: "/contributions" },
  { id: "supervisors", title: "Supervisor Suggest", href: "/supervisor" },
  { id: "surveys", title: "Research Survey", href: "/surveys" },
  { id: "shield", title: "Scholar Shield", href: "/shield" },
  { id: "synth", title: "Scholar Synth", href: "/synth" },
  { id: "netnokit", title: "NetnoKit", href: "/research-tools/netnography-exporter" },
  { id: "users", title: "Users", href: "#" },
];

// Section id -> contentType key expected by toggleContentFreeze /
// moderateContent (reports.ts). These are internal content-type keys; they
// are intentionally independent from the public route names.
export const SECTION_CONTENT_TYPES: Record<string, string> = {
  feed: "feed",
  blog: "blog",
  reports: "MESSAGES",
  journals: "journal",
  journalReviews: "journalReview",
  researchTools: "researchTool",
  researchGrants: "researchGrant",
  courses: "course",
  admissions: "admission",
  events: "callForPaper",
  academicPositions: "academicPosition",
  help: "help",
  exams: "exam",
  examQuestions: "examQuestion",
  contributions: "contribution",
  supervisors: "supervisor",
  recommendations: "recommendation",
  surveys: "survey",
  users: "SCHOLAR_PROFILE",
};
