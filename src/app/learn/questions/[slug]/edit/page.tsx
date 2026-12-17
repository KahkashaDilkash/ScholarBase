import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  getExamQuestionBySlugOrId,
  getExamSubjectsWithUnits,
} from "@/app/actions/exam-prep";
import { isUserAdmin, getCurrentUser } from "@/lib/auth";
import { buildNoindexMetadata } from "@/lib/seo";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { QuestionComposer } from "@/components/exam-prep/QuestionComposer";
import { sanitizeLearnReturnTo, withReturnTo } from "@/lib/exam-prep/navigation";

export const metadata: Metadata = buildNoindexMetadata("Edit Practice Question");

export default async function EditExamQuestionPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const [{ slug }, { returnTo: rawReturnTo }] = await Promise.all([params, searchParams]);
  const returnTo = sanitizeLearnReturnTo(rawReturnTo);
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/learn/questions/${slug}/edit`)}`);
  }

  const question = await getExamQuestionBySlugOrId(slug, user.id).catch(
    () => null,
  );
  if (!question) notFound();

  const isOwner = question.authorId === user.id;
  const isAdmin = isOwner ? false : await isUserAdmin(user.id);
  if (!isOwner && !isAdmin) notFound();

  const subjects = await getExamSubjectsWithUnits();
  const options = normalizeQuestionOptions(question.options).map(
    ({ id, label, text }) => ({ id, label, text }),
  );

  return (
    <CreateOrEditPageShell
      title="Edit"
      description="Fix the stem, options, answer key, unit tag, or explanation. The question URL and discussion stay intact."
      backHref={withReturnTo(`/learn/questions/${question.slug}`, returnTo)}
      backLabel="Back to Question"
    >
      {subjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
          Exam subjects are currently unavailable. Please check database
          migrations or try again shortly.
        </div>
      ) : (
        <QuestionComposer
          subjects={subjects}
          initialQuestion={{
            id: question.id,
            slug: question.slug,
            subjectId: question.subjectId,
            unitId: question.unitId,
            questionType: question.questionType,
            topic: question.topic,
            stem: question.stem,
            options,
            correctOptionIds: question.correctOptionIds,
            answerStatus: question.answerStatus,
            explanation: question.explanation,
          }}
        />
      )}
    </CreateOrEditPageShell>
  );
}
