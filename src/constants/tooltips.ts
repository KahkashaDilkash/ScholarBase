// =============================================================================
// TOOLTIP CONSTANTS - ScholarBase
// Pattern: [MODULE_NAME]_[INPUT_NAME]_TIP
// =============================================================================

import {
    MAX_PUBLICATION_KEYWORD_COUNT,
    MAX_PUBLICATION_KEYWORD_LENGTH,
    MAX_PROFILE_INTEREST_COUNT,
    MAX_PROFILE_INTEREST_LENGTH,
} from "@/lib/constants";

// -----------------------------------------------------------------------------
// JOURNALS MODULE
// -----------------------------------------------------------------------------
export const JOURNAL_TITLE_TIP = "The official name of the academic journal as listed in its indexing database.";
export const JOURNAL_ISSN_TIP = "The 8-digit International Standard Serial Number (e.g., 1234-5678).";
export const JOURNAL_PRINT_ISSN_TIP = "The ISSN assigned to the journal's print edition, when it has one.";
export const JOURNAL_ELECTRONIC_ISSN_TIP = "The ISSN assigned to the journal's online edition, when it has one.";
export const JOURNAL_IMPACT_FACTOR_TIP = "The yearly average number of citations to recent articles published in this journal.";
export const JOURNAL_SCOPUS_QUARTILE_TIP = "The Scopus quartile ranking (Q1 = top 25%, Q4 = bottom 25%).";
export const JOURNAL_ABDC_RANKING_TIP = "The ABDC journal quality ranking (A* = highest, C = lowest).";
export const JOURNAL_WOS_INDEX_TIP = "The Web of Science index category (SCIE, SSCI, ESCI, etc.).";
export const JOURNAL_WOS_QUARTILE_TIP = "The Web of Science quartile ranking within its category.";
export const JOURNAL_SJR_QUARTILE_TIP = "The SCImago Journal Rank quartile based on SJR score.";
export const JOURNAL_SJR_SCORE_TIP = "The SCImago Journal Rank indicator measuring journal prestige.";
export const JOURNAL_CITESCORE_TIP = "The Scopus CiteScore measuring average citations per document.";
export const JOURNAL_PUBLISHER_TIP = "The organization or institution that publishes this journal.";
export const JOURNAL_WEBSITE_TIP = "The official URL of the journal's homepage.";
export const JOURNAL_ABOUT_TIP = "A brief description of the journal's scope, aims, and target audience.";
export const JOURNAL_SUBJECT_AREA_TIP = "The primary academic discipline or field of study (e.g., Financial Econometrics, Computer Science).";
export const JOURNAL_FREQUENCY_TIP = "How often issues are published (e.g., Monthly, Quarterly, Bi-annually).";
export const JOURNAL_OPEN_ACCESS_TIP = "The publishing model. Gold requires author fees; Diamond is completely free for authors and readers.";
export const JOURNAL_ANONYMOUS_TIP = "Post this journal anonymously without revealing your identity.";

// -----------------------------------------------------------------------------
// JOURNAL REVIEWS MODULE
// -----------------------------------------------------------------------------
export const JOURNAL_REVIEW_RATING_TIP = "Your overall rating of the journal's review and publication process.";
export const JOURNAL_REVIEW_OUTCOME_TIP = "The final decision received for your submission (or the typical decision path).";
export const JOURNAL_REVIEW_TURNAROUND_TIP = "Number of days from submission to first editorial decision.";
export const JOURNAL_REVIEW_EDITORIAL_TIP = "Quality of editorial communication, promptness, and professionalism.";
export const JOURNAL_REVIEW_PEER_REVIEW_TIP = "Rigour, fairness, and usefulness of the peer-review feedback.";
export const JOURNAL_REVIEW_FEEDBACK_TIP = "Detailed feedback about your experience submitting to or reviewing for this journal.";
export const JOURNAL_REVIEW_ANONYMOUS_TIP = "Post this review without revealing your identity to other scholars.";

