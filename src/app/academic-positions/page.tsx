import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.academicPositions.title,
  description: SEO_PAGES.academicPositions.description,
  path: SEO_PAGES.academicPositions.path,
  section: SEO_PAGES.academicPositions.section,
});
import ListPageShell from "@/components/layout/ListPageShell";
import { AcademicPositionsList } from "@/components/academic-positions/AcademicPositionsList";
import { getTrendingAcademicPositions } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { getAcademicPositions } from "@/app/actions/academic-positions";
import {
  ACADEMIC_POSITION_FILTERS,
  ACADEMIC_POSITION_SORTS,
} from "@/lib/list-filters/modules";
import {
  parseFilterParams,
  serializeFilterValues,
} from "@/lib/list-filters/parse";
import { DEFAULT_SORT } from "@/lib/list-filters/types";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function AcademicPositionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : undefined;
  const tab = typeof params.tab === "string" ? params.tab : undefined;
  const initialFilters = parseFilterParams(ACADEMIC_POSITION_FILTERS, params);
  const requestedSort = typeof params.sort === "string" ? params.sort : "";
  const initialSort = ACADEMIC_POSITION_SORTS.some(
    (option) => option.value === requestedSort,
  )
    ? requestedSort
    : DEFAULT_SORT;
  const appliedSort = initialSort === DEFAULT_SORT ? undefined : initialSort;

  return (
    <ListPageShell
      title={LIST_PAGE_TEXT.academicPositions.title}
      description={LIST_PAGE_TEXT.academicPositions.description}
      addHref="/academic-positions/add"
      addLabel="+ Post Position"
      tab={tab}
      enableTrending={true}
      allHref="/academic-positions"
      trendingHref="/academic-positions?tab=trending"
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const user = await getCurrentUser();
            const items =
              (await getTrendingAcademicPositions()) as unknown as TrendingItem[];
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
            const positions = await getAcademicPositions(
              q ?? "",
              10,
              undefined,
              initialFilters,
              appliedSort,
            );
            return { positions, userId: user?.id };
          }}
        >
          {({ positions, userId }) => (
            <AcademicPositionsList
              positions={positions}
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
