import { getCurrentUser } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { CommentSection } from "@/components/interactions/CommentSection";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { getJournalById } from "../../actions/journals";
import { deleteJournal } from "@/app/actions/journals";
import {
  getJournalReviewMeta,
  getJournalReviews,
} from "@/app/actions/journalReviews";
import { JournalRatingSection } from "@/components/journals/JournalRatingSection";
import { JournalHeaderActions } from "@/components/journals/JournalHeaderActions";
import { JournalReviewsSection } from "@/components/journals/JournalReviewsSection";
import { RichContent } from "@/components/content/RichContent";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";

import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import RelatedContent from "@/components/content/RelatedContent";
import { AnalyzedPaperCardItem } from "@/components/synth/AnalyzedPaperCardItem";
import { getRelatedContent } from "@/lib/semantic/related";
import { getTopAnalyzedPapersForJournal } from "@/lib/synth/papers";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";
import { formatIssn } from "@/lib/publishing/identifiers";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const user = await getCurrentUser();
  const journal = await getJournalById(id, user?.id).catch(() => null);
  if (!journal) {
    return buildNoindexMetadata("Removed content");
  }
  return buildMetadata({
    title: journal.title,
    description: (
      journal.about ||
      `${journal.title}${journal.publisher ? ` by ${journal.publisher}` : ""}${journal.issn ? ` (ISSN ${journal.issn})` : ""}`
    ).replace(/<[^>]*>/g, " "),
    path: `/journal-finder/${journal.id}`,
    type: "article",
    publishedTime: journal.createdAt,
    modifiedTime: journal.editedAt,
    section: "Journal Finder",
  });
}