// -----------------------------------------------------------------------------
// ADMISSIONS MODULE
// -----------------------------------------------------------------------------
export const ADMISSION_UNIVERSITY_TIP = "The full name of the university or institute offering the program.";
export const ADMISSION_DEPARTMENT_TIP = "The specific department, faculty, or school within the university. Optional, and may list multiple departments.";
export const ADMISSION_LOCATION_TIP = "The city and country where the institution is located. Optional.";
export const ADMISSION_LEVEL_TIP = "The research degree this admission is for: PhD, MS/MSc by Research, or another research degree.";
export const ADMISSION_DEADLINE_TIP = "The last date to submit the application for this admission cycle.";
export const ADMISSION_DESCRIPTION_TIP = "Seat matrix, eligibility criteria, and any special notes about the program.";
export const ADMISSION_NOTIFICATION_LINK_TIP = "URL to the official admission notification or information brochure.";
export const ADMISSION_APPLY_LINK_TIP = "URL to the online application portal or an email address for applications.";

// -----------------------------------------------------------------------------
// PUBLICATIONS MODULE
// -----------------------------------------------------------------------------
export const PUBLICATION_TITLE_TIP = "The full title of your research paper or publication.";
export const PUBLICATION_AUTHORS_TIP = "List all authors in order (e.g., Jane Doe, John Smith).";
export const PUBLICATION_TYPE_TIP = "The type of publication (research paper, conference proceeding, book, etc.).";
export const PUBLICATION_YEAR_TIP = "The year the work was published or accepted for publication.";
export const PUBLICATION_JOURNAL_TIP = "The name of the journal, conference, or book where published.";
export const PUBLICATION_PUBLISHER_TIP = "The name of the publishing organization (e.g., Springer, IEEE).";
export const PUBLICATION_VOLUME_TIP = "The volume number of the journal issue.";
export const PUBLICATION_ISSUE_TIP = "The issue number within the volume.";
export const PUBLICATION_PAGES_TIP = "The page range of the article (e.g., 123-145).";
export const PUBLICATION_DOI_TIP = "The Digital Object Identifier for permanent citation linking.";
export const PUBLICATION_ISBN_TIP = "The International Standard Book Number for books or chapters.";
export const PUBLICATION_URL_TIP = "A direct link to the publication (DOI link preferred).";
export const PUBLICATION_KEYWORDS_TIP = `Add up to ${MAX_PUBLICATION_KEYWORD_COUNT} keywords (max ${MAX_PUBLICATION_KEYWORD_LENGTH} chars each). Press Enter to add, X to remove.`;
export const PUBLICATION_DOMAIN_TIP = "The broad research domain or field of study.";
export const PUBLICATION_ABSTRACT_TIP = "A concise summary of the research methodology and findings.";

// -----------------------------------------------------------------------------
// EVENTS MODULE
// -----------------------------------------------------------------------------
export const EVENT_TITLE_TIP = "The official name of the conference, workshop, or seminar.";
export const EVENT_PUBLISHER_TIP = "The publishing organization or academic press associated with this call.";
export const EVENT_JOURNAL_TIP = "Optionally link the existing ScholarBase journal this call is associated with.";
export const EVENT_DATE_TIP = "The date when the event is scheduled to take place.";
export const EVENT_LOCATION_TIP = "The city and venue, or 'Virtual' for online events.";
export const EVENT_DEADLINE_TIP = "The deadline for paper submissions or abstract submissions.";
export const EVENT_DESCRIPTION_TIP = "Key topics, tracks, keynote speakers, and event highlights.";
export const EVENT_NOTIFICATION_LINK_TIP = "URL to the official call for papers or event brochure.";
export const EVENT_APPLY_LINK_TIP = "URL to the submission portal / registration page, or an email address for submissions.";

