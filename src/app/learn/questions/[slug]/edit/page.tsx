import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import {
  getExamQuestionBySlugOrId,
  getExamSubjectsWithUnits,
} from "@/app/actions/exam-prep";
import { isUserAdmin } from "@/lib/auth";
import { buildNoindexMetadata } from "@/lib/seo";
import { normalizeQuestionOptions } from "@/lib/exam-prep/validation";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { QuestionComposer } from "@/components/exam-prep/QuestionComposer";

export const metadata: Metadata = buildNoindexMetadata("Edit Practice Question");

export default async function EditExamQuestionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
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
      title="Edit Practice Question"
      description="Fix the stem, options, answer key, unit tag, or explanation. The question URL and discussion stay intact."
      backHref={`/learn/questions/${question.slug}`}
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
            explanation: question.explanation,
          }}
        />
      )}
    </CreateOrEditPageShell>
  );
}
