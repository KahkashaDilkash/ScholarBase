import { notFound } from "next/navigation";
import { CommentSection } from "@/components/interactions/CommentSection";
import { createClient } from "@/utils/supabase/server";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { deleteExam, getExam } from "@/app/actions/exams";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { Building2, Calendar } from "lucide-react";
import { RichContent } from "@/components/content/RichContent";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import type { Metadata } from "next";
import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { formatDate } from "@/utils/date";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";
import {
  examBadgeLabel,
  examDeadlinePrefix,
  examLinkActions,
} from "@/lib/exams/post-types";
import {
  EXAMS_BASE_PATH,
  examHref,
  examEditHref,
} from "@/lib/exams/routes";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const exam = await getExam(id).catch(() => null);
  if (!exam) {
    return buildNoindexMetadata("Removed content");
  }
  return buildMetadata({
    title: exam.title,
    description: exam.description.slice(0, 160),
    path: examHref(exam.id),
    type: "article",
  });
}

const ExamDetailPage = async ({
  params,
}: {
  params: Promise<{ id: string }>;
}) => {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const exam = await getExam(id, user?.id);

  if (!exam) {
    const removed = await getModeratorDeletedContent("exam", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref={EXAMS_BASE_PATH}
        backLabel="Back to Exam Updates"
        entityId={removed.id}
        module="EXAM"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="exam update"
      />
    );
  }

  const userVote =
    (exam.votes?.[0]?.voteType as "UPVOTE" | "DOWNVOTE" | null) ?? null;
  const links = examLinkActions(exam.postType, {
    notificationLink: exam.notificationLink,
    checkOrApplyLink: exam.checkOrApplyLink,
  });

  const related = await getRelatedContent("EXAM", exam.id);

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.exam,
              path: examHref(exam.id),
              name: exam.title,
              description: exam.description,
              author: {
                name: exam.author?.name,
                path: exam.author?.id ? `/scholars/${exam.author.id}` : null,
              },
              datePublished: exam.createdAt,
              dateModified: exam.editedAt,
              extra: { genre: "Exam notification or update" },
            }),
            buildBreadcrumbList([
              { name: "Exam Updates", path: EXAMS_BASE_PATH },
              { name: exam.title, path: examHref(exam.id) },
            ]),
          ]}
        />
      }
      relatedContent={
        <RelatedContent key="related-exams" title="Related exam updates" items={related} />
      }
      isFrozen={exam.isFrozen ?? false}
      frozenEntityId={exam.id}
      frozenModule="EXAM"
      frozenEntityType="POST"
      frozenOwnerId={exam.author?.id ?? null}
      frozenHasActiveAppeal={exam.hasActiveAppeal ?? false}
      backHref={EXAMS_BASE_PATH}
      backLabel="Back to Exam Updates"
      authorHref={`/scholars/${exam.author?.id}`}
      authorName={exam.author?.name || "Scholar"}
      authorHandle={exam.author?.handle || undefined}
      authorAvatarUrl={exam.author?.avatarUrl || undefined}
      authorVerified={!!exam.author?.institutionVerifiedAt}
      managementControls={
        user?.id === exam.author?.id ? (
          <OwnerActionsDropdown
            editHref={examEditHref(exam.id)}
            onDelete={async () => {
              "use server";
              const res = await deleteExam(exam.id);
              if (res?.success === false) return res;
              return {
                redirect: EXAMS_BASE_PATH,
                invalidateQueries: [["exams"]],
              };
            }}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        ) : null
      }
      authorId={exam.author?.id}
      isFollowing={
        (exam.author as { followers?: { followerId: string }[] })?.followers
          ?.length
          ? true
          : false
      }
      currentUserId={user?.id}
      createdDate={exam.createdAt}
      editedDate={
        exam.editedAt && exam.editedAt > exam.createdAt
          ? exam.editedAt
          : undefined
      }
      footerVoteButton={
        <VoteButton
          targetId={exam.id}
          module="EXAM"
          initialTotalVotes={exam.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === exam.author?.id}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={exam.isFrozen === true}
          targetId={exam.id}
          module="EXAM"
          initialTotalBookmarks={exam.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(exam.bookmarks) && exam.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`${examHref(exam.id)}#comments`}
      footerCommentsCount={exam.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={exam.id}
          entityType="POST"
          module="EXAM"
          ownerId={exam.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={exam.isFrozen}
          hasActiveAppeal={exam.hasActiveAppeal}
        />
      }
      discussion={
        <CommentSection
          locked={exam.isFrozen ?? false}
          comments={exam.comments}
          totalComments={exam.totalComments}
          targetId={exam.id}
          module="exam"
          currentUserId={user?.id || null}
          postAuthorId={exam.author?.id}
        />
      }
    >
      <div className="mb-4 flex items-center gap-2">
        <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
          {examBadgeLabel(exam.postType)}
        </span>
        {exam.category && (
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {exam.category}
          </span>
        )}
      </div>

      <h1 className="mb-1.5 sm:mb-2 min-w-0 max-w-full text-lg sm:text-xl md:text-2xl font-bold text-slate-950 wrap-anywhere">
        {exam.title}
      </h1>

      <RichContent
        content={exam.description}
        className="text-slate-800 leading-relaxed mb-4 sm:mb-6"
      />

      {(exam.conductingBody || exam.session || exam.deadline) && (
        <div className="mb-4 sm:mb-6 flex flex-col gap-2 rounded-xl border border-slate-100/50 bg-slate-50/50 p-3 sm:p-4 text-xs sm:text-sm font-semibold text-slate-600 dark:bg-[#020617] dark:border-slate-700 dark:text-slate-300">
          {exam.conductingBody && (
            <div className="flex min-w-0 items-start gap-2 wrap-anywhere">
              <Building2 className="mt-0.5 h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">
                Conducting Body: {exam.conductingBody}
              </span>
            </div>
          )}
          {exam.deadline && (
            <div className="flex min-w-0 items-start gap-2 wrap-anywhere">
              <Calendar className="mt-0.5 h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">
                {examDeadlinePrefix(exam.postType)}: {formatDate(exam.deadline)}
              </span>
            </div>
          )}
          {exam.session && (
            <div className="flex min-w-0 items-start gap-2 wrap-anywhere">
              <Calendar className="mt-0.5 h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">Session: {exam.session}</span>
            </div>
          )}
        </div>
      )}

      {(links.primary || links.secondary) && (
        <div className="flex gap-3 sm:gap-4 mb-6 sm:mb-8">
          {links.primary && (
            <SafeExternalLink
              url={links.primary.href}
              className="flex-1 sb-button-primary"
            >
              {links.primary.label}
            </SafeExternalLink>
          )}
          {links.secondary && (
            <SafeExternalLink
              url={links.secondary.href}
              className="flex-1 sb-button-soft"
            >
              {links.secondary.label}
            </SafeExternalLink>
          )}
        </div>
      )}
    </DetailPageCardShell>
  );
};

export default ExamDetailPage;