// -----------------------------------------------------------------------------
// ACADEMIC POSITIONS MODULE
// -----------------------------------------------------------------------------
export const POSITION_TYPE_TIP = "Choose the kind of appointment: postdoctoral, research fellow, research staff, faculty, PhD researcher, or other.";
export const EMPLOYMENT_TYPE_TIP = "The nature of the appointment: permanent, tenure-track, contractual, adhoc, visiting, guest faculty, or other.";
export const POSITION_TITLE_TIP = "The official position title or designation.";
export const POSITION_INSTITUTION_TIP = "The name of the institution or organization hiring.";
export const POSITION_DEPARTMENT_TIP = "The hiring department or unit (e.g., Department of Physics). Optional.";
export const POSITION_SUBJECT_TIP = "The research group, supervisor, or specialization area (e.g., Quantum Optics). Optional.";
export const POSITION_SALARY_TIP = "The salary, stipend, or fellowship amount, including currency and period (e.g., USD 45,000/year). Optional.";
export const POSITION_DURATION_TIP = "The contract length (e.g., 2 years, 12 months). Optional.";
export const POSITION_START_DATE_TIP = "The expected start date for the appointment. Optional.";
export const POSITION_LOCATION_TIP = "The city and country where the position is based. Optional.";
export const POSITION_REMOTE_TIP = "Tick if the position can be done remotely or is fully online.";
export const POSITION_DEADLINE_TIP = "The last date to submit the application.";
export const POSITION_ROLLING_TIP = "Use this when applications are reviewed continuously and the institution has not published a fixed closing date.";
export const POSITION_DESCRIPTION_TIP = "Required qualifications, responsibilities, and other details.";
export const POSITION_NOTIFICATION_LINK_TIP = "URL to the official advertisement or notification.";
export const POSITION_APPLY_LINK_TIP = "URL to the application portal or email address for applications.";

// -----------------------------------------------------------------------------
// COURSES MODULE
// -----------------------------------------------------------------------------
export const COURSE_TITLE_TIP = "The name of the course or learning program.";
export const COURSE_PROVIDER_TIP = "The platform or institution offering the course (e.g., Coursera, NPTEL).";
export const COURSE_INSTRUCTOR_TIP = "One or more instructors or the channel hosting the course.";
export const COURSE_LANGUAGE_TIP = "The language the course is taught in.";
export const COURSE_FORMAT_TIP = "The delivery format of the course.";
export const COURSE_LEVEL_TIP = "The difficulty level of the course.";
export const COURSE_PRICING_TIP = "Whether the course is free or paid. Reported separately from the price amount.";
export const COURSE_PRICE_TIP = "The price amount for a paid course. Decimals are allowed (e.g., 9.99).";
export const COURSE_DURATION_TIP = "Enter the estimated time to complete the course and select the unit. Decimals are allowed (e.g., 1.5 hours).";
export const COURSE_LINK_TIP = "The direct URL to access the course.";
export const COURSE_DESCRIPTION_TIP = "Learning outcomes, prerequisites, and instructor notes.";

// -----------------------------------------------------------------------------
// RESEARCH GRANTS MODULE
// -----------------------------------------------------------------------------
export const GRANT_TITLE_TIP = "The official name of the grant or funding opportunity.";
export const GRANT_AMOUNT_TIP = "The funding amount or fellowship details (e.g., USD 25,000).";
export const GRANT_APPLY_LINK_TIP = "URL to the grant application portal or an email address for applications.";
export const GRANT_INFO_LINK_TIP = "URL to detailed information about the grant.";
export const GRANT_DESCRIPTION_TIP = "Eligibility criteria, application process, and required documents.";
export const GRANT_DEADLINE_TIP = "The last date to submit the application.";
export const GRANT_ROLLING_TIP = "Use this when applications are reviewed continuously and the funder has not published a fixed closing date.";

// -----------------------------------------------------------------------------
// SUPERVISORS MODULE
// -----------------------------------------------------------------------------
export const SUPERVISOR_NAME_TIP = "The full name and title of the supervisor (e.g., Prof. John Smith).";
export const SUPERVISOR_UNIVERSITY_TIP = "The university or institution where the supervisor is affiliated.";
export const SUPERVISOR_DEPARTMENT_TIP = "The department or faculty within the institution.";
export const SUPERVISOR_ABOUT_TIP = "Research areas, specializations, and notable achievements.";
export const SUPERVISOR_ANONYMOUS_TIP = "Post this supervisor profile anonymously without revealing your identity.";

// -----------------------------------------------------------------------------
// RECOMMENDATIONS MODULE
// -----------------------------------------------------------------------------
export const RECOMMENDATION_RATING_TIP = "Your overall rating of the mentorship experience.";
export const RECOMMENDATION_TURNAROUND_TIP = "Average number of days for feedback on submissions.";
export const RECOMMENDATION_RESPONSIVENESS_TIP = "How quickly the supervisor responds to queries.";
export const RECOMMENDATION_GUIDANCE_TIP = "The quality and clarity of research guidance provided.";
export const RECOMMENDATION_FEEDBACK_TIP = "Detailed feedback about your experience working with this supervisor.";
export const RECOMMENDATION_ANONYMOUS_TIP = "Post this recommendation without revealing your identity.";

