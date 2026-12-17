import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getExamSubjectsWithUnits } from "@/app/actions/exam-prep";
import { buildNoindexMetadata } from "@/lib/seo";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { QuestionComposer } from "@/components/exam-prep/QuestionComposer";

export const metadata: Metadata = buildNoindexMetadata("Post Practice Question");

export default async function AddExamQuestionPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login?next=/learn/add");
  }

  const subjects = await getExamSubjectsWithUnits();

  return (
    <CreateOrEditPageShell
      title="Post a Practice / PYQ Question"
      description="Share an official previous year or conceptual question with graphs, tables, and a clear original explanation."
      backHref="/learn?tab=questions"
      backLabel="Back to Question Bank"
    >
      {subjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
          Exam subjects are currently unavailable. Please check database migrations or try again shortly.
        </div>
      ) : (
        <QuestionComposer subjects={subjects} />
      )}
    </CreateOrEditPageShell>
  );
}
