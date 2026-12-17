import type { Metadata } from "next";

export const SITE_NAME = "ScholarBase";
export const SITE_URL = "https://scholarbase.app";
export const DEFAULT_SEO_IMAGE = "/og-image.png";

/**
 * The `<link rel="icon">` set, in one place.
 *
 * Every entry must be square, opaque, and declare its real pixel size: Google
 * reads `sizes` when it picks the favicon shown in Search results and in the
 * "About this source" panel, and a mismatch (declaring 48x48 for a 192x192 PNG)
 * makes it fall back to a smaller or letterboxed image.
 *
 * `sizes` is deliberately kept exact rather than aspirational; `test/pwa-assets`
 * reads the PNG/ICO headers and fails when the two disagree.
 */
export const SITE_ICONS = {
    icon: [
        // Google looks for /favicon.ico first. The file carries 16, 32 and 48 px.
        { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
        // Scalable, so it stays sharp at any tab size.
        { url: "/favicon.svg", type: "image/svg+xml" },
        // 192 is a multiple of 48, which is the size Google's favicon spec wants.
        { url: "/icon.png", sizes: "192x192", type: "image/png" },
    ],
    // iOS ignores the manifest and will not letterbox this one.
    apple: [
        { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
} satisfies Metadata["icons"];

export const formatPageTitle = (title: string): string => {
    const clean = title.trim();
    if (!clean) return SITE_NAME;

    let normalized = clean.replace(new RegExp(`\\s*\\|\\s*${SITE_NAME}$`, "i"), "").trim();
    // Strip a leading brand prefix too, so brand-first titles never get double-branded.
    normalized = normalized.replace(new RegExp(`^${SITE_NAME}\\s*\\|\\s*`, "i"), "").trim();
    if (!normalized) return SITE_NAME;

    return `${normalized} | ${SITE_NAME}`;
};

export const SEO_SITE = {
    name: SITE_NAME,
    url: SITE_URL,
    defaultImage: DEFAULT_SEO_IMAGE,
    imageAlt: `${SITE_NAME} - Academic community for scholars and researchers`,
    category: "Education",
    description:
        "Share research, run PRISMA 2020 systematic literature reviews in Scholar Synth, prepare for UGC-NET, SET & BET in the Learning Zone, and discover journals, PhD supervisors, admissions, grants, and academic opportunities.",
    keywords: [
        "academic community",
        "research platform",
        "scholar network",
        "systematic literature review",
        "PRISMA 2020",
        "Scholar Synth",
        "UGC NET preparation",
        "CBT mock test",
        "journal finder",
        "AI writing detector",
        "phd supervisors",
        "phd admissions",
        "research degree admissions",
        "academic positions",
        "postdoctoral positions",
        "call for papers",
        "academic jobs",
        "research publications",
        "research grants",
        "research surveys",
        "scholars",
        "university",
    ],
    openGraphDescription:
        "Connect with scholars, run systematic literature reviews in Scholar Synth, prep for exams in the Learning Zone, and discover journals, supervisors, and academic opportunities.",
    twitterDescription:
        "A free academic platform with Scholar Synth literature reviews, Learning Zone exam prep, Scholar Shield AI detection, journals, supervisors, and research opportunities.",
    title: {
        default: "Research Community Platform | ScholarBase",
        template: "%s | ScholarBase",
    },
    twitterTitle: "ScholarBase | Academic community",
    authors: [{ name: "ScholarBase Community" }],
};

export const SEO_PAGES = {
    home: {
        title: "Research Community Platform | ScholarBase",
        description:
            "Join ScholarBase to run PRISMA 2020 systematic reviews in Scholar Synth, prepare for UGC-NET, SET & BET in the Learning Zone, and discover journals, supervisors, admissions, and opportunities — plus on-device AI detection with Scholar Shield.",
        path: "/",
    },
    login: {
        title: "Sign in | ScholarBase",
        description: "Sign in to ScholarBase to join discussions, discover opportunities, and manage your research profile.",
        path: "/login",
    },
    requestInstitution: {
        title: "Request institution access | ScholarBase",
        description: "Request institution access on ScholarBase to verify your academic affiliation and unlock institutional features.",
        path: "/request-institution",
    },
    newMessage: {
        title: "New message | ScholarBase",
        description: "Send a new message to a scholar or collaborator on ScholarBase and keep your academic network connected.",
        path: "/messages/new",
    },
    about: {
        title: "About | ScholarBase",
        description:
            "Learn about ScholarBase, a free community platform for researchers — with Scholar Synth literature reviews, Learning Zone exam prep, Scholar Shield AI detection, and academic discovery.",
        path: "/about",
        keywords: [
            "about ScholarBase",
            "academic networking platform",
            "research community",
            "academic platform",
            "scholars and researchers",
        ],
    },
    blog: {
        title: "Research Blogs | ScholarBase",
        description:
            "Read essays, research reflections, and academic insights from the ScholarBase community.",
        path: "/blogs",
        section: "Research Blogs",
    },
    careers: {
        title: "Careers | ScholarBase",
        description:
            "Explore opportunities to help grow ScholarBase and contribute to a research-driven academic community.",
        path: "/careers",
        keywords: [
            "ScholarBase careers",
            "volunteer growth marketing",
            "software testing internship",
            "QA training for beginners",
            "early career opportunity",
            "research curation",
            "academic content curator",
        ],
    },
    feed: {
        title: "Research Feed | ScholarBase",
        description:
            "Share research updates, find co-authors, and join academic discussions with scholars on ScholarBase.",
        path: "/feed",
        section: "Research Feed",
    },
    surveys: {
        title: "Research Survey | ScholarBase",
        description:
            "Create or participate in academic surveys designed for scholars, students, and research communities.",
        path: "/surveys",
        section: "Research Survey",
    },
    exams: {
        title: "Exam Updates | ScholarBase",
        description:
            "Track exam notifications, admit cards, city intimations, answer keys, cut-offs, counselling, and results shared by the ScholarBase community.",
        path: "/exams",
        section: "Exam Updates",
    },
    researchTools: {
        title: "Research Tools | ScholarBase",
        description:
            "Discover software, workflows, and digital tools for academic research and scholarly work.",
        path: "/research-tools",
        section: "Research Tools",
    },
    netnokit: {
        title: "NetnoKit — Netnography Comment Exporter | ScholarBase",
        description:
            "Export YouTube and Instagram comments as CSV or Excel for netnographic research.",
        path: "/research-tools/netnography-exporter",
        section: "Research Tools",
    },
    shield: {
        title: "Scholar Shield AI Detector | ScholarBase",
        description:
            "Check AI writing risk locally in your browser and restructure flagged academic prose.",
        path: "/shield",
        section: "Scholar Shield",
    },
    synth: {
        title: "Scholar Synth — PRISMA 2020 Literature Review & Journal Tagger | ScholarBase",
        description:
            "Free PRISMA 2020 systematic literature review workspace with ABDC, Scopus Q1, and WoS filtering, RIS/BibTeX tier tagging, blind screening, and grounded extraction.",
        path: "/synth",
        section: "Scholar Synth",
    },
    scholars: {
        title: "Scholars | ScholarBase",
        description:
            "Explore scholars by expertise, reputation, and research interests on the ScholarBase network.",
        path: "/scholars",
        section: "Scholars",
    },
    contributions: {
        title: "Contributions | ScholarBase",
        description:
            "Support ScholarBase and help sustain the research community, infrastructure, and platform growth.",
        path: "/contributions",
        section: "Contributions",
    },
    help: {
        title: "Help & Feedback | ScholarBase",
        description:
            "Share feedback, report issues, or ask for help from the ScholarBase community.",
        path: "/help",
        section: "Help & Support",
    },
    admissions: {
        title: "Admissions | ScholarBase",
        description:
            "Discover PhD, MS/MSc by Research, and other research-degree admissions, funding opportunities, and intake information from the academic community.",
        path: "/admissions",
        section: "Admissions",
    },
    academicPositions: {
        title: "Academic Positions | ScholarBase",
        description:
            "Find postdoctoral positions, research assistants, faculty openings, PhD researcher roles, and other academic appointments.",
        path: "/academic-positions",
        section: "Academic Positions",
    },
    callForPapers: {
        title: "Call for Papers | ScholarBase",
        description:
            "Discover conferences, workshops, calls for papers, and academic events from around the world.",
        path: "/call-for-papers",
        section: "Call for Papers",
    },
    journals: {
        title: "Journal Finder | ScholarBase",
        description:
            "Find journals that may fit your paper. Match an abstract to journal scopes and subject areas, then compare verified journal information.",
        path: "/journal-finder",
        section: "Journal Finder",
    },
    courses: {
        title: "Research Courses | ScholarBase",
        description:
            "Explore courses, learning resources, and research study material for scholars and academics.",
        path: "/courses",
        section: "Research Courses",
    },
    learn: {
        title: "Learning Zone — UGC-NET / SET / BET Question Bank & CBT Mocks | ScholarBase",
        description:
            "Free UGC-NET, SET, and BET PYQ question bank with peer-reviewed explanations, timed CBT mock tests, and leaderboards.",
        path: "/learn",
        section: "Learning Zone",
    },
    grants: {
        title: "Research Grants | ScholarBase",
        description:
            "Find funding opportunities and research grants for scholars, labs, and academic teams.",
        path: "/grants",
        section: "Grants",
    },
    supervisor: {
        title: "PhD Supervisors | ScholarBase",
        description:
            "Find supervisors, add profiles anonymously, and share mentorship experiences.",
        path: "/supervisor",
        section: "Supervisor Suggest",
    },
    privacy: {
        title: "Privacy Policy | ScholarBase",
        description: "Read the ScholarBase privacy policy and how your data is handled on the platform.",
        path: "/privacy",
    },
    terms: {
        title: "Terms & Conditions | ScholarBase",
        description: "Review the terms governing use of the ScholarBase platform and community.",
        path: "/terms",
    },
    contact: {
        title: "Contact | ScholarBase",
        description: "Get in touch with the ScholarBase team and community support channels.",
        path: "/contact",
    },
};

export const SEO_CREATE_PAGES = {
    blog: {
        title: "Write a blog post | ScholarBase",
        description:
            "Share your research insights, experiences, and academic perspectives with the ScholarBase community.",
    },
    contributions: {
        title: "Make a contribution | ScholarBase",
        description: "Support ScholarBase development and help grow a research-first academic community.",
    },
    admissions: {
        title: "Post an admission | ScholarBase",
        description:
            "Share PhD, MS/MSc by Research, and other research-degree admissions with researchers and scholars.",
    },
    callForPapers: {
        title: "List an academic event | ScholarBase",
        description:
            "Add conferences, calls for papers, and academic events that matter to researchers.",
    },
    grants: {
        title: "Add a research grant | ScholarBase",
        description:
            "Share a funding opportunity, application details, and research support with the community.",
    },
    help: {
        title: "Post help or feedback | ScholarBase",
        description:
            "Report bugs, request features, or share feedback to improve the ScholarBase platform.",
    },
    journals: {
        title: "Suggest a journal | ScholarBase",
        description: "Suggest a journal for the ScholarBase Journal Finder catalogue.",
    },
    courses: {
        title: "Add a course | ScholarBase",
        description:
            "Share a learning resource, course, provider, and key details with the research community.",
    },
    publications: {
        title: "Add a publication | ScholarBase",
        description:
            "Share a research paper, article, or academic publication with the ScholarBase community.",
    },
    researchTools: {
        title: "Add a research tool | ScholarBase",
        description:
            "Share a software tool, workflow, or scholarly resource with the academic community.",
    },
    exams: {
        title: "Post an exam update | ScholarBase",
        description:
            "Share an exam notification, admit card, answer key, result, cut-off, or circular with the ScholarBase community.",
    },
    supervisor: {
        title: "Add a supervisor | ScholarBase",
        description:
            "Add a supervisor profile and mentorship details. Post anonymously if you prefer.",
    },
    surveys: {
        title: "Create a survey | ScholarBase",
        description:
            "Launch a survey to gather responses and research insights from the ScholarBase community.",
    },
    academicPositions: {
        title: "Post an academic position | ScholarBase",
        description:
            "Share postdoctoral, research staff, faculty, and PhD researcher positions with scholars on ScholarBase.",
    },
} as const;

export const CREATE_PAGE_TEXT = {
    blog: {
        title: "Write a Blog Post",
        description:
            "Share your research insights, experiences, and academic perspectives with the ScholarBase community.",
    },
    contributions: {
        title: "Make a Contribution",
        description: "Support ScholarBase development and help grow a research-first academic community.",
    },
    admissions: {
        title: "Post an Admission",
        description:
            "Share PhD, MS/MSc by Research, and other research-degree admissions with researchers and scholars.",
    },
    callForPapers: {
        title: "List an Academic Event",
        description:
            "Add conferences, calls for papers, and academic events that matter to researchers.",
    },
    grants: {
        title: "Add a Research Grant",
        description:
            "Share a funding opportunity, application details, and research support with the community.",
    },
    help: {
        title: "Post Help or Feedback",
        description:
            "Report bugs, request features, or share feedback to improve the ScholarBase platform.",
    },
    journals: {
        title: "Suggest a Journal",
        description: "Suggest a journal for the ScholarBase Journal Finder catalogue.",
    },
    courses: {
        title: "Add a Course",
        description:
            "Share a learning resource, course, provider, and key details with the research community.",
    },
    publications: {
        title: "Add a Publication",
        description:
            "Share a research paper, article, or academic publication with the ScholarBase community.",
    },
    researchTools: {
        title: "Add a Research Tool",
        description:
            "Share a software tool, workflow, or scholarly resource with the academic community.",
    },
    exams: {
        title: "Post an Exam Update",
        description:
            "Share an exam notification, admit card, answer key, result, cut-off, or circular with the ScholarBase community.",
    },
    supervisor: {
        title: "Add a Supervisor",
        description:
            "Add a supervisor profile and mentorship details. Post anonymously if you prefer.",
    },
    surveys: {
        title: "Create a Survey",
        description:
            "Launch a survey to gather responses and research insights from the ScholarBase community.",
    },
    academicPositions: {
        title: "Post an Academic Position",
        description:
            "Share postdoctoral, research staff, faculty, and PhD researcher positions with scholars on ScholarBase.",
    },
} as const;

export const EDIT_PAGE_TEXT = {
    publications: {
        title: "Edit Publication",
        description:
            "Update the publication details, metadata, or abstract.",
    },
    researchTools: {
        title: "Edit Research Tool",
        description:
            "Update the description, use case, or website link for this tool.",
    },
    contributions: {
        title: "Edit Contribution",
        description: "Update your contribution details.",
    },
    courses: {
        title: "Edit Course",
        description:
            "Update the course details, learning outcomes, or link.",
    },
    academicPositions: {
        title: "Edit Academic Position",
        description:
            "Update the position details, salary, deadlines, or links.",
    },
    blog: {
        title: "Edit Blog",
    },
    callForPapers: {
        title: "Edit Call for Paper",
        description:
            "Update the conference dates, links, or description.",
    },
    journals: {
        title: "Edit Journal Details",
        description:
            "Update this journal’s catalogue details, source information, or scope.",
    },
    exams: {
        title: "Edit Exam Update",
        description:
            "Update the exam post type, dates, links, or description.",
    },
    grants: {
        title: "Edit Research Grant",
        description:
            "Update funding details, application guidance, or links.",
    },
    help: {
        title: "Edit Scholar Suggest Post",
        description:
            "Update your question, category, or message details.",
    },
    surveys: {
        title: "Edit Research Survey",
        description:
            "Update your survey questions and settings.",
    },
    supervisor: {
        title: "Edit Supervisor",
    },
    admissions: {
        title: "Edit Admission Notification",
        description:
            "Update the research degree level, admission criteria, deadlines, or seat matrix requirements.",
    },
    feed: {
        title: "Edit Post",
        description: "Edit your social post.",
    },
    journalReview: {
        title: "Edit your Journal Review",
        description: "Update your review for this journal.",
    },
    recommendation: {
        title: "Edit your Recommendation",
        description:
            "Update your mentorship feedback for this supervisor.",
    },
    settings: {
        title: "Account Settings",
        description: "Manage your profile and account security.",
    },
} as const;

export const LIST_PAGE_TEXT = {
    researchTools: {
        title: "Research Tools",
        description:
            "Discover and share tools that can help with your research.",
    },
    exams: {
        title: "Exam Updates",
        description:
            "Exam notifications, correction windows, city intimations, admit cards, answer keys, results, cut-offs, and counselling notices.",
    },
    blog: {
        title: "Research Blogs",
        description:
            "Essays, notes, and longer-form research reflections.",
    },
    surveys: {
        title: "Research Survey",
        description:
            "Create and participate in research surveys built for the academic community.",
    },
    academicPositions: {
        title: "Academic Positions",
        description:
            "Postdocs, research staff, and faculty openings across institutions.",
    },
    callForPapers: {
        title: "Call for Papers & Conference",
        description:
            "Conferences, calls, and academic gatherings worth tracking.",
    },
    scholars: {
        title: "Find Scholars",
        description:
            "Search researchers, collaborators, and peers across the community.",
    },
    journals: {
        title: "Journal Finder",
        description:
            "Match your paper abstract to journal scopes and subject areas, then browse the journal catalogue.",
    },
    help: {
        title: "Scholar Suggest",
        description:
            "Share suggestions, bug reports, or new feature ideas with the community.",
    },
    feed: {
        title: "Research Feed",
        description:
            "Share research updates, find co-authors, and connect with the community.",
    },
    admissions: {
        title: "Admissions",
        description:
            "PhD, MS/MSc by Research, and other research-degree admissions from universities.",
    },
    contributions: {
        title: "Contributions",
        description:
            "Support ScholarBase and see who's contributing to the community.",
    },
    courses: {
        title: "Research Courses",
        description:
            "Discover practical courses for research methods, writing, analysis, publishing, and scholarly skills.",
    },
    learn: {
        title: "Learning Zone",
        description:
            "Free UGC-NET, SET & BET preparation hub — attempt timed CBT mocks and practice unit-wise PYQs with peer explanations.",
    },
    grants: {
        title: "Research Grants",
        description:
            "Share funding opportunities, application guidance, research scholarships, and useful grant information with scholars.",
    },
    supervisor: {
        title: "Find a Supervisor",
        description:
            "Find supervisors, add profiles anonymously, and share experiences.",
    },
} as const;

export const SEO_NOINDEX = {
    admin: "Admin | ScholarBase",
    notifications: "Notifications | ScholarBase",
    authCodeError: "Authentication | ScholarBase",
    accountConfirmed: "Account Confirmed | ScholarBase",
    updatePassword: "Update Password | ScholarBase",
} as const;

// Copy for "invite to ScholarBase" share buttons. These share the app home
// (`href="/"`) rather than the current page, so the page's own og:tags would
// describe the wrong thing — the invite needs its own title/message instead.
export const SHARE_INVITE = {
    home: {
        title: "ScholarBase | Academic community",
        text: "Join me on ScholarBase — share research, run Scholar Synth literature reviews, prep for exams, and discover academic opportunities.",
    },
} as const;

