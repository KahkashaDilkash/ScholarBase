import { ClipboardList, Share2 } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { CommentSection } from "@/components/interactions/CommentSection";
import { RichContent } from "@/components/content/RichContent";
import { createClient } from "@/utils/supabase/server";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import {
  deleteSurvey,
  getSurvey,
  getSurveyResponse,
} from "@/app/actions/surveys";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { SurveyResponseForm } from "@/components/surveys/SurveyResponseForm";
import { SurveyOwnerControls } from "@/components/surveys/SurveyOwnerControls";
import { SurveyQrCode } from "@/components/surveys/SurveyQrCode";
import { parseSkipLogic, parseColumnLabels } from "@/lib/surveys/logic";

const PRIVACY_LABELS: Record<string, string> = {
  ANONYMOUS: "Anonymous",
  NON_ANONYMOUS: "Non-anonymous",
  HYBRID: "Hybrid",
};

import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const survey = await getSurvey(id).catch(() => null);
  if (!survey) {
    return buildNoindexMetadata("Removed content");
  }
  return buildMetadata({
    title: survey.title,
    description: survey.description || `Research survey: ${survey.title}.`,
    path: `/surveys/${survey.id}`,
    type: "article",
    publishedTime: survey.createdAt,
    modifiedTime: survey.editedAt,
    section: "Research Survey",
  });
}

