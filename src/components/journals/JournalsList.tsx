"use client";

import { useMemo } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { useListSearch } from "@/hooks/useListSearch";
import { useListFilters } from "@/hooks/useListFilters";
import { listEmptyMessage } from "@/lib/list-search";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { serializeFilterValues } from "@/lib/list-filters/parse";
import type { FilterValues } from "@/lib/list-filters/types";
import { SearchInput } from "@/components/ui/SearchInput";
import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { JournalCard } from "./JournalCard";
import type { JournalWithAuthor } from "@/types/cards";
import { CacheBackedList } from "@/components/layout/CacheBackedList";
import { getJournals } from "@/app/actions/journals";
import { useJournalFinderResults } from "./JournalFinderResultsContext";

export function JournalsList({
  journals,
  currentUserId,
  initialQuery,
  initialFilters,
}: {
  journals: JournalWithAuthor[];
  currentUserId?: string;
  initialQuery?: string;
  initialFilters: FilterValues;
}) {
  const { query, setQuery, appliedQuery, isDebouncing, handleSearch, handleClear } = useListSearch(
    "/journal-finder",
    initialQuery,
  );
  const { values, appliedValues, appliedCount, toggle, clearAll } = useListFilters(
    JOURNAL_FILTER_SPEC,
    "/journal-finder",
    initialFilters,
  );
  const { results, setResults } = useJournalFinderResults();
  const filterKey = serializeFilterValues(appliedValues);
  // Client-side search: the key tracks the applied term and filters, so a new
  // selection fetches its own first page instead of remounting the page.
  const queryKey = useMemo(
    () => ["journals", appliedQuery, filterKey] as const,
    [appliedQuery, filterKey],
  );
  const isFetching = useIsFetching({ queryKey, exact: true }) > 0;
  const isSearching = isDebouncing || isFetching;
  // Only the server-rendered term and filter set have data to seed the cache.
  const isServerQuery =
    appliedQuery === (initialQuery ?? "") &&
    filterKey === serializeFilterValues(initialFilters);

  return (
    <div>
      {results !== null ? (
        <section aria-labelledby="journal-directory-heading" aria-live="polite">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="journal-directory-heading"
                className="text-xl font-semibold text-slate-950 dark:text-slate-50"
              >
                Best matches for your abstract
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Ranked by similarity to available journal scope and subject
                information—not a prediction of acceptance.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResults(null)}
              className="text-left text-sm font-medium text-blue-700 hover:underline dark:text-blue-300 sm:shrink-0"
            >
              Browse all journals
            </button>
          </div>

          {results.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No journals with complete matching information are ready yet.
              Please try again after the journal catalogue has been refreshed.
            </p>
          ) : (
            <>
              <ul className="grid gap-6">
                {results.map((journal, index) => (
                  <JournalCard
                    key={journal.id}
                    journal={journal}
                    currentUserId={currentUserId}
                    matchRank={index + 1}
                  />
                ))}
              </ul>
              <p className="mt-4 text-xs leading-5 text-slate-500 dark:text-slate-400">
                Confirm each journal’s current aims, scope, fees, and
                submission requirements with its publisher before submitting.
              </p>
            </>
          )}
        </section>
      ) : (
        <>
          <form onSubmit={handleSearch}>
            <SearchInput
              value={query}
              activeQuery={appliedQuery}
              onChange={(e) => setQuery(e.target.value)}
              onClear={handleClear}
              loading={isSearching}
              placeholder="Search by title or ISSN..."
              className="mb-4"
            />
          </form>
          <ListFilterBar
            spec={JOURNAL_FILTER_SPEC}
            values={values}
            onToggle={toggle}
            onClearAll={clearAll}
            className="mb-4"
          />
          <CacheBackedList<JournalWithAuthor>
            queryKey={queryKey}
            initialItems={isServerQuery ? journals : undefined}
            keepPreviousOnKeyChange
            fetchPage={(cursor) => getJournals(appliedQuery, 10, cursor, appliedValues)}
            renderItem={(journal) => (
              <JournalCard
                key={journal.id}
                journal={journal}
                currentUserId={currentUserId}
              />
            )}
            className="grid gap-6"
            emptyMessage={listEmptyMessage(
              appliedQuery,
              "No journals posted yet.",
            )}
            emptyState={
              appliedCount > 0 ? (
                <div className="rounded-[24px] border border-dashed border-slate-200 bg-white/80 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/60">
                  <p className="font-medium text-slate-500 dark:text-slate-400">
                    {appliedQuery
                      ? "No journals match your search and filters."
                      : "No journals match these filters."}
                  </p>
                  <button
                    type="button"
                    onClick={clearAll}
                    className="mt-3 rounded-full border border-slate-300 px-4 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Clear filters
                  </button>
                </div>
              ) : undefined
            }
          />
        </>
      )}
    </div>
  );
}