// -----------------------------------------------------------------------------
// MODERATION / SAFETY MODULE
// -----------------------------------------------------------------------------
export const REJECTION_REASON_TIP = "Provide a clear reason for rejection. This will be visible to the content author.";

// -----------------------------------------------------------------------------
// EXAMS MODULE
// -----------------------------------------------------------------------------
export const EXAM_POST_TYPE_TIP = "Choose the stage or notice type (exam notification, admit card, answer key, result, cut-off, counselling, etc.).";
export const EXAM_TITLE_TIP = "A descriptive title for the exam notice or result.";
export const EXAM_DEADLINE_TIP = "Relevant closing, exam, or challenge date (required for new exam notifications).";
export const EXAM_CATEGORY_TIP = "The specific exam category (e.g., NET, GATE, CAT, UPSC).";
export const EXAM_CONDUCTING_BODY_TIP = "The organization conducting the exam or releasing the notice.";
export const EXAM_SESSION_TIP = "The exam session or cycle (e.g., June 2024, December 2024).";
export const EXAM_DESCRIPTION_TIP = "Key details, instructions, cut-offs, or summary notes.";
export const EXAM_NOTIFICATION_LINK_TIP = "URL to the official notification PDF or circular.";
export const EXAM_CHECK_OR_APPLY_LINK_TIP = "Direct portal URL to apply, download, challenge, or check results.";

// -----------------------------------------------------------------------------
// HELP / FEEDBACK MODULE
// -----------------------------------------------------------------------------
export const HELP_TITLE_TIP = "A clear, descriptive title for your request or issue.";
export const HELP_CATEGORY_TIP = "The type of feedback or issue you are reporting.";
export const HELP_SUBJECT_TIP = "A brief summary of your requirement or concern.";
export const HELP_MESSAGE_TIP = "Detailed description of the issue or feature request.";
export const HELP_IMAGE_TIP = "Optional image shown on the suggestion card and detail page.";

// -----------------------------------------------------------------------------
// CONTRIBUTIONS MODULE
// -----------------------------------------------------------------------------
export const CONTRIBUTION_TITLE_TIP = "A brief description of your contribution.";
export const CONTRIBUTION_PAYMENT_METHOD_TIP = "The method used for the contribution payment.";
export const CONTRIBUTION_AMOUNT_TIP = "The amount contributed in Indian Rupees (₹).";
export const CONTRIBUTION_UPI_ID_TIP = "Transaction ID or UPI reference for the payment.";
export const CONTRIBUTION_SCREENSHOT_TIP = "Upload a screenshot of the payment confirmation. Large images are auto-compressed under 500 KB.";
export const CONTRIBUTION_MESSAGE_TIP = "Any additional message or note about your contribution.";

// -----------------------------------------------------------------------------
// RESEARCH TOOLS MODULE
// -----------------------------------------------------------------------------
export const RESEARCH_TOOL_NAME_TIP = "The name of the research tool or software.";
export const RESEARCH_TOOL_WEBSITE_TIP = "The official website URL of the tool.";
export const RESEARCH_TOOL_USE_TIP = "The primary use case or function of this tool.";
export const RESEARCH_TOOL_DESCRIPTION_TIP = "A detailed description of features and use cases.";

// -----------------------------------------------------------------------------
// BLOG / ARTICLES MODULE
// -----------------------------------------------------------------------------
export const ARTICLE_TITLE_TIP = "An engaging title for your article.";
export const ARTICLE_EXCERPT_TIP = "A brief summary that appears in article previews.";
export const ARTICLE_CONTENT_TIP = "The main body of your article using rich text formatting.";

// -----------------------------------------------------------------------------
// SURVEYS MODULE
// -----------------------------------------------------------------------------
export const SURVEY_TITLE_TIP = "A clear, descriptive title for your survey.";
export const SURVEY_DESCRIPTION_TIP = "Context and instructions for survey respondents.";
export const SURVEY_PRIVACY_TIP = "How respondent identities are handled (anonymous, non-anonymous, or hybrid).";
export const SURVEY_SHARE_DATA_TIP = "Allow anonymized response data to be shared publicly.";
export const SURVEY_LOGIN_REQUIRED_TIP =
  "When off, anyone with the link can respond without an account. Guest responses are always anonymous and cannot be edited or withdrawn afterwards; signed-in scholars still submit once and can edit.";
