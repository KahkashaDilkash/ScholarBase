import type { Metadata } from "next";
import { buildNoindexMetadata } from "@/lib/seo";

export const metadata: Metadata = buildNoindexMetadata(
  "Edit Survey - ScholarBase",
);
import { notFound } from "next/navigation";
import SurveyForm from "@/components/surveys/SurveyForm";
import { createClient } from "@/utils/supabase/server";
import { getSurvey } from "@/app/actions/surveys";
import { parseSkipLogic, parseColumnLabels } from "@/lib/surveys/logic";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { EDIT_PAGE_TEXT } from "@/constants/seo";

export default async function EditSurveyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const survey = await getSurvey(id, user?.id);
  if (!survey) notFound();
  if (user?.id !== survey.author?.id) notFound();

  // Serialize dates for client component
  const serializedSurvey = {
    ...survey,
    createdAt: survey.createdAt.toISOString(),
    updatedAt: survey.editedAt?.toISOString() ?? survey.updatedAt.toISOString(),
    questions: survey.questions
      .filter((q) => q.archivedAt == null)
      .map((q) => ({
        ...q,
        skipLogic: parseSkipLogic(q.skipLogic),
        columnLabels: parseColumnLabels(q.columnLabels),
        createdAt: q.createdAt.toISOString(),
        updatedAt: q.editedAt?.toISOString() ?? q.updatedAt.toISOString(),
      })),
    comments: undefined,
    votes: undefined,
    author: undefined,
    totalVotes: survey.totalVotes ?? 0,
    totalComments: survey.totalComments ?? 0,
    totalResponses: survey.totalResponses ?? 0,
    totalQuestions: survey.totalQuestions ?? 0,
    totalBlocks: survey.totalBlocks ?? 0,
  };

  return (
    <CreateOrEditPageShell
      title={EDIT_PAGE_TEXT.surveys.title}
      description={EDIT_PAGE_TEXT.surveys.description}
      backHref={`/surveys/${id}`}
      backLabel="Back to Research Survey"
    >
      <SurveyForm mode="edit" initialData={serializedSurvey} />
    </CreateOrEditPageShell>
  );
}
