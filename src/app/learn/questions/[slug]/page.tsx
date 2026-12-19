import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  deleteExamQuestion,
  getExamQuestionBySlugOrId,
} from "@/app/actions/exam-prep";
import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import { SEO_PAGES } from "@/constants/seo";
import { buildBreadcrumbList, plainText } from "@/lib/schema";
import { buildQaPageJsonLd } from "@/lib/exam-prep/jsonld";
import { EXAM_TYPE_LABELS, QUESTION_TYPE_LABELS } from "@/lib/exam-prep/syllabus";
import { JsonLd } from "@/components/seo/JsonLd";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import { CommentSection } from "@/components/interactions/CommentSection";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { isUserAdmin, getCurrentUser } from "@/lib/auth";
import { QuestionPracticeClient } from "@/components/exam-prep/QuestionPracticeClient";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedExamQuestions } from "@/lib/exam-prep/related";
import {
  resolveLearnBackLink,
  sanitizeLearnReturnTo,
  withReturnTo,
} from "@/lib/exam-prep/navigation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const user = await getCurrentUser();
  const question = await getExamQuestionBySlugOrId(slug, user?.id).catch(() => null);
  if (!question) {
    return buildNoindexMetadata("Question not found");
  }

  const examLabel = EXAM_TYPE_LABELS[question.examType];
  const stemSummary = plainText(question.stem, 90) ?? "Practice Question";
  const title = `${stemSummary} | ${examLabel} ${question.subject.name}`;
  const description =
    plainText(question.explanation, 155) ??
    plainText(question.stem, 155) ??
    `${examLabel} ${question.subject.name} solved previous year question and discussion.`;

  const meta = buildMetadata({
    title,
    description,
    path: `/learn/questions/${question.slug}`,
    type: "article",
    section: SEO_PAGES.learn.section,
    keywords: [
      examLabel,
      question.subject.name,
      question.unit?.title ?? "",
      question.topic ?? "",
      "PYQ",
      "Solved Question",
    ].filter(Boolean),
  });

  if (!question.isIndexable) {
    return {
      ...meta,
      robots: { index: false, follow: true },
    };
  }
  return meta;
}

