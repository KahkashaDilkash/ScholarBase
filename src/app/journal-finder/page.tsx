import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES, LIST_PAGE_TEXT } from "@/constants/seo";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.journals.title,
  description: SEO_PAGES.journals.description,
  path: SEO_PAGES.journals.path,
  section: SEO_PAGES.journals.section,
});

import ListPageShell from "@/components/layout/ListPageShell";
import { JournalsList } from "@/components/journals/JournalsList";
import { getTrendingJournals } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { getJournals } from "@/app/actions/journals";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";
import { JournalFinder } from "@/components/journals/JournalFinder";
import {
  JournalFilterBar,
  JournalFilterProvider,
} from "@/components/journals/JournalFilterContext";
import { JournalFinderResultsProvider } from "@/components/journals/JournalFinderResultsContext";
import { JournalFinderTabs } from "@/components/journals/JournalFinderTabs";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { parseFilterParams } from "@/lib/list-filters/parse";

type TrendingItem = import("@/types/trending").TrendingItem;

export default async function JournalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { q, tab } = params;
  const query = typeof q === "string" ? q : undefined;
  const initialFilters = parseFilterParams(JOURNAL_FILTER_SPEC, params);

  return (
    <JournalFinderResultsProvider>
      <JournalFilterProvider initialValues={initialFilters}>
        <ListPageShell
          title={LIST_PAGE_TEXT.journals.title}
          description={LIST_PAGE_TEXT.journals.description}
          headerContent={
            <div className="mb-8 space-y-4">
              <JournalFinder />
              {tab !== "trending" && <JournalFilterBar />}
            </div>
          }
          tabBar={<JournalFinderTabs tab={typeof tab === "string" ? tab : undefined} />}
          addHref="/journal-finder/add"
          addLabel="+ Suggest a Journal"
          tab={typeof tab === "string" ? tab : undefined}
          enableTrending={true}
          allHref="/journal-finder"
          trendingHref="/journal-finder?tab=trending"
          trending={
            <AsyncListRegion
              fetcher={async () => {
                const user = await getCurrentUser();
                const items =
                  (await getTrendingJournals()) as unknown as TrendingItem[];
                return { items, userId: user?.id };
              }}
            >
              {({ items, userId }) => (
                <section aria-labelledby="trending-journals-heading">
                  <h2
                    id="trending-journals-heading"
                    className="mb-4 text-xl font-semibold text-slate-950 dark:text-slate-50"
                  >
                    Trending journals
                  </h2>
                  <TrendingList items={items} currentUserId={userId ?? ""} />
                </section>
              )}
            </AsyncListRegion>
          }
          all={
            <AsyncListRegion
              key={`${query ?? ""}|${JSON.stringify(initialFilters)}`}
              fetcher={async () => {
                const user = await getCurrentUser();
                const journals = await getJournals(
                  query ?? "",
                  10,
                  undefined,
                  initialFilters,
                );
                return { journals, userId: user?.id };
              }}
            >
              {({ journals, userId }) => (
                <section aria-labelledby="journal-directory-heading">
                  <JournalsList
                    journals={journals}
                    currentUserId={userId}
                    initialQuery={query ?? ""}
                    initialFilters={initialFilters}
                  />
                </section>
              )}
            </AsyncListRegion>
          }
        />
      </JournalFilterProvider>
    </JournalFinderResultsProvider>
  );
}
