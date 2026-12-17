import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";
import ListPageShell from "@/components/layout/ListPageShell";
import { ExamsList } from "@/components/exams/ExamsList";
import { getTrendingExams } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { getExams } from "@/app/actions/exams";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";
import { EXAMS_ADD_PATH, EXAMS_BASE_PATH } from "@/lib/exams/routes";
import { EXAM_FILTERS, EXAM_SORTS } from "@/lib/list-filters/modules";
import {
  parseFilterParams,
  serializeFilterValues,
} from "@/lib/list-filters/parse";
import { DEFAULT_SORT } from "@/lib/list-filters/types";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.exams.title,
  description: SEO_PAGES.exams.description,
  path: SEO_PAGES.exams.path,
  section: SEO_PAGES.exams.section,
});

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : undefined;
  const tab = typeof params.tab === "string" ? params.tab : undefined;
  const initialFilters = parseFilterParams(EXAM_FILTERS, params);
  const requestedSort = typeof params.sort === "string" ? params.sort : "";
  const initialSort = EXAM_SORTS.some(
    (option) => option.value === requestedSort,
  )
    ? requestedSort
    : DEFAULT_SORT;
  const appliedSort = initialSort === DEFAULT_SORT ? undefined : initialSort;

  return (
    <ListPageShell
      title={LIST_PAGE_TEXT.exams.title}
      description={LIST_PAGE_TEXT.exams.description}
      addHref={EXAMS_ADD_PATH}
      addLabel="+ Post Exam Update"
      tab={tab}
      enableTrending={true}
      allHref={EXAMS_BASE_PATH}
      trendingHref={`${EXAMS_BASE_PATH}?tab=trending`}
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const user = await getCurrentUser();
            const items =
              (await getTrendingExams()) as unknown as TrendingItem[];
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
          key={`${q ?? ""}|${serializeFilterValues(initialFilters)}|${initialSort}`}
          fetcher={async () => {
            const user = await getCurrentUser();
            const exams = await getExams(
              q ?? "",
              10,
              undefined,
              initialFilters,
              appliedSort,
            );
            return { exams, userId: user?.id };
          }}
        >
          {({ exams, userId }) => (
            <ExamsList
              exams={exams}
              initialQuery={q ?? ""}
              currentUserId={userId}
              initialFilters={initialFilters}
              initialSort={initialSort}
            />
          )}
        </AsyncListRegion>
      }
    />
  );
}