export default async function ExamQuestionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const [{ slug }, { returnTo: rawReturnTo }] = await Promise.all([params, searchParams]);
  const returnTo = sanitizeLearnReturnTo(rawReturnTo);
  const backLink = resolveLearnBackLink(
    returnTo,
    "/learn?tab=questions",
    "Back to Question Bank",
  );
  const user = await getCurrentUser();

  const question = await getExamQuestionBySlugOrId(slug, user?.id).catch(
    () => null,
  );

  if (!question) {
    const removed = await getModeratorDeletedContent("examQuestion", { id: slug });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref={backLink.href}
        backLabel={backLink.label}
        entityId={removed.id}
        module="EXAM_QUESTION"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={removed.hasActiveAppeal}
        noun="practice question"
      />
    );
  }

  const userVote = question.votes?.[0]?.voteType ?? null;
  const isOwner = Boolean(user && user.id === question.author?.id);
  // Only pay for the admin lookup when the viewer is not the author.
  const isAdmin = user && !isOwner ? await isUserAdmin(user.id) : false;
  const relatedQuestions = await getRelatedExamQuestions(question);
  const examLabel = EXAM_TYPE_LABELS[question.examType];
  const answerList = question.answers ?? [];
  const topCommunityAnswer = answerList[0];
  const answerSummary =
    question.explanation ??
    topCommunityAnswer?.content ??
    (question.answerStatus === "DROPPED"
      ? "Dropped question by official final answer key."
      : `Correct Option: (${question.correctOptionIds.join(", ")})`);
  const suggestedAnswers =
    answerList.length > 0
      ? answerList.slice(0, 5).map((a) => ({
          text: a.content,
          upvoteCount: a.totalVotes,
          authorName: a.author?.name,
          dateCreated: a.createdAt,
        }))
      : question.comments.slice(0, 3).map((c) => ({
          text: c.content,
          upvoteCount: c.totalVotes,
          authorName: c.author?.name,
          dateCreated: c.createdAt,
        }));

  async function handleDelete() {
    "use server";
    const res = await deleteExamQuestion(question!.id);
    if (!res.success) return res;
    return { redirect: backLink.href };
  }

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildQaPageJsonLd({
              path: `/learn/questions/${question.slug}`,
              questionText: question.stem,
              answerText: answerSummary,
              upvoteCount: question.totalVotes,
              answerCount: Math.max(1, question.totalAnswers + question.totalComments),
              dateCreated: question.createdAt,
              authorName: question.author?.name,
              suggestedAnswers,
            }),
            buildBreadcrumbList([
              { name: "Learning Zone", path: "/learn" },
              {
                name: question.subject.name,
                path: `/learn/subjects/${question.subject.slug}`,
              },
              ...(question.unit
                ? [
                    {
                      name: `Unit ${question.unit.unitNumber}: ${question.unit.title}`,
                      path: `/learn?tab=questions&subject=${question.subject.slug}&unit=${question.unit.slug}`,
                    },
                  ]
                : []),
              {
                name: question.questionNumber
                  ? `Question ${question.questionNumber}`
                  : "Question",
                path: `/learn/questions/${question.slug}`,
              },
            ]),
          ]}
        />
      }
      isFrozen={question.isFrozen}
      frozenEntityId={question.id}
      frozenModule="EXAM_QUESTION"
      frozenEntityType="POST"
      frozenOwnerId={question.author?.id ?? question.authorId}
      frozenHasActiveAppeal={question.hasActiveAppeal}
      backHref={backLink.href}
      backLabel={backLink.label}
      authorHref={`/scholars/${question.author?.id ?? question.authorId}`}
      authorName={question.author?.name || "Scholar"}
      authorHandle={question.author?.handle || undefined}
      authorAvatarUrl={question.author?.avatarUrl || undefined}
      authorVerified={Boolean(question.author?.institutionVerifiedAt)}
      authorId={question.author?.id}
      isFollowing={Boolean(question.author?.followers?.length)}
      currentUserId={user?.id}
      createdDate={question.createdAt}
      editedDate={
        question.editedAt && question.editedAt > question.createdAt
          ? question.editedAt
          : undefined
      }
      managementControls={
        isOwner || isAdmin ? (
          <OwnerActionsDropdown
            editHref={withReturnTo(`/learn/questions/${question.slug}/edit`, returnTo)}
            editLabel="Edit"
            onDelete={handleDelete}
            isOwner={isOwner}
            isAdmin={isAdmin}
            deleteLabel="Delete"
          />
        ) : null
      }
      footerVoteButton={
        <VoteButton
          targetId={question.id}
          module="EXAM_QUESTION"
          initialTotalVotes={question.totalVotes}
          initialUserVote={userVote}
          isOwnContent={user?.id === question.author?.id}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={question.isFrozen}
          targetId={question.id}
          module="EXAM_QUESTION"
          initialTotalBookmarks={question.totalBookmarks ?? 0}
          initialIsBookmarked={
            Array.isArray(question.bookmarks) && question.bookmarks.length > 0
          }
        />
      }
      footerCommentsHref={`/learn/questions/${question.slug}#comments`}
      footerCommentsCount={question.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={question.id}
          entityType="POST"
          module="EXAM_QUESTION"
          ownerId={question.author?.id ?? null}
          currentUserId={user?.id ?? null}
          isFrozen={question.isFrozen}
          hasActiveAppeal={question.hasActiveAppeal}
        />
      }
      discussion={
        <CommentSection
          locked={question.isFrozen}
          comments={question.comments}
          totalComments={question.totalComments}
          targetId={question.id}
          module="examQuestion"
          currentUserId={user?.id || null}
          postAuthorId={question.author?.id}
        />
      }
      relatedContent={
        <RelatedContent
          key="similar-exam-questions"
          title="Similar questions"
          items={relatedQuestions}
        />
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
          {examLabel}
        </span>
        <Link
          href={`/learn/subjects/${question.subject.slug}`}
          className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          prefetch={false}
        >
          {question.subject.name}
        </Link>
        {question.unit ? (
          <Link
            href={`/learn?tab=questions&subject=${question.subject.slug}&unit=${question.unit.slug}`}
            className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            prefetch={false}
          >
            Unit {question.unit.unitNumber}: {question.unit.title}
          </Link>
        ) : null}
        {question.paper ? (
          <Link
            href={`/learn/papers/${question.paper.slug}`}
            className="rounded-full border border-slate-200 px-2.5 py-0.5 text-slate-600 hover:underline dark:border-slate-700 dark:text-slate-300"
            prefetch={false}
          >
            {question.paper.title}
            {question.questionNumber ? ` · Q${question.questionNumber}` : ""}
          </Link>
        ) : null}
        <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-slate-500 dark:border-slate-700">
          {QUESTION_TYPE_LABELS[question.questionType]}
        </span>
        {question.answerStatus === "UNANSWERED" ? (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            Needs Answer
          </span>
        ) : null}
      </div>

      <QuestionPracticeClient question={question} returnTo={returnTo} />
    </DetailPageCardShell>
  );
}
