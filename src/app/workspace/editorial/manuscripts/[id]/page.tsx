import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { ReviewDecision } from "@prisma/client";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ChevronDown, ExternalLink, FileText } from "lucide-react";

import { getCurrentUser } from "@/lib/auth";
import prisma from "@/lib/db";
import { buildNoindexMetadata } from "@/lib/seo";
import { formatDate } from "@/utils/date";
import { LocalDate } from "@/components/ui/LocalDate";
import { formatFileSize } from "@/lib/format";
import { buildAuthorList } from "@/lib/publishing/citations";
import {
  canReadManuscriptFile,
  canViewManuscriptAuthors,
  getManuscriptPermissions,
} from "@/lib/publishing/access";
import {
  EDITORIAL_ROLE_LABELS,
  formatManuscriptFileKind,
  MANUSCRIPT_EVENT_LABELS,
  MANUSCRIPT_STATUS_LABELS,
  REVIEW_DECISION_LABELS,
  REVIEW_MODEL_LABELS,
} from "@/lib/publishing/labels";
import { reviewReportBody } from "@/lib/publishing/review-reports";
import { findBlindFilenameLeaks } from "@/lib/publishing/anonymity-check";
import { findReviewerCandidates } from "@/lib/publishing/reviewer-suggestions";
import {
  canEditorSetStatus,
  isStatusAllowedForVenue,
} from "@/lib/publishing/permissions";
import { isZenodoConfigured } from "@/lib/publishing/zenodo";
import { nextStatuses } from "@/lib/publishing/transitions";
import { ManuscriptStatusBadge } from "@/components/workspace/ManuscriptStatusBadge";
import {
  AssignReviewerPanel,
  type PriorRoundReviewer,
} from "@/components/workspace/AssignReviewerPanel";
import { ReviewReportForm } from "@/components/workspace/ReviewReportForm";
import { ReviewConflictForm } from "@/components/workspace/ReviewConflictForm";
import { ReviewInvitationCard } from "@/components/workspace/ReviewInvitationCard";
import { EditorialRecusalForm } from "@/components/workspace/EditorialRecusalForm";
import { DecisionPanel } from "@/components/workspace/DecisionPanel";
import { EditorialNotesPanel } from "@/components/workspace/EditorialNotesPanel";
import { CameraReadyUploadPanel } from "@/components/workspace/CameraReadyUploadPanel";
import { TimelineNote } from "@/components/workspace/TimelineNote";
import { DoiPanel } from "@/components/workspace/DoiPanel";
import { PublicationNoticeForm } from "@/components/workspace/PublicationNoticeForm";
import { UserAvatar } from "@/components/ui/UserAvatar";

export const metadata: Metadata = buildNoindexMetadata(
  "Review workspace - ScholarBase",
);

const ASSIGNABLE = ["SUBMITTED", "UNDER_REVIEW"] as const;
const REPORTABLE = ["UNDER_REVIEW", "REVISION_REQUIRED"] as const;

