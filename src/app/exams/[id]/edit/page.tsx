import type { Metadata } from "next";
import { buildNoindexMetadata } from "@/lib/seo";
import prisma from "@/lib/db";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import ExamForm from "@/components/exams/ExamForm";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { EDIT_PAGE_TEXT } from "@/constants/seo";
import { examHref } from "@/lib/exams/routes";

export const metadata: Metadata = buildNoindexMetadata(
  "Edit Exam Update - ScholarBase",
);

export default async function EditExamPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireCurrentUser(
    "You must be logged in to edit this exam post.",
  );

  const exam = await prisma.exam.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      postType: true,
      category: true,
      conductingBody: true,
      session: true,
      deadline: true,
      description: true,
      notificationLink: true,
      checkOrApplyLink: true,
      authorId: true,
    },
  });

  if (!exam) {
    notFound();
  }

  if (exam.authorId !== user.id) {
    throw new Error("You are not authorized to edit this exam post.");
  }

  return (
    <CreateOrEditPageShell
      title={EDIT_PAGE_TEXT.exams.title}
      description={EDIT_PAGE_TEXT.exams.description}
      backHref={examHref(exam.id)}
      backLabel="Cancel and Back to Exam Update"
    >
      <ExamForm
        mode="edit"
        examId={exam.id}
        initialValues={{
          title: exam.title,
          postType: exam.postType,
          category: exam.category ?? "",
          conductingBody: exam.conductingBody ?? "",
          session: exam.session ?? "",
          deadline: exam.deadline
            ? exam.deadline.toISOString().slice(0, 10)
            : "",
          description: exam.description,
          notificationLink: exam.notificationLink ?? "",
          checkOrApplyLink: exam.checkOrApplyLink ?? "",
        }}
      />
    </CreateOrEditPageShell>
  );
}
