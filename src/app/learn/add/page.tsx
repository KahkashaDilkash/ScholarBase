import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getExamSubjectsWithUnits } from "@/app/actions/exam-prep";
import { buildNoindexMetadata } from "@/lib/seo";
import { resolveLearnBackLink, withReturnTo } from "@/lib/exam-prep/navigation";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { QuestionComposer } from "@/components/exam-prep/QuestionComposer";

export const metadata: Metadata = buildNoindexMetadata("Post Practice Question");

export default async function AddExamQuestionPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { returnTo } = await searchParams;
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(withReturnTo("/learn/add", returnTo))}`);
  }

  const subjects = await getExamSubjectsWithUnits();
  const backLink = resolveLearnBackLink(
    returnTo,
    "/learn?tab=questions",
    "Back to Question Bank",
  );

  return (
    <CreateOrEditPageShell
      title="Post a Practice / PYQ Question"
      description="Share an official previous year or conceptual question with graphs, tables, and a clear original explanation."
      backHref={backLink.href}
      backLabel={backLink.label}
    >
      {subjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
          Exam subjects are currently unavailable. Please check database migrations or try again shortly.
        </div>
      ) : (
        <QuestionComposer subjects={subjects} cancelHref={backLink.href} />
      )}
    </CreateOrEditPageShell>
  );
}
