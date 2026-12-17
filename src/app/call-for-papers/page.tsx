import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.callForPapers.title,
  description: SEO_PAGES.callForPapers.description,
  path: SEO_PAGES.callForPapers.path,
  section: SEO_PAGES.callForPapers.section,
});
import ListPageShell from "@/components/layout/ListPageShell";
import { CallForPapersList } from "@/components/call-for-papers/CallForPapersList";
import { getTrendingCallForPapers } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { getCallForPapers } from "@/app/actions/call-for-papers";
import {
  CALL_FOR_PAPER_FILTERS,
  CALL_FOR_PAPER_SORTS,
} from "@/lib/list-filters/modules";
import {
  parseFilterParams,
  serializeFilterValues,
} from "@/lib/list-filters/parse";
import { DEFAULT_SORT } from "@/lib/list-filters/types";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function CallForPapersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : undefined;
  const tab = typeof params.tab === "string" ? params.tab : undefined;
  const initialFilters = parseFilterParams(CALL_FOR_PAPER_FILTERS, params);
  const requestedSort = typeof params.sort === "string" ? params.sort : "";
  const initialSort = CALL_FOR_PAPER_SORTS.some(
    (option) => option.value === requestedSort,
  )
    ? requestedSort
    : DEFAULT_SORT;
  const appliedSort = initialSort === DEFAULT_SORT ? undefined : initialSort;
  // Auth is resolved lazily (no top-level await) so the shell heading/tabs
  // render instantly while the AsyncListRegion fetchers suspend as needed.

  return (
    <ListPageShell
      title={LIST_PAGE_TEXT.callForPapers.title}
      description={LIST_PAGE_TEXT.callForPapers.description}
      addHref="/call-for-papers/add"
      addLabel="+ Add Call for Papers"
      tab={tab}
      enableTrending={true}
      allHref="/call-for-papers"
      trendingHref="/call-for-papers?tab=trending"
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const user = await getCurrentUser();
            const items =
              (await getTrendingCallForPapers()) as unknown as TrendingItem[];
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
            const callForPapers = await getCallForPapers(
              q ?? "",
              10,
              undefined,
              initialFilters,
              appliedSort,
            );
            return { callForPapers, userId: user?.id };
          }}
        >
          {({ callForPapers, userId }) => (
            <CallForPapersList
              callForPapers={callForPapers}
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
