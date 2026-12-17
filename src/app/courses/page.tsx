import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";
import ListPageShell from "@/components/layout/ListPageShell";
import { CoursesList } from "@/components/courses/CoursesList";
import { getCourses } from "@/app/actions/courses";
import { getTrendingCourses } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.courses.title,
  description: SEO_PAGES.courses.description,
  path: SEO_PAGES.courses.path,
  section: SEO_PAGES.courses.section,
});

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string }>;
}) {
  const { q, tab } = await searchParams;

  return (
    <ListPageShell
      title={LIST_PAGE_TEXT.courses.title}
      description={LIST_PAGE_TEXT.courses.description}
      addHref="/courses/add"
      addLabel="+ Add Course"
      tab={tab}
      enableTrending={true}
      allHref="/courses"
      trendingHref="/courses?tab=trending"
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const user = await getCurrentUser();
            const items =
              (await getTrendingCourses()) as unknown as TrendingItem[];
            return { items, userId: user?.id };
          }}
        >
          {({ items, userId }) => (
            <TrendingList items={items} currentUserId={userId ?? ""} />
          )}
        </AsyncListRegion>
      }
      all={
        <AsyncListRegion
          key={q}
          fetcher={async () => {
            const user = await getCurrentUser();
            const courses = await getCourses(q ?? "", 10);
            return { courses, userId: user?.id };
          }}
        >
          {({ courses, userId }) => (
            <CoursesList
              courses={courses}
              currentUserId={userId}
              initialQuery={q ?? ""}
            />
          )}
        </AsyncListRegion>
      }
    />
  );
}
