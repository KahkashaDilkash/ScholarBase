"use client";

import { type FormEvent, useEffect, useState } from "react";

import { useDebouncedTerm } from "@/hooks/useDebouncedTerm";
import { buildSearchHref } from "@/lib/list-search";

/**
 * Search state shared by every list page.
 *
 * Lists fetch through their existing server action (`getX(query, …)`), so a
 * search is one action call that returns rows — not an RSC navigation that
 * re-renders the page and swaps the list for a skeleton. `appliedQuery` is the
 * term the list below should fetch.
 *
 * Below the shared search floor there is no search: the unfiltered list shows,
 * matching the conversation search. The URL is kept in sync with
 * `history.replaceState`, which Next's router applies shallowly — the page
 * stays shareable and refreshable without a server round trip.
 */
export function useListSearch(pathname: string, initialQuery?: string) {
  const [query, setQuery] = useState(initialQuery ?? "");
  const { appliedQuery, isDebouncing, flush, clear } = useDebouncedTerm(query, {
    initial: initialQuery?.trim() ?? "",
  });

  // Shallow URL sync: no RSC fetch, no skeleton, but a reload or a shared link
  // still lands on the same search. Other params (`tab`, `sort`) are preserved.
  useEffect(() => {
    const href = buildSearchHref(pathname, window.location.search, appliedQuery);
    if (`${window.location.pathname}${window.location.search}` !== href) {
      window.history.replaceState(null, "", href);
    }
  }, [pathname, appliedQuery]);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Explicit submit skips the debounce. `SearchInput` has already blocked a
    // below-floor term, so there is nothing to do for one here.
    flush();
  };

  const handleClear = () => {
    setQuery("");
    clear();
  };

  return {
    query,
    setQuery,
    /** The term the list should fetch; `""` means the unfiltered list. */
    appliedQuery,
    /** Typing has moved on and the debounce has not fired yet. */
    isDebouncing,
    handleSearch,
    handleClear,
  };
}
