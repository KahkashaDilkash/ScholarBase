import type { Metadata } from "next";
import ExamForm from "@/components/exams/ExamForm";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { SEO_CREATE_PAGES, CREATE_PAGE_TEXT } from "@/constants/seo";
import { EXAMS_BASE_PATH } from "@/lib/exams/routes";

export const metadata: Metadata = {
  title: SEO_CREATE_PAGES.exams.title,
  description: SEO_CREATE_PAGES.exams.description,
  robots: { index: true, follow: true },
};

export default function NewExamPage() {
  return (
    <CreateOrEditPageShell
      title={CREATE_PAGE_TEXT.exams.title}
      description={CREATE_PAGE_TEXT.exams.description}
      backHref={EXAMS_BASE_PATH}
      backLabel="Back to Exam Updates"
    >
      <ExamForm mode="create" />
    </CreateOrEditPageShell>
  );
}