export const SURVEY_QUESTION_TITLE_TIP = "The text of the question being asked.";
export const SURVEY_QUESTION_TYPE_TIP = "The format of the expected response.";
export const SURVEY_QUESTION_REQUIRED_TIP = "Whether respondents must answer this question.";
export const SURVEY_QUESTION_MIN_TIP = "The minimum value for linear scale questions.";
export const SURVEY_QUESTION_MAX_TIP = "The maximum value for linear scale questions.";
export const SURVEY_QUESTION_OPTION_TIP = "One of the available choices for this question.";

// -----------------------------------------------------------------------------
// CONTACT MODULE
// -----------------------------------------------------------------------------
export const CONTACT_NAME_TIP = "Your full name as you would like to be addressed.";
export const CONTACT_EMAIL_TIP = "Your email address for us to respond to your inquiry.";
export const CONTACT_SUBJECT_TIP = "The topic or purpose of your message.";
export const CONTACT_MESSAGE_TIP = "The details of your inquiry or message.";

// -----------------------------------------------------------------------------
// OUTREACH MODULE (admin)
// -----------------------------------------------------------------------------
export const OUTREACH_NAME_TIP =
  "The scholar's full name as it should appear in the outreach email. Leave it blank to greet them as \"Scholar\".";
export const OUTREACH_EMAIL_TIP = "The address the outreach email is sent to. It must not already be on the recipient's own opt-out list.";
export const OUTREACH_INSTITUTION_TIP = "The university or research institute this scholar belongs to.";
export const OUTREACH_ROLE_TIP = "Their position, e.g. Professor, Postdoc, or PhD candidate.";
export const OUTREACH_SOURCE_TIP = "Where this contact came from, such as a conference, referral, or LinkedIn.";
export const OUTREACH_NOTES_TIP = "Private context for your team — how you met, what to discuss, or follow-up reminders.";

// -----------------------------------------------------------------------------
// PROFILE MODULE
// -----------------------------------------------------------------------------
export const PROFILE_NAME_TIP = "Your full display name visible to other scholars.";
export const PROFILE_HANDLE_TIP = "Your unique identifier used in profile URLs and mentions.";
export const PROFILE_BIO_TIP = "A brief introduction about your research interests and background.";
export const PROFILE_INTERESTS_TIP = `Add up to ${MAX_PROFILE_INTEREST_COUNT} interests (max ${MAX_PROFILE_INTEREST_LENGTH} chars each). Press Enter to add, X to remove.`;
export const PROFILE_AVATAR_TIP = "Upload a profile photo (JPG, PNG, max 5MB). You can crop and zoom after selecting.";
export const PROFILE_GITHUB_TIP = "Link to your GitHub profile for code contributions.";
export const PROFILE_ORCID_TIP = "Your ORCID iD for linking your research outputs.";
export const PROFILE_LINKEDIN_TIP = "Link to your LinkedIn professional profile.";
export const PROFILE_GOOGLE_SCHOLAR_TIP = "Link to your Google Scholar citation profile.";

// -----------------------------------------------------------------------------
// FEED / SOCIAL POSTS MODULE
// -----------------------------------------------------------------------------
export const FEED_CONTENT_TIP = "Share your thoughts, questions, research updates, or co-author needs. Type @ to mention a scholar";
export const FEED_IMAGE_TIP = "Attach an image to your post (optional). Large images are auto-compressed under 500 KB.";

// -----------------------------------------------------------------------------
// MESSAGES MODULE
// -----------------------------------------------------------------------------
export const MESSAGE_BODY_TIP = "Type your message to send to the recipient.";
export const MESSAGE_SEARCH_TIP = "Search for a scholar by name or handle to message.";

// -----------------------------------------------------------------------------
// COMMENTS MODULE
// -----------------------------------------------------------------------------
export const COMMENT_CONTENT_TIP = "Share your thoughts. Type @ to mention another scholar.";

