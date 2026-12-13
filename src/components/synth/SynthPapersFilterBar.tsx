"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { buildFilterHref } from "@/lib/list-filters/parse";
import type { FilterValues } from "@/lib/list-filters/types";
import { toggleSynthJournalFilter } from "@/lib/synth/filters";

const SORT_OPTIONS = [
  { value: "recent", label: "Recently Analyzed" },
  { value: "cited", label: "Most Cited" },
] as const;

export function SynthPapersFilterBar({
  initialQuery,
  initialFilters,
  initialSort,
  journalId,
}: {
  initialQuery: string;
  initialFilters: FilterValues;
  initialSort: "recent" | "cited";
  journalId?: string;
}) {
  const router = useRouter();
  const [queryInput, setQueryInput] = useState(initialQuery);

  const navigateWith = (next: {
    query?: string;
    filters?: FilterValues;
    sort?: "recent" | "cited";
  }) => {
    const q = (next.query ?? queryInput).trim();
    const filters = next.filters ?? initialFilters;
    const sort = next.sort ?? initialSort;

    const baseParams = new URLSearchParams();
    if (q) baseParams.set("q", q);
    if (journalId) baseParams.set("journalId", journalId);

    const href = buildFilterHref(
      "/synth/papers",
      baseParams.toString(),
      JOURNAL_FILTER_SPEC,
      filters,
      sort === "cited" ? "cited" : "",
    );
    router.push(href);
  };

  return (
    <div className="space-y-3 rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/85">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigateWith({ query: queryInput });
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Search paper title, methodology (e.g., GMM, SmartPLS, DID), dataset, or journal..."
            aria-label="Search analyzed papers"
            maxLength={120}
            enterKeyHint="search"
            className="sb-input w-full pl-10! pr-9! [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {queryInput && (
            <button
              type="button"
              onClick={() => {
                setQueryInput("");
                navigateWith({ query: "" });
              }}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          <Search className="h-4 w-4" />
          Search Papers
        </button>
      </form>

      <ListFilterBar
        spec={JOURNAL_FILTER_SPEC}
        values={initialFilters}
        onToggle={(key, value) =>
          navigateWith({
            filters: toggleSynthJournalFilter(initialFilters, key, value),
          })
        }
        onClearAll={() => navigateWith({ filters: {} })}
        sort={{
          options: SORT_OPTIONS,
          value: initialSort,
          onChange: (value) =>
            navigateWith({ sort: value === "cited" ? "cited" : "recent" }),
        }}
      />
    </div>
  );
}
