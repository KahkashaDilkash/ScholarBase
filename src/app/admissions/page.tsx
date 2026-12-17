import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.admissions.title,
  description: SEO_PAGES.admissions.description,
  path: SEO_PAGES.admissions.path,
  section: SEO_PAGES.admissions.section,
});
import ListPageShell from "@/components/layout/ListPageShell";
import { AdmissionsList } from "@/components/admissions/AdmissionsList";
import { getTrendingAdmissions } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { getAdmissions } from "@/app/actions/admissions";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";
import { ADMISSION_FILTERS, ADMISSION_SORTS } from "@/lib/list-filters/modules";
import {
  parseFilterParams,
  serializeFilterValues,
} from "@/lib/list-filters/parse";
import { DEFAULT_SORT } from "@/lib/list-filters/types";

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function AdmissionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : undefined;
  const tab = typeof params.tab === "string" ? params.tab : undefined;
  const initialFilters = parseFilterParams(ADMISSION_FILTERS, params);
  const requestedSort = typeof params.sort === "string" ? params.sort : "";
  const initialSort = ADMISSION_SORTS.some(
    (option) => option.value === requestedSort,
  )
    ? requestedSort
    : DEFAULT_SORT;
  const appliedSort = initialSort === DEFAULT_SORT ? undefined : initialSort;
  // Auth is resolved lazily (no top-level await) so the ListPageShell
  // heading/tabs render instantly while the AsyncListRegion fetchers suspend.

  return (
    <ListPageShell
      title={LIST_PAGE_TEXT.admissions.title}
      description={LIST_PAGE_TEXT.admissions.description}
      addHref="/admissions/add"
      addLabel="+ Post Admission"
      tab={tab}
      enableTrending={true}
      allHref="/admissions"
      trendingHref="/admissions?tab=trending"
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const user = await getCurrentUser();
            const items =
              (await getTrendingAdmissions()) as unknown as TrendingItem[];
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
            const admissions = await getAdmissions(
              q ?? "",
              10,
              undefined,
              initialFilters,
              appliedSort,
            );
            return { admissions, userId: user?.id };
          }}
        >
          {({ admissions, userId }) => (
            <AdmissionsList
              admissions={admissions}
              currentUserId={userId}
              initialQuery={q ?? ""}
              initialFilters={initialFilters}
              initialSort={initialSort}
            />
          )}
        </AsyncListRegion>
      }
    />
  );
}
