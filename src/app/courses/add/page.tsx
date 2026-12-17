import type { Metadata } from "next";
import CourseForm from "@/components/courses/CourseForm";
import CreateOrEditPageShell from "@/components/layout/CreateOrEditPageShell";
import { SEO_CREATE_PAGES, CREATE_PAGE_TEXT } from "@/constants/seo";

export const metadata: Metadata = {
  title: SEO_CREATE_PAGES.courses.title,
  description: SEO_CREATE_PAGES.courses.description,
  robots: { index: true, follow: true },
};

export default function NewCoursePage() {
  return (
    <CreateOrEditPageShell
      title={CREATE_PAGE_TEXT.courses.title}
      description={CREATE_PAGE_TEXT.courses.description}
      backHref="/courses"
      backLabel="Back to Research Courses"
    >
      <CourseForm mode="create" />
    </CreateOrEditPageShell>
  );
}