const JournalDetailPage = async ({
  params,
}: {
  params: Promise<{ id: string }>;
}) => {
  const { id } = await params;
  const user = await getCurrentUser();

  const journal = await getJournalById(id, user?.id);

  if (!journal) {
    const removed = await getModeratorDeletedContent("journal", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/journal-finder"
        backLabel="Back to Journal Finder"
        entityId={removed.id}
        module="JOURNAL"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="journal"
      />
    );
  }

  // Journal Reviews (mirrors the supervisor recommendations flow). Aggregates
  // are materialized on the Journal; the meta call adds the per-star split and
  // the viewer's own review id + rating (for the "+ Review" / "Edit Review" CTA).
  // ONE review is fetched: the carousel pages the rest in through the arrow.
  const [reviewMeta, initialReviews, related, analyzedPapers] = await Promise.all([
    getJournalReviewMeta(id),
    getJournalReviews(id, 0, 1),
    getRelatedContent("JOURNAL", id),
    getTopAnalyzedPapersForJournal(id, 6),
  ]);

  const j = journal;
  const hasImportedJournalDetails = Boolean(
    j.doajJournalUrl ||
      j.doajSubjects ||
      j.doajKeywords ||
      j.doajAcceptedLanguages ||
      j.doajLicense ||
      j.doajReviewProcess ||
      j.doajHasPlagiarismScreening !== null ||
      j.doajAverageWeeksToPublication !== null ||
      j.doajHasApc !== null ||
      j.doajHasWaiverPolicy !== null ||
      j.doajHasOtherFees !== null ||
      j.doajPreservationServices ||
      j.doajApcAmount ||
      j.doajDataVersion ||
      j.doajLicenseTermsUrl ||
      j.doajReviewProcessUrl ||
      j.doajEditorialBoardUrl ||
      j.doajAuthorInstructionsUrl ||
      j.doajApcInformationUrl ||
      j.doajWaiverPolicyUrl ||
      j.doajOtherFeesInformationUrl ||
      j.aboutSourceUrl ||
      j.scopusCoverage ||
      j.scopusDiscontinuedTitles ||
      j.scopusLanguages ||
      j.scopusOpenAccessStatus ||
      j.scopusSourceUrl ||
      j.scopusSubjectAreas.length > 0 ||
      j.scopusSubjectCodes.length > 0 ||
      j.scimagoCategories.length > 0 ||
      j.scimagoAreas.length > 0 ||
      j.scimagoHIndex !== null ||
      j.scimagoOpenAccess !== null ||
      j.scimagoOpenAccessDiamond !== null ||
      j.sjrSourceUrl ||
      j.abdcFieldOfResearch ||
      j.abdcJournalStartYear !== null ||
      j.jcrImpactFactor !== null ||
      j.jcrDisciplines.length > 0 ||
      j.jcrCategoryQuartiles.length > 0 ||
      j.jcrTotalCitations !== null,
  );
  const userVote =
    (j.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;

  async function handleDelete() {
    "use server";
    const res = await deleteJournal(j.id);
    if (res?.success === false) return res;
    return { redirect: "/journal-finder", invalidateQueries: [["journals"]] };
  }

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.journal,
              path: `/journal-finder/${j.id}`,
              name: j.title,
              description: j.about || j.title,
              author:
                j.isAnonymous || !j.author?.name
                  ? null
                  : {
                      name: j.author.name,
                      path: j.author.id ? `/scholars/${j.author.id}` : null,
                    },
              datePublished: j.createdAt,
              dateModified: j.editedAt,
              extra: {
                ...(j.issn
                  ? {
                      identifier: {
                        "@type": "PropertyValue",
                        propertyID: "ISSN",
                        value: j.issn,
                      },
                    }
                  : {}),
                ...(j.publisher
                  ? {
                      publisher: {
                        "@type": "Organization",
                        name: j.publisher,
                      },
                    }
                  : {}),
                ...(j.website ? { sameAs: [j.website] } : {}),
              },
            }),
            buildBreadcrumbList([
              { name: "Journal Finder", path: "/journal-finder" },
              { name: j.title, path: `/journal-finder/${j.id}` },
            ]),
          ]}
        />
      }
      relatedContent={
        <>
          {analyzedPapers.length > 0 && (
            <section
              aria-labelledby="journal-analyzed-papers-heading"
              className="mb-8 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="journal-analyzed-papers-heading"
                  className="text-lg font-bold text-slate-950 dark:text-slate-50"
                >
                  Analyzed Top-Tier Papers in {j.title}
                </h2>
                <Link
                  href={`/synth/papers?journalId=${encodeURIComponent(j.id)}`}
                  className="text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400"
                  prefetch={false}
                >
                  View all analyzed papers &rarr;
                </Link>
              </div>
              <div className="space-y-3">
                {analyzedPapers.map((paper) => (
                  <AnalyzedPaperCardItem key={paper.id} paper={paper} compact />
                ))}
              </div>
            </section>
          )}
          <RelatedContent key="related-journals" title="Related journals" items={related} />
        </>
      }
      preservedContent={
        <>
          <JournalRatingSection
            journalId={j.id}
            initialCount={reviewMeta.totalCount}
            initialVisibleCount={reviewMeta.visibleCount}
            initialAvgRating={reviewMeta.avgRating}
            initialDistribution={reviewMeta.ratingDistribution}
          />

          <JournalReviewsSection
            journalId={j.id}
            initialReviews={initialReviews}
            initialCount={reviewMeta.totalCount}
            initialVisibleCount={reviewMeta.visibleCount}
            initialRatingSum={j.ratingSum}
            initialDistribution={reviewMeta.ratingDistribution.reduce(
              (acc, row) => ({ ...acc, [row.stars]: row.count }),
              {} as Record<number, number>,
            )}
            currentUserId={user?.id ?? undefined}
            hasUserReview={reviewMeta.hasUserReview}
            userReviewId={reviewMeta.userReviewId ?? undefined}
          />
        </>
      }
      isFrozen={j.isFrozen ?? false}
      frozenEntityId={j.id}
      frozenModule="JOURNAL"
      frozenEntityType="POST"
      frozenOwnerId={j.author?.id ?? null}
      frozenHasActiveAppeal={j.hasActiveAppeal ?? false}
      backHref="/journal-finder"
      backLabel="Back to Journal Finder"
      authorHref={j.isAnonymous ? undefined : `/scholars/${j.author?.id}`}
      authorName={j.isAnonymous ? "Anonymous Scholar" : j.author?.name || "Scholar"}
      authorHandle={j.isAnonymous ? undefined : j.author?.handle || undefined}
      authorAvatarUrl={j.isAnonymous ? null : j.author?.avatarUrl || undefined}
      authorVerified={!j.isAnonymous && !!j.author?.institutionVerifiedAt}
      authorId={j.isAnonymous ? undefined : j.author?.id}
      isFollowing={j.isAnonymous ? false : !!j.author?.followers?.length}
      currentUserId={user?.id}
      createdDate={j.createdAt}
      editedDate={
        j.editedAt && j.editedAt > j.createdAt ? j.editedAt : undefined
      }
      footerVoteButton={
        <VoteButton
          targetId={j.id}
          module="JOURNAL"
          initialTotalVotes={j.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === j.author?.id}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={j.isFrozen === true}
          targetId={j.id}
          module="JOURNAL"
          initialTotalBookmarks={j.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(j.bookmarks) && j.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/journal-finder/${j.id}#comments`}
      footerCommentsCount={j.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={j.id}
          entityType="POST"
          module="JOURNAL"
          ownerId={j.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={j.isFrozen}
          hasActiveAppeal={j.hasActiveAppeal}
        />
      }
      discussion={
        <CommentSection
          locked={j.isFrozen ?? false}
          comments={j.comments}
          totalComments={j.totalComments}
          targetId={j.id}
          module="journal"
          currentUserId={user?.id ?? null}
          postAuthorId={j.isAnonymous ? undefined : j.author?.id}
        />
      }
    >
      <div className="mb-4 flex w-full min-w-0 flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 flex-1">
          {j.isAnonymous ? (
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
              Anonymous journal
            </p>
          ) : null}
          <h1 className="max-w-full text-lg sm:text-xl md:text-2xl font-bold text-slate-950 wrap-anywhere">
            {j.title}
          </h1>
        </div>
        <div className="flex w-full shrink-0 justify-start sm:w-auto sm:justify-end">
          <JournalHeaderActions
            journalId={j.id}
            isJournalOwner={user?.id === j.author?.id}
            journalEditHref={`/journal-finder/${j.id}/edit`}
            onDeleteJournal={handleDelete}
            initialHasReview={reviewMeta.hasUserReview}
            initialUserReviewId={reviewMeta.userReviewId}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-4 mb-4 sm:mb-6">
        {j.subjectArea && (
          <div className="metric-card bg-indigo-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Subject Area
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
              {j.subjectArea}
            </p>
          </div>
        )}
        {j.publisher && (
          <div className="metric-card bg-cyan-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Publisher
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
              {j.publisher}
            </p>
          </div>
        )}
        {j.issn && (
          <div className="metric-card bg-rose-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              ISSN-L
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
              {formatIssn(j.issn) || j.issn}
            </p>
          </div>
        )}
        {j.printIssn && (
          <div className="metric-card bg-rose-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Print ISSN
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
              {formatIssn(j.printIssn) || j.printIssn}
            </p>
          </div>
        )}
        {j.electronicIssn && (
          <div className="metric-card bg-rose-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Electronic ISSN
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 wrap-anywhere">
              {formatIssn(j.electronicIssn) || j.electronicIssn}
            </p>
          </div>
        )}
        {j.openAlexDoajListed && (
          <div className="metric-card bg-teal-50">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-900 dark:text-slate-100">
              DOAJ
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Listed
            </p>
          </div>
        )}
        {j.impactFactor != null &&
          j.impactFactor !== j.jcrImpactFactor && (
          <div className="metric-card bg-amber-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              {j.jcrImpactFactor !== null
                ? "Curated Impact Factor"
                : "Impact Factor"}
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.impactFactor}
            </p>
          </div>
        )}
        {j.jcrImpactFactor !== null && (
          <div className="metric-card bg-amber-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Journal Impact Factor (JCR)
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.jcrImpactFactor}
              {j.jcrYear ? ` (${j.jcrYear})` : ""}
            </p>
          </div>
        )}
        {j.scopusQuartile && j.scopusQuartile !== "NONE" && (
          <div className="metric-card bg-emerald-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Scopus Quartile
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.scopusQuartile}
            </p>
          </div>
        )}
        {j.scopusIndexStatus !== "UNKNOWN" && (
          <div className="metric-card bg-emerald-50">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-900 dark:text-slate-100">
              Scopus Coverage
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {j.scopusIndexStatus === "VERIFIED"
                ? "Active"
                : j.scopusIndexStatus === "STALE"
                  ? "Discontinued"
                  : j.scopusIndexStatus}
              {j.scopusDataVersion ? ` (${j.scopusDataVersion})` : ""}
            </p>
          </div>
        )}
        {j.abdcRanking && j.abdcRanking !== "NONE" && (
          <div className="metric-card bg-purple-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              ABDC Ranking
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.abdcRanking.replace("_STAR", "*")}
              {j.abdcYear ? ` (${j.abdcYear})` : ""}
            </p>
          </div>
        )}
        {j.wosIndex && j.wosIndex !== "NONE" && (
          <div className="metric-card bg-blue-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Web of Science Index
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.wosIndex}
            </p>
          </div>
        )}
        {j.wosQuartile && j.wosQuartile !== "NONE" && (
          <div className="metric-card bg-sky-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              Web of Science Quartile
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.wosQuartile}
            </p>
          </div>
        )}
        {j.sjrQuartile && j.sjrQuartile !== "NONE" && (
          <div className="metric-card bg-orange-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              SJR Quartile
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.sjrQuartile}
              {j.sjrYear ? ` (${j.sjrYear})` : ""}
            </p>
          </div>
        )}
        {j.sjrScore != null && (
          <div className="metric-card bg-orange-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              SJR Score
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.sjrScore}
              {j.sjrYear ? ` (${j.sjrYear})` : ""}
            </p>
          </div>
        )}
        {j.citeScore != null && (
          <div className="metric-card bg-teal-50">
            <p className="text-xs text-slate-900 dark:text-slate-100 font-medium uppercase tracking-wider">
              CiteScore
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {j.citeScore}
            </p>
          </div>
        )}
        {j.jcrQuartile !== "NONE" && (
          <div className="metric-card bg-amber-50">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-900 dark:text-slate-100">
              JCR Quartile
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {j.jcrQuartile}
              {j.jcrYear ? ` (${j.jcrYear})` : ""}
            </p>
          </div>
        )}
      </div>

      {hasImportedJournalDetails && (
        <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:mt-6 sm:p-5">
          <h2 className="text-base font-semibold text-slate-950 sm:text-lg">
            Journal information
          </h2>
          <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {j.jcrDisciplines.length > 0 && (
              <div>
                <dt className="font-medium text-slate-600">JCR disciplines</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.jcrDisciplines.join(", ")}
                </dd>
              </div>
            )}
            {j.jcrCategoryQuartiles.length > 0 && (
              <div>
                <dt className="font-medium text-slate-600">
                  JCR category quartiles
                </dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.jcrCategoryQuartiles
                    .map((entry) => entry.replace("|", " — "))
                    .join("; ")}
                </dd>
              </div>
            )}
            {j.jcrTotalCitations !== null && (
              <div>
                <dt className="font-medium text-slate-600">
                  JCR total citations
                </dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.jcrTotalCitations.toLocaleString()}
                </dd>
              </div>
            )}
            {j.doajSubjects && (
              <div>
                <dt className="font-medium text-slate-600">DOAJ subjects</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">{j.doajSubjects}</dd>
              </div>
            )}
            {j.doajKeywords && (
              <div>
                <dt className="font-medium text-slate-600">Keywords</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">{j.doajKeywords}</dd>
              </div>
            )}
            {j.doajAcceptedLanguages && (
              <div>
                <dt className="font-medium text-slate-600">Languages accepted</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.doajAcceptedLanguages}
                </dd>
              </div>
            )}
            {j.doajLicense && (
              <div>
                <dt className="font-medium text-slate-600">License</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">{j.doajLicense}</dd>
              </div>
            )}
            {j.doajReviewProcess && (
              <div>
                <dt className="font-medium text-slate-600">Review process</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.doajReviewProcess}
                </dd>
              </div>
            )}
            {j.doajHasPlagiarismScreening !== null && (
              <div>
                <dt className="font-medium text-slate-600">
                  Plagiarism screening
                </dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.doajHasPlagiarismScreening
                    ? "Reported"
                    : "No screening reported"}
                </dd>
              </div>
            )}
            {j.doajAverageWeeksToPublication !== null && (
              <div>
                <dt className="font-medium text-slate-600">
                  Average submission-to-publication time
                </dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.doajAverageWeeksToPublication} weeks
                </dd>
              </div>
            )}
            {j.doajHasApc !== null && (
              <div>
                <dt className="font-medium text-slate-600">Article processing charge</dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.doajHasApc
                    ? `APC listed${j.doajApcAmount ? `: ${j.doajApcAmount}` : ""}`
                    : "No APC listed"}
                </dd>
              </div>
            )}
            {j.doajHasWaiverPolicy !== null && (
              <div>
                <dt className="font-medium text-slate-600">Waiver policy</dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.doajHasWaiverPolicy
                    ? "Available"
                    : "No waiver policy reported"}
                </dd>
              </div>
            )}
            {j.doajHasOtherFees !== null && (
              <div>
                <dt className="font-medium text-slate-600">Other publication fees</dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.doajHasOtherFees ? "Reported" : "None reported"}
                </dd>
              </div>
            )}
            {j.doajPreservationServices && (
              <div>
                <dt className="font-medium text-slate-600">Preservation services</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.doajPreservationServices}
                </dd>
              </div>
            )}
            {j.scopusCoverage && (
              <div>
                <dt className="font-medium text-slate-600">Scopus coverage years</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scopusCoverage}
                </dd>
              </div>
            )}
            {j.scopusDiscontinuedTitles && (
              <div>
                <dt className="font-medium text-slate-600">
                  Former titles in Scopus
                </dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scopusDiscontinuedTitles}
                </dd>
              </div>
            )}
            {j.scopusLanguages && (
              <div>
                <dt className="font-medium text-slate-600">Scopus source languages</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scopusLanguages}
                </dd>
              </div>
            )}
            {j.scopusOpenAccessStatus && (
              <div>
                <dt className="font-medium text-slate-600">Scopus open access status</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scopusOpenAccessStatus}
                </dd>
              </div>
            )}
            {j.scopusSubjectAreas.length > 0 && (
              <div>
                <dt className="font-medium text-slate-600">Scopus subject areas</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scopusSubjectAreas.join(", ")}
                </dd>
              </div>
            )}
            {j.scopusSubjectCodes.length > 0 && (
              <div>
                <dt className="font-medium text-slate-600">Scopus ASJC codes</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scopusSubjectCodes.join(", ")}
                </dd>
              </div>
            )}
            {j.scimagoCategories.length > 0 && (
              <div>
                <dt className="font-medium text-slate-600">SCImago categories</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scimagoCategories.join(", ")}
                </dd>
              </div>
            )}
            {j.scimagoAreas.length > 0 && (
              <div>
                <dt className="font-medium text-slate-600">SCImago subject areas</dt>
                <dd className="mt-0.5 wrap-break-word text-slate-900">
                  {j.scimagoAreas.join(", ")}
                </dd>
              </div>
            )}
            {j.scimagoHIndex !== null && (
              <div>
                <dt className="font-medium text-slate-600">SCImago H-index</dt>
                <dd className="mt-0.5 text-slate-900">{j.scimagoHIndex}</dd>
              </div>
            )}
            {j.scimagoOpenAccess !== null && (
              <div>
                <dt className="font-medium text-slate-600">SCImago open access</dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.scimagoOpenAccess ? "Yes" : "No"}
                </dd>
              </div>
            )}
            {j.scimagoOpenAccessDiamond !== null && (
              <div>
                <dt className="font-medium text-slate-600">
                  SCImago diamond open access
                </dt>
                <dd className="mt-0.5 text-slate-900">
                  {j.scimagoOpenAccessDiamond ? "Yes" : "No"}
                </dd>
              </div>
            )}
            {j.abdcFieldOfResearch && (
              <div>
                <dt className="font-medium text-slate-600">ABDC field of research code</dt>
                <dd className="mt-0.5 text-slate-900">{j.abdcFieldOfResearch}</dd>
              </div>
            )}
            {j.abdcJournalStartYear !== null && (
              <div>
                <dt className="font-medium text-slate-600">Journal established</dt>
                <dd className="mt-0.5 text-slate-900">{j.abdcJournalStartYear}</dd>
              </div>
            )}
          </dl>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-blue-700">
            {[
              [j.doajJournalUrl, "DOAJ journal page"],
              [j.doajAuthorInstructionsUrl, "Author instructions"],
              [j.doajEditorialBoardUrl, "Editorial board"],
              [j.doajReviewProcessUrl, "Review process"],
              [j.doajLicenseTermsUrl, "License terms"],
              [j.doajApcInformationUrl, "APC information"],
              [j.doajWaiverPolicyUrl, "Waiver policy"],
              [j.doajOtherFeesInformationUrl, "Other fees"],
              [j.aboutSourceUrl, "Aims and scope"],
              [j.scopusSourceUrl, "Scopus source record"],
              [j.sjrSourceUrl, "SCImago source record"],
              [j.jcrSourceUrl, "Journal Citation Reports"],
            ]
              .filter(
                (entry): entry is [string, string] =>
                  typeof entry[0] === "string" && Boolean(entry[0]),
              )
              .map(([url, label]) => (
                <SafeExternalLink key={label} url={url} className="underline">
                  {label}
                </SafeExternalLink>
              ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Source data is matched by ISSN. DOAJ edition: {j.doajDataVersion ?? "not recorded"};
            {" "}Scopus edition: {j.scopusDataVersion ?? "not recorded"};
            {" "}SCImago year: {j.sjrYear ?? "not recorded"}.
            {" "}JCR year: {j.jcrYear ?? "not recorded"}.
          </p>
        </section>
      )}

      {j.about && (
        <div className="mt-4 sm:mt-6">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 sm:mb-2">
            <h3 className="text-base font-semibold text-slate-950 sm:text-lg">
              About
            </h3>
            {j.aboutGeneratedAt && (
              <span className="text-xs text-slate-500">
                AI-generated summary; verify with the source
              </span>
            )}
          </div>
          <RichContent content={j.about} />
          {j.aboutGeneratedAt && j.aboutSourceUrl && (
            <SafeExternalLink
              url={j.aboutSourceUrl}
              className="mt-2 inline-flex text-xs font-medium text-blue-600 underline dark:text-blue-400"
            >
              Summary source
            </SafeExternalLink>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:gap-4">
        <SafeExternalLink
          url={j.website}
          className="flex-1 rounded-lg bg-slate-950 py-2.5 text-center text-xs font-semibold text-white transition-colors duration-200 hover:bg-slate-800 sm:text-sm"
        >
          View Website
        </SafeExternalLink>
        <Link
          href={`/synth/papers?journalId=${encodeURIComponent(j.id)}`}
          className="flex-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-center text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-500/20 sm:text-sm dark:text-sky-300"
          prefetch={false}
        >
          Browse Journal Papers →
        </Link>
      </div>
    </DetailPageCardShell>
  );
};

export default JournalDetailPage;