const RECOMMENDATION_BADGE_CLASSES: Record<ReviewDecision, string> = {
  ACCEPT:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  MINOR_REVISION:
    "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  MAJOR_REVISION:
    "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  REJECT:
    "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

/**
 * One paper's review workspace.
 *
 * Two audiences share the page because they need the same context (title,
 * abstract, the PDF, the timeline): the desk, which assigns reviewers and
 * records the decision, and the assigned reviewer, who only ever sees their own
 * report form. Sections are gated per capability — a reviewer never receives
 * another reviewer's report or the decision controls.
 *
 * The author does not see this route; their record lives at
 * `/workspace/submissions/[id]`. Keeping them apart is what lets this page show
 * reviewer names at all.
 */
export default async function EditorialManuscriptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const manuscript = await prisma.manuscript.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      abstract: true,
      keywords: true,
      fundingStatement: true,
      dataAvailabilityStatement: true,
      ethicsStatement: true,
      competingInterests: true,
      aiUseStatement: true,
      coAuthors: true,
      status: true,
      round: true,
      createdAt: true,
      authorId: true,
      venueId: true,
      volume: true,
      issue: true,
      firstPage: true,
      lastPage: true,
      publishedAt: true,
      proofApprovedAt: true,
      doi: true,
      doiStatus: true,
      venue: {
        select: {
          name: true,
          slug: true,
          type: true,
          isPublished: true,
          reviewModel: true,
        },
      },
      author: { select: { id: true, name: true, email: true, avatarUrl: true, orcidUrl: true } },
      files: {
        orderBy: [{ round: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          round: true,
          kind: true,
          fileName: true,
          sizeBytes: true,
          createdAt: true,
        },
      },
      reviews: {
        orderBy: [{ round: "desc" }, { assignedAt: "asc" }],
        select: {
          id: true,
          round: true,
          score: true,
          decision: true,
          inlineComments: true,
          isCompleted: true,
          invitationStatus: true,
          respondedAt: true,
          declineReason: true,
          conflictDeclaredAt: true,
          conflictReason: true,
          assignedAt: true,
          dueAt: true,
          completedAt: true,
          reviewer: { select: { id: true, name: true, handle: true, email: true } },
        },
      },
      events: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          type: true,
          note: true,
          createdAt: true,
          toStatus: true,
          actor: { select: { name: true } },
        },
      },
      publicationNotices: {
        orderBy: { effectiveAt: "desc" },
        select: { id: true, type: true, title: true, body: true, effectiveAt: true, createdAt: true },
      },
      editorialRecusals: {
        where: { userId: user.id },
        select: { id: true, reason: true, createdAt: true },
      },
    },
  });

  if (!manuscript) notFound();

  const permissions = await getManuscriptPermissions(user.id, manuscript);
  if (!permissions.isEditor && !permissions.isReviewer) notFound();

  const showAuthors = canViewManuscriptAuthors(
    manuscript.venue.reviewModel,
    permissions,
  );
  const showFiles = canReadManuscriptFile(permissions);
  const authors = showAuthors
    ? buildAuthorList(
        { name: manuscript.author.name, orcidUrl: manuscript.author.orcidUrl },
        manuscript.coAuthors,
      )
    : [];
  const keywords = (manuscript.keywords ?? "")
    .split(",")
    .map((keyword) => keyword.trim())
    .filter(Boolean);

  const hasEditorialRecusal = manuscript.editorialRecusals.length > 0;

  const actor = { roles: permissions.roles, isAdmin: permissions.isAdmin };
  const canMintDoi = !hasEditorialRecusal && canEditorSetStatus(actor, "PUBLISHED");
  const zenodoConfigured = isZenodoConfigured();
  const completedReports = manuscript.reviews.filter(
    (review) => review.isCompleted,
  ).length;

  const reviewSnippets = manuscript.reviews
    .filter((review) => review.isCompleted && !review.conflictDeclaredAt)
    .map((review, index) => {
      const body = reviewReportBody(review.inlineComments);
      const header = `Reviewer ${index + 1}${
        review.decision ? ` (${REVIEW_DECISION_LABELS[review.decision]})` : ""
      }:`;
      return body ? `${header}\n${body}` : header;
    });

  const editorialNotes = manuscript.events
    .filter((event) => event.type === "EDITORIAL_NOTE")
    .map((event) => ({
      id: event.id,
      note: event.note,
      createdAt: event.createdAt,
      authorName: event.actor?.name ?? null,
    }));

  const blindLeaks =
    permissions.isEditor && manuscript.venue.reviewModel === "DOUBLE_BLIND"
      ? findBlindFilenameLeaks(
          manuscript.files
            .filter((file) => file.kind === "MANUSCRIPT")
            .map((file) => file.fileName),
          authors.map((author) => author.name),
        )
      : [];

  const decisionOptions = nextStatuses(manuscript.status).filter(
    (status) =>
      // Publishing records the citation locator; withdrawal belongs to the
      // author. Neither is an editorial decision. Desk rejection applies only
      // before peer-review reports land.
      status !== "PUBLISHED" &&
      status !== "WITHDRAWN" &&
      !(status === "DESK_REJECTED" && completedReports > 0) &&
      !hasEditorialRecusal &&
      canEditorSetStatus(actor, status) &&
      isStatusAllowedForVenue(status, manuscript.venue.type),
  );

  const ownTask = manuscript.reviews.find(
    (review) => review.reviewer.id === user.id && review.round === manuscript.round,
  );
  const priorTask = ownTask
    ? undefined
    : manuscript.reviews.find(
        (review) =>
          review.reviewer.id === user.id &&
          review.round < manuscript.round &&
          !review.conflictDeclaredAt,
      );
  // A reviewer reads their own report; the desk reads every report.
  const visibleReviews = permissions.isEditor
    ? manuscript.reviews
    : manuscript.reviews.filter((review) => review.reviewer.id === user.id);
  const canAssign = !hasEditorialRecusal && ASSIGNABLE.includes(
    manuscript.status as (typeof ASSIGNABLE)[number],
  );
  const canReport = !hasEditorialRecusal && REPORTABLE.includes(
    manuscript.status as (typeof REPORTABLE)[number],
  );

  const currentRoundReviewerIds = new Set(
    manuscript.reviews
      .filter((review) => review.round === manuscript.round)
      .map((review) => review.reviewer.id),
  );
  const conflictedReviewerIds = new Set(
    manuscript.reviews
      .filter((review) => Boolean(review.conflictDeclaredAt))
      .map((review) => review.reviewer.id),
  );
  const priorRoundMap = new Map<string, PriorRoundReviewer>();
  if (permissions.isEditor && canAssign && manuscript.round > 0) {
    for (const review of manuscript.reviews) {
      if (
        review.round >= manuscript.round ||
        currentRoundReviewerIds.has(review.reviewer.id) ||
        conflictedReviewerIds.has(review.reviewer.id) ||
        review.invitationStatus === "DECLINED"
      ) {
        continue;
      }
      const existing = priorRoundMap.get(review.reviewer.id);
      if (!existing || review.round > existing.lastRound) {
        priorRoundMap.set(review.reviewer.id, {
          id: review.reviewer.id,
          name: review.reviewer.name,
          handle: review.reviewer.handle,
          email: review.reviewer.email,
          lastRound: review.round,
        });
      }
    }
  }
  const priorRoundReviewers = Array.from(priorRoundMap.values());

  const reviewerSuggestions =
    permissions.isEditor && canAssign
      ? await findReviewerCandidates({
          keywords,
          authorId: manuscript.authorId,
          excludeIds: manuscript.reviews
            .filter(
              (review) =>
                review.round === manuscript.round ||
                Boolean(review.conflictDeclaredAt),
            )
            .map((review) => review.reviewer.id),
        })
      : [];

  const publishedHref =
    manuscript.status === "PUBLISHED" && manuscript.venue.isPublished
      ? `/${manuscript.venue.type === "JOURNAL" ? "sbj" : "sbc"}/${manuscript.venue.slug}/article/${manuscript.id}`
      : null;

  return (
    <main>
      <Link
        href="/workspace/editorial"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        prefetch={false}
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Editorial desk
      </Link>

      <header className="mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <ManuscriptStatusBadge status={manuscript.status} />
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {manuscript.venue.type === "JOURNAL" ? "Journal" : "Conference"}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {manuscript.venue.name}
          </span>
        </div>
        <h1 className="sb-heading mt-2 text-2xl wrap-break-word">{manuscript.title}</h1>
        <div className="mt-1 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          {showAuthors ? (
            <Link
              href={`/scholars/${manuscript.author.id}`}
              className="inline-flex shrink-0 items-center gap-2 rounded-full hover:text-slate-950 hover:underline dark:hover:text-slate-100"
              prefetch={false}
            >
              <span className="h-8 w-8 overflow-hidden rounded-full border border-(--card-border) bg-slate-100 dark:bg-slate-800">
                <UserAvatar src={manuscript.author.avatarUrl} name={manuscript.author.name} email={manuscript.author.email} />
              </span>
              <span className="font-medium">{manuscript.author.name ?? manuscript.author.email}</span>
            </Link>
          ) : null}
          <p>
            {showAuthors
              ? null
              : `Anonymous submission (${REVIEW_MODEL_LABELS[manuscript.venue.reviewModel]})`}
            {" · submitted "}
            <LocalDate date={manuscript.createdAt} />
            {` · ${manuscript.round === 0 ? "initial submission" : `revision round ${manuscript.round}`}`}
            {` · ${completedReports} completed ${completedReports === 1 ? "report" : "reports"}`}
          </p>
        </div>
        {permissions.isEditor ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Your seat:{" "}
            {permissions.isAdmin
              ? "platform administrator"
              : permissions.roles
                  .map((role) => EDITORIAL_ROLE_LABELS[role])
                  .join(" · ")}
          </p>
        ) : (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            You are an assigned reviewer. Only your own report is visible here.
          </p>
        )}
        {publishedHref ? (
          <Link
            href={publishedHref}
            className="sb-button-primary mt-4 inline-flex items-center gap-1.5"
            prefetch={false}
          >
            View published article
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </header>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          {canReport && permissions.isReviewer && ownTask?.conflictDeclaredAt ? (
            <section aria-labelledby="recusal-heading" className="sb-card">
              <h2 id="recusal-heading" className="text-base font-semibold text-slate-950 dark:text-slate-50">
                Review recusal recorded
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                You declared a conflict and cannot submit a report for this manuscript. The editorial desk has been notified.
              </p>
            </section>
          ) : null}

          {canReport &&
          permissions.isReviewer &&
          !ownTask?.conflictDeclaredAt &&
          ownTask?.invitationStatus === "DECLINED" ? (
            <section aria-labelledby="declined-heading" className="sb-card">
              <h2 id="declined-heading" className="text-base font-semibold text-slate-950 dark:text-slate-50">
                Review invitation declined
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                You declined this review request. The editorial desk has been notified and the manuscript files remain hidden.
              </p>
            </section>
          ) : null}

          {canReport &&
          permissions.isReviewer &&
          !ownTask?.conflictDeclaredAt &&
          ownTask?.invitationStatus === "INVITED" ? (
            <ReviewInvitationCard
              manuscriptId={manuscript.id}
              reviewModel={manuscript.venue.reviewModel}
            />
          ) : null}

          {canReport &&
          permissions.isReviewer &&
          !ownTask?.conflictDeclaredAt &&
          ownTask?.invitationStatus === "ACCEPTED" ? (
            <section aria-labelledby="report-heading" className="sb-card">
              <h2
                id="report-heading"
                className="text-base font-semibold text-slate-950 dark:text-slate-50"
              >
                Your report
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                The author sees that a report landed and the decision letter, not
                your name or this text.
              </p>
              <div className="mt-4">
                <ReviewReportForm
                  manuscriptId={manuscript.id}
                  initial={
                    ownTask
                      ? {
                          score: ownTask.score,
                          decision: ownTask.decision,
                          comments: reviewReportBody(ownTask.inlineComments),
                          isCompleted: ownTask.isCompleted,
                        }
                      : undefined
                  }
                />
              </div>
              <ReviewConflictForm manuscriptId={manuscript.id} />
            </section>
          ) : null}

          {permissions.isReviewer && !ownTask && priorTask ? (
            <section aria-labelledby="prior-round-heading" className="sb-card">
              <h2
                id="prior-round-heading"
                className="text-base font-semibold text-slate-950 dark:text-slate-50"
              >
                Prior-round review record
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                You reviewed {priorTask.round === 0 ? "the initial submission" : `round ${priorTask.round}`}.
                {manuscript.round > priorTask.round
                  ? ` Revision round ${manuscript.round} has been submitted and is currently awaiting a new invitation from the editor. You will receive a notification if invited to review the revision.`
                  : ""}
              </p>
            </section>
          ) : null}

          {showAuthors ? (
          <section aria-labelledby="authors-heading" className="sb-card">
            <h2
              id="authors-heading"
              className="text-base font-semibold text-slate-950 dark:text-slate-50"
            >
              Authors
            </h2>
            <ol className="mt-3 space-y-2">
              {authors.map((author, index) => (
                <li key={`${author.name}-${index}`} className="text-sm">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {author.name}
                  </span>
                  {index === 0 ? (
                    <span className="ml-2 rounded-full border border-(--card-border) px-2 py-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Corresponding
                    </span>
                  ) : null}
                  {author.affiliation ? (
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {author.affiliation}
                    </span>
                  ) : null}
                  {author.orcid ? (
                    <a
                      className="block text-xs text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                      href={`https://orcid.org/${author.orcid}`}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      ORCID {author.orcid}
                    </a>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
          ) : (
            <section aria-labelledby="authors-hidden-heading" className="sb-card">
              <h2
                id="authors-hidden-heading"
                className="text-base font-semibold text-slate-950 dark:text-slate-50"
              >
                Authors
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                {manuscript.venue.reviewModel === "DOUBLE_BLIND"
                  ? "This venue operates double-blind peer review. Author names and affiliations are hidden from reviewers."
                  : "Author identities are withheld until you accept the review invitation."}
              </p>
            </section>
          )}

          <section aria-labelledby="abstract-heading" className="sb-card">
            <h2
              id="abstract-heading"
              className="text-base font-semibold text-slate-950 dark:text-slate-50"
            >
              Abstract
            </h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-700 dark:text-slate-300">
              {manuscript.abstract || "No abstract recorded."}
            </p>
            {keywords.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {keywords.map((keyword) => (
                  <li
                    className="rounded-full border border-(--card-border) px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300"
                    key={keyword}
                  >
                    {keyword}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {[
            ["Funding", manuscript.fundingStatement],
            ["Data and code availability", manuscript.dataAvailabilityStatement],
            ["Ethics approval and consent", manuscript.ethicsStatement],
            ["Competing interests", manuscript.competingInterests],
            ["AI use", manuscript.aiUseStatement],
          ].some(([, value]) => Boolean(value)) ? (
            <section aria-labelledby="declarations-heading" className="sb-card">
              <h2 id="declarations-heading" className="text-base font-semibold text-slate-950 dark:text-slate-50">
                Research integrity declarations
              </h2>
              <dl className="mt-3 divide-y divide-(--card-border)">
                {[
                  ["Funding", manuscript.fundingStatement],
                  ["Data and code availability", manuscript.dataAvailabilityStatement],
                  ["Ethics approval and consent", manuscript.ethicsStatement],
                  ["Competing interests", manuscript.competingInterests],
                  ["AI use", manuscript.aiUseStatement],
                ].map(([label, value]) => value ? (
                  <div className="py-3 first:pt-0 last:pb-0" key={label}>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-700 dark:text-slate-300">{value}</dd>
                  </div>
                ) : null)}
              </dl>
            </section>
          ) : null}

          <section aria-labelledby="files-heading" className="sb-card">
            <h2
              id="files-heading"
              className="text-base font-semibold text-slate-950 dark:text-slate-50"
            >
              Files
            </h2>
            {blindLeaks.length > 0 ? (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
              >
                <p className="font-semibold">Blind-check warning</p>
                <p className="mt-0.5">
                  The filename {blindLeaks.join(", ")} may reveal an author&apos;s identity under double-blind review. Request an anonymized filename before sharing with reviewers.
                </p>
              </div>
            ) : null}
            {!showFiles ? (
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                {ownTask?.conflictDeclaredAt
                  ? "File access is disabled because you declared a conflict on this submission."
                  : ownTask?.invitationStatus === "DECLINED"
                    ? "File access is disabled because you declined this review invitation."
                    : "Accept the review invitation above to access the manuscript PDF."}
              </p>
            ) : (
            <ul className="mt-3 space-y-3">
              {manuscript.files.length === 0 ? (
                <li className="text-sm text-slate-500 dark:text-slate-400">
                  No file was uploaded.
                </li>
              ) : null}
              {manuscript.files
                .filter((file) => permissions.isEditor || file.kind === "MANUSCRIPT")
                .map((file) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--card-border) p-3"
                  key={file.id}
                >
                  <div className="min-w-0">
                    <p className="break-all text-sm font-medium text-slate-900 dark:text-slate-100">
                      {file.fileName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatManuscriptFileKind(file.kind)}
                      {` · round ${file.round}`}
                      {formatFileSize(file.sizeBytes)
                        ? ` · ${formatFileSize(file.sizeBytes)}`
                        : ""}
                      {" · "}
                      <LocalDate date={file.createdAt} />
                    </p>
                  </div>
                  <a
                    className="sb-button-soft inline-flex items-center gap-1.5 text-xs"
                    href={`/api/manuscripts/${manuscript.id}/file?fileId=${file.id}`}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {file.kind === "PRODUCTION_SOURCE" ? "Open file" : "Open PDF"}
                  </a>
                </li>
              ))}
            </ul>
            )}
          </section>

          {permissions.isEditor ? (
            <section aria-labelledby="reports-heading" className="sb-card">
              <h2
                id="reports-heading"
                className="text-base font-semibold text-slate-950 dark:text-slate-50"
              >
                Reports
              </h2>
              {visibleReviews.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  No reviewer has been assigned yet.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-(--card-border)">
                  {visibleReviews.map((review) => {
                    const body = reviewReportBody(review.inlineComments);
                    return (
                      <li className="py-3 first:pt-0 last:pb-0" key={review.id}>
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {review.reviewer.name ?? review.reviewer.email}
                            {review.reviewer.handle ? (
                              <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                                @{review.reviewer.handle}
                              </span>
                            ) : null}
                            {review.reviewer.name ? (
                              <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                                · {review.reviewer.email}
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {review.conflictDeclaredAt ? (
                              <>Recused <LocalDate date={review.conflictDeclaredAt} /></>
                            ) : review.invitationStatus === "DECLINED" ? (
                              <>Declined {review.respondedAt ? <LocalDate date={review.respondedAt} /> : ""}</>
                            ) : review.isCompleted ? (
                              <>Reported {review.completedAt ? <LocalDate date={review.completedAt} /> : ""}</>
                            ) : review.invitationStatus === "ACCEPTED" ? (
                              <>
                                Accepted {review.respondedAt ? <LocalDate date={review.respondedAt} /> : ""}
                                {review.dueAt ? (
                                  <>
                                    {" · due "}
                                    <LocalDate date={review.dueAt} />
                                  </>
                                ) : " · awaiting report"}
                              </>
                            ) : (
                              <>
                                Invited <LocalDate date={review.assignedAt} />
                                {review.dueAt ? (
                                  <>
                                    {" · due "}
                                    <LocalDate date={review.dueAt} />
                                  </>
                                ) : " · awaiting response"}
                              </>
                            )}
                          </p>
                        </div>
                        {review.conflictDeclaredAt ? (
                          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                            Conflict: {review.conflictReason}
                          </p>
                        ) : null}
                        {review.invitationStatus === "DECLINED" && review.declineReason ? (
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            Declined: {review.declineReason}
                          </p>
                        ) : null}
                        {review.isCompleted && !review.conflictDeclaredAt ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                              Score {review.score ?? "—"}/10
                            </span>
                            {review.decision ? (
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${RECOMMENDATION_BADGE_CLASSES[review.decision]}`}
                              >
                                {REVIEW_DECISION_LABELS[review.decision]}
                              </span>
                            ) : null}
                            {review.round > 0 ? (
                              <span className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                                Round {review.round}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {body ? (
                          <details
                            className="group mt-2.5 rounded-xl border border-(--card-border) bg-slate-50/50 p-3 dark:bg-slate-900/40"
                          >
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                              <span>
                                Review report ({body.length.toLocaleString()} characters)
                              </span>
                              <ChevronDown
                                className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180"
                                aria-hidden="true"
                              />
                            </summary>
                            <p className="mt-2 whitespace-pre-line border-t border-(--card-border) pt-2.5 text-sm leading-6 text-slate-700 dark:text-slate-300">
                              {body}
                            </p>
                          </details>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {permissions.isEditor ? (
            <section aria-labelledby="decision-heading" className="sb-card">
              <h2
                id="decision-heading"
                className="text-base font-semibold text-slate-950 dark:text-slate-50"
              >
                Decision
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Accepting or rejecting needs at least one completed report. A
                paper that never reached review is desk rejected instead.
              </p>
              <div className="mt-4">
                <DecisionPanel
                  manuscriptId={manuscript.id}
                  options={decisionOptions}
                  reviewSnippets={reviewSnippets}
                />
              </div>
            </section>
          ) : null}

          {permissions.isEditor &&
          !hasEditorialRecusal &&
          (manuscript.status === "ACCEPTED_JOURNAL" ||
            manuscript.status === "ACCEPTED_PROCEDINGS") ? (
            <CameraReadyUploadPanel
              manuscriptId={manuscript.id}
              mode="editor"
              hasCameraReady={manuscript.files.some((file) => file.kind === "CAMERA_READY")}
              proofApprovedAt={manuscript.proofApprovedAt}
            />
          ) : null}

          {permissions.isEditor ? (
            <EditorialNotesPanel manuscriptId={manuscript.id} notes={editorialNotes} />
          ) : null}

          {permissions.isEditor && manuscript.status === "PUBLISHED" ? (
            <section aria-labelledby="integrity-heading" className="sb-card">
              <h2 id="integrity-heading" className="text-base font-semibold text-slate-950 dark:text-slate-50">Publication integrity</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Published work is not silently edited. Record a correction, retraction, or expression of concern as an immutable public notice.</p>
              {manuscript.publicationNotices.length > 0 ? <ul className="mt-3 space-y-2">{manuscript.publicationNotices.map((notice) => <li key={notice.id} className="rounded-lg border border-(--card-border) p-3 text-sm"><strong>{notice.type.replace(/_/g, " ")}</strong> · {notice.title}</li>)}</ul> : null}
              <div className="mt-4"><PublicationNoticeForm manuscriptId={manuscript.id} /></div>
            </section>
          ) : null}

          <section aria-labelledby="timeline-heading" className="sb-card">
            <h2
              id="timeline-heading"
              className="text-base font-semibold text-slate-950 dark:text-slate-50"
            >
              Timeline
            </h2>
            <ol className="mt-4 space-y-4">
              {manuscript.events
                .filter(
                  (event) =>
                    event.type !== "EDITORIAL_NOTE" &&
                    (permissions.isEditor ||
                      ![
                        "REVIEW_ASSIGNED",
                        "REVIEW_INVITATION_ACCEPTED",
                        "REVIEW_INVITATION_DECLINED",
                        "REVIEW_SUBMITTED",
                        "REVIEW_RECUSAL_DECLARED",
                        "EDITORIAL_RECUSAL_DECLARED",
                      ].includes(event.type)),
                )
                .map((event) => (
                <li className="flex gap-3" key={event.id}>
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-400"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {event.type === "STATUS_CHANGED" && event.toStatus
                        ? `Status changed to ${MANUSCRIPT_STATUS_LABELS[event.toStatus]}`
                        : MANUSCRIPT_EVENT_LABELS[event.type]}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <LocalDate date={event.createdAt} />
                      {event.actor?.name ? ` · ${event.actor.name}` : " · Peer review"}
                    </p>
                    {event.note ? <TimelineNote note={event.note} /> : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          {permissions.isEditor ? (
            <section aria-labelledby="recusal-heading" className="sb-card">
              <h2 id="recusal-heading" className="text-base font-semibold text-slate-950 dark:text-slate-50">
                Editorial conflict
              </h2>
              {hasEditorialRecusal ? (
                <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                  You recused from this manuscript on <LocalDate date={manuscript.editorialRecusals[0].createdAt} />. Assignment, decision, and publication controls are disabled for your seat.
                </p>
              ) : (
                <EditorialRecusalForm manuscriptId={manuscript.id} />
              )}
            </section>
          ) : null}

          {permissions.isEditor ? (
            <section aria-labelledby="assign-heading" className="sb-card">
              <h2
                id="assign-heading"
                className="text-base font-semibold text-slate-950 dark:text-slate-50"
              >
                Reviewers
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {manuscript.reviews.length === 0
                  ? "No reviewer yet."
                  : `${manuscript.reviews.length} assigned, ${completedReports} reported.`}
              </p>
              <div className="mt-4">
                <AssignReviewerPanel
                  disabledReason={
                    hasEditorialRecusal
                      ? "You recused from this manuscript and cannot assign its reviewers."
                      : canAssign
                      ? undefined
                      : `A ${MANUSCRIPT_STATUS_LABELS[manuscript.status].toLowerCase()} manuscript cannot take a new reviewer.`
                  }
                  manuscriptId={manuscript.id}
                  priorRoundReviewers={priorRoundReviewers}
                  currentRound={manuscript.round}
                  suggestions={reviewerSuggestions}
                />
              </div>
            </section>
          ) : null}

          {manuscript.status === "PUBLISHED" && permissions.isEditor ? (
            <DoiPanel
              canMint={canMintDoi}
              configured={zenodoConfigured}
              doi={manuscript.doi}
              manuscriptId={manuscript.id}
              status={manuscript.doiStatus}
            />
          ) : null}

          <section aria-labelledby="details-heading" className="sb-card">
            <h2
              id="details-heading"
              className="text-base font-semibold text-slate-950 dark:text-slate-50"
            >
              Details
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <DetailRow label="Venue" value={manuscript.venue.name} />
              <DetailRow
                label="Type"
                value={manuscript.venue.type === "JOURNAL" ? "Journal" : "Conference"}
              />
              <DetailRow label="Submitted" value={<LocalDate date={manuscript.createdAt} />} />
              <DetailRow
                label="Round"
                value={manuscript.round === 0 ? "Initial" : String(manuscript.round)}
              />
              {manuscript.volume !== null ? (
                <DetailRow
                  label="Volume"
                  value={
                    manuscript.issue !== null
                      ? `${manuscript.volume}(${manuscript.issue})`
                      : String(manuscript.volume)
                  }
                />
              ) : null}
              {manuscript.firstPage ? (
                <DetailRow
                  label="Pages"
                  value={
                    manuscript.lastPage
                      ? `${manuscript.firstPage}–${manuscript.lastPage}`
                      : manuscript.firstPage
                  }
                />
              ) : null}
              {manuscript.publishedAt ? (
                <DetailRow
                  label="Published"
                  value={formatDate(manuscript.publishedAt)}
                />
              ) : null}
              {manuscript.doi ? (
                <DetailRow label="DOI" value={manuscript.doi} />
              ) : null}
            </dl>
          </section>
        </aside>
      </div>
    </main>
  );
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  if (!value) return null;

  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="text-right font-medium text-slate-900 dark:text-slate-100">
        {value}
      </dd>
    </div>
  );
}