// -----------------------------------------------------------------------------
// SCHOLARS INVITE MODULE
// -----------------------------------------------------------------------------
export const INVITE_NAME_TIP = "The name of the scholar you are inviting.";
export const INVITE_EMAIL_TIP = "The email address where the invitation will be sent.";
export const INVITE_MESSAGE_TIP = "A personal message explaining why they should join.";

// -----------------------------------------------------------------------------
// AUTH MODULE
// -----------------------------------------------------------------------------
export const AUTH_EMAIL_TIP = "Your registered email address for login.";
export const AUTH_PASSWORD_TIP = "Your account password (minimum 8 characters).";
export const AUTH_NEW_PASSWORD_TIP = "Choose a strong password for your account.";
export const AUTH_CONFIRM_PASSWORD_TIP = "Re-enter your new password to confirm.";


// -----------------------------------------------------------------------------
// SCHOLAR SHIELD MODULE
// -----------------------------------------------------------------------------
export const SHIELD_LOCAL_INPUT_TIP =
    "Your draft is analyzed only inside this browser. The text is never uploaded to any server.";
export const SHIELD_UPLOAD_TIP =
    "Load a PDF, DOCX, or TXT file. Text is extracted in your browser only and is never transmitted anywhere.";
export const SHIELD_FREE_CACHE_TIP =
    "Deletes the locally cached TMR RAID detector and FLAN-T5 rewriter weights from this browser to free space. Quick Audit keeps working instantly; local models download again when you choose them.";
export const SHIELD_QUICK_AUDIT_TIP =
    "Instant check with zero downloads that measures sentence rhythm: burstiness, uniform sentence lengths, and formulaic transitions. It needs about 50 words and is cadence-only — it does not read vocabulary.";
export const SHIELD_DEEP_SCAN_TIP =
    "Runs the bundled on-device neural classifier via WebAssembly. Its result is a statistical signal, not proof of AI authorship. Weights are cached in this browser; your text never leaves the device.";
export const SHIELD_BURSTINESS_TIP =
    "Sigma (σ) measures how much sentence lengths vary. Low variation can be a machine-like signal, but it also occurs in edited and academic prose; treat it as diagnostic only.";
export const SHIELD_ENTROPY_TIP =
    "Shannon entropy (H) measures variety in word usage. Higher values mean more varied, natural vocabulary.";
export const SHIELD_GUIRAUD_TIP =
    "Guiraud richness (R) divides unique words by the square root of total words. Higher R means denser academic vocabulary, which can mask rhythm signals.";
export const SHIELD_CADENCE_TIP =
    "Cadence result: the rhythm-only risk score from sentence statistics, before any neural analysis runs.";
export const SHIELD_NEURAL_TIP =
    "Neural result: a model signal from the local TMR RAID detector; 'Not run' means only the Quick Audit has been used.";
export const SHIELD_BALANCED_TIP =
    "Balanced result: the cadence score contributes 70% and the neural score contributes 30%. This combined verdict is the one to trust.";
export const SHIELD_FLAG_RISK_TIP =
    "Overall likelihood that the text shows AI-writing patterns, combining the cadence and neural signals.";
export const SHIELD_HEATMAP_TIP =
    "Each sentence is shaded by its risk level. Hover a shaded sentence to see which structural patterns triggered it.";
export const SHIELD_DELTA_TIP =
    "Delta (Δ) is the word-count difference between a sentence and its neighbours. Small deltas mean a monotonous rhythm.";
export const SHIELD_PDF_TIP =
    "Downloads a multi-page report (cover, overview, highlighted transcript, audit table) compiled entirely in this browser.";
export const SHIELD_HUMANIZE_TIP =
    "Choose Gemini Nano, Local CPU (Transformers.js), Local GPU, or Groq 120B. The first three stay on-device; Groq sends the text to Groq. You can use the ScholarBase key or provide your own.";
export const SHIELD_REWRITE_INPUT_TIP =
    "Paste the flagged paragraph here. This exact text is what will be sent to the humanizer.";
export const SHIELD_REWRITE_OUTPUT_TIP =
    "Review the output carefully. The before/after values are local cadence diagnostics, not proof of human or AI authorship.";
export const SHIELD_DRAFT_TIP =
    "Your text is saved in this browser automatically, so it is still here after a refresh until you clear it.";
export const SHIELD_MODEL_CONSENT_TIP =
    "The neural model is downloaded once and cached in this browser so future scans run instantly and offline.";