const SurveyDetailPage = async ({
  params,
}: {
  params: Promise<{ id: string }>;
}) => {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const survey = await getSurvey(id, user?.id);

  if (!survey) {
    const removed = await getModeratorDeletedContent("survey", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/surveys"
        backLabel="Back to Research Survey"
        entityId={removed.id}
        module="RESEARCH_SURVEY"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="survey"
      />
    );
  }

  const response = user ? await getSurveyResponse(id, user.id) : null;
  const hasResponded = !!response;
  const isGuest = !user;

  const userVote =
    (survey.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;

  const related = await getRelatedContent("RESEARCH_SURVEY", survey.id);

  const isOwner = user?.id === survey.author?.id;
  const isOpen = survey.status === "OPEN";

  // Deserialize JSON columns so the client form receives plain typed arrays.
  const responseQuestions = survey.questions.map((q) => ({
    ...q,
    skipLogic: parseSkipLogic(q.skipLogic),
    columnLabels: parseColumnLabels(q.columnLabels),
  }));

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.researchSurvey,
              path: `/surveys/${survey.id}`,
              name: survey.title,
              description: survey.description || survey.title,
              author: {
                name: survey.author?.name,
                path: survey.author?.id ? `/scholars/${survey.author.id}` : null,
              },
              datePublished: survey.createdAt,
              dateModified: survey.editedAt,
              extra: { genre: "Research survey" },
            }),
            buildBreadcrumbList([
              { name: "Research Survey", path: "/surveys" },
              { name: survey.title, path: `/surveys/${survey.id}` },
            ]),
          ]}
        />
      }
      relatedContent={
        <RelatedContent key="related-surveys" title="Related surveys" items={related} />
      }
      isFrozen={survey.isFrozen ?? false}
      frozenEntityId={survey.id}
      frozenModule="RESEARCH_SURVEY"
      frozenEntityType="POST"
      frozenOwnerId={survey.author?.id ?? null}
      frozenHasActiveAppeal={survey.hasActiveAppeal ?? false}
      backHref="/surveys"
      backLabel="Back to Research Survey"
      bodyClassName="sb-card min-w-0 w-full overflow-x-clip p-3 sm:p-6 md:p-8"
      authorHref={`/scholars/${survey.author?.id}`}
      authorName={survey.author?.name || "Scholar"}
      authorHandle={survey.author?.handle || undefined}
      authorAvatarUrl={survey.author?.avatarUrl || undefined}
      authorVerified={!!survey.author?.institutionVerifiedAt}
      managementControls={
        isOwner ? (
          <OwnerActionsDropdown
            editHref={`/surveys/${survey.id}/edit`}
            onDelete={async () => {
              "use server";
              const res = await deleteSurvey(survey.id);
              if (res?.success === false) return res;
              return { redirect: "/surveys", invalidateQueries: [["surveys"]] };
            }}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        ) : null
      }
      authorId={survey.author?.id}
      isFollowing={
        (survey.author as { followers?: { followerId: string }[] })?.followers
          ?.length
          ? true
          : false
      }
      currentUserId={user?.id}
      createdDate={survey.createdAt}
      editedDate={
        survey.editedAt && survey.editedAt > survey.createdAt
          ? survey.editedAt
          : undefined
      }
      footerVoteButton={
        <VoteButton
          targetId={survey.id}
          module="RESEARCH_SURVEY"
          initialTotalVotes={survey.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={survey.isFrozen === true}
          targetId={survey.id}
          module="RESEARCH_SURVEY"
          initialTotalBookmarks={survey.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(survey.bookmarks) && survey.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/surveys/${survey.id}#comments`}
      footerCommentsCount={survey.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={survey.id}
          entityType="POST"
          module="RESEARCH_SURVEY"
          ownerId={survey.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={survey.isFrozen}
          hasActiveAppeal={survey.hasActiveAppeal}
        />
      }
      discussion={
        <CommentSection
          locked={survey.isFrozen ?? false}
          comments={survey.comments}
          totalComments={survey.totalComments}
          targetId={survey.id}
          module="survey"
          currentUserId={user?.id || null}
          postAuthorId={survey.author?.id}
        />
      }
    >
      <div className="mb-4 flex items-center gap-2">
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            isOpen ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
          }`}
        >
          {isOpen ? "Open" : "Closed"}
        </span>
        <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
          {PRIVACY_LABELS[survey.privacy] || survey.privacy}
        </span>
        <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-semibold text-purple-700">
          {survey.totalResponses} Response
          {survey.totalResponses !== 1 ? "s" : ""}
        </span>
        {!survey.loginRequired && (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
            No sign-in required
          </span>
        )}
      </div>

      <h1 className="min-w-0 max-w-full wrap-break-word pe-1 text-lg font-bold text-slate-950 mb-1.5 sm:mb-2 sm:text-xl md:text-2xl">
        {survey.title}
      </h1>

      {survey.description && (
        <RichContent
          content={survey.description}
          className="text-slate-800 leading-relaxed mb-4 sm:mb-6"
        />
      )}

      {/* Survey questions count & overview */}
      <div className="mb-4 sm:mb-6 flex flex-col gap-2 rounded-xl border border-slate-100/50 bg-slate-50/50 p-3 sm:p-4 text-xs sm:text-sm font-semibold text-slate-600 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300">
        <div className="flex items-center gap-2">
          <ClipboardList className="w-5 h-5" />
          {survey.totalQuestions} Question
          {survey.totalQuestions !== 1 ? "s" : ""}
        </div>
        <div className="flex items-center gap-2">
          <ClipboardList className="w-5 h-5" />
          {survey.totalBlocks} Section
          {survey.totalBlocks !== 1 ? "s" : ""}
        </div>
      </div>

      {/* Owner actions */}
      {isOwner && (
        <SurveyOwnerControls
          surveyId={survey.id}
          initialStatus={survey.status as "OPEN" | "CLOSED"}
          initialShareData={Boolean(survey.shareData)}
        />
      )}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 dark:border-blue-900/50 dark:bg-blue-950/20">
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Invite respondents</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {survey.loginRequired
              ? "Scan or share the ScholarBase survey link."
              : "Anyone with the link can respond without an account."}
          </p>
        </div>
        <SurveyQrCode surveyId={survey.id} surveyTitle={survey.title} />
      </div>

      {survey.shareData && (
        <div className="mb-6 flex flex-col gap-2 rounded-xl border border-slate-100/50 bg-slate-50/50 p-3 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 sm:p-4 sm:text-sm">
          <Link
            prefetch={false}
            href={`/surveys/${survey.id}/results`}
            className="flex items-center gap-2 text-blue-600 transition-colors hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200"
          >
            <Share2 className="h-5 w-5" />
            <span className="font-medium">Data sharing is enabled — results are available</span>
          </Link>
        </div>
      )}

      {/* Survey Response Form */}
      {isOpen && (
        <div className="mt-8 border-t border-slate-200 pt-8">
          <h2 className="text-xl font-bold text-slate-950 mb-6">
            {hasResponded ? "Update Your Response" : "Fill Out This Survey"}
          </h2>
          <SurveyResponseForm
            key={response?.id ?? "no-response"}
            surveyId={survey.id}
            questions={responseQuestions}
            blocks={survey.blocks ?? []}
            privacy={survey.privacy}
            hasResponded={hasResponded}
            response={response}
            consentRequired={survey.consentRequired === true}
            consentText={survey.consentText}
            isGuest={isGuest}
            loginRequired={survey.loginRequired}
          />
        </div>
      )}

      {!isOpen && (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center">
          <p className="text-slate-500 font-medium">
            This survey is closed for responses.
          </p>
          {survey.shareData && (
            <Link
              prefetch={false}
              href={`/surveys/${survey.id}/results`}
              className="mt-2 inline-block text-sm font-semibold text-blue-600 hover:text-blue-800"
            >
              View Results →
            </Link>
          )}
        </div>
      )}
    </DetailPageCardShell>
  );
};

export default SurveyDetailPage;
