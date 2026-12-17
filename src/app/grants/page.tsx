import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.grants.title,
  description: SEO_PAGES.grants.description,
  path: SEO_PAGES.grants.path,
  section: SEO_PAGES.grants.section,
});
import ListPageShell from "@/components/layout/ListPageShell";
import { ResearchGrantsList } from "@/components/grants/ResearchGrantsList";
import { getTrendingGrants } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { getResearchGrants } from "@/app/actions/grants";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";
import {
  RESEARCH_GRANT_FILTERS,
  RESEARCH_GRANT_SORTS,
} from "@/lib/list-filters/modules";
import {
  parseFilterParams,
  serializeFilterValues,
} from "@/lib/list-filters/parse";
import { DEFAULT_SORT } from "@/lib/list-filters/types";

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function ResearchGrantsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : undefined;
  const tab = typeof params.tab === "string" ? params.tab : undefined;
  const initialFilters = parseFilterParams(RESEARCH_GRANT_FILTERS, params);
  const requestedSort = typeof params.sort === "string" ? params.sort : "";
  const initialSort = RESEARCH_GRANT_SORTS.some(
    (option) => option.value === requestedSort,
  )
    ? requestedSort
    : DEFAULT_SORT;
  const appliedSort = initialSort === DEFAULT_SORT ? undefined : initialSort;

  return (
    <ListPageShell
      title={LIST_PAGE_TEXT.grants.title}
      description={LIST_PAGE_TEXT.grants.description}
      addHref="/grants/add"
      addLabel="+ Add Research Grant"
      tab={tab}
      enableTrending={true}
      allHref="/grants"
      trendingHref="/grants?tab=trending"
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const user = await getCurrentUser();
            const items =
              (await getTrendingGrants()) as unknown as TrendingItem[];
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
            const grants = await getResearchGrants(
              q ?? "",
              10,
              undefined,
              initialFilters,
              appliedSort,
            );
            return { grants, userId: user?.id };
          }}
        >
          {({ grants, userId }) => (
            <ResearchGrantsList
              grants={grants}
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
