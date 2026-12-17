"use client";

import { useCallback, useEffect, useState } from "react";

import { MIN_SEARCH_LENGTH } from "@/lib/search-guard";

/**
 * The one debounce behind every search bar.
 *
 * Lists (`useListSearch`), pickers (`useDebouncedSearch`), inbox search
 * (`useInboxSearch`), and the custom admin/workspace inputs all coalesce typing
 * here, so no surface can drift to its own 250/350 ms timer. 300 ms is short
 * enough to feel live and long enough that a partial term does not spend the
 * server's 30-searches-a-minute budget.
 */
export const SEARCH_DEBOUNCE_MS = 300;

/**
 * Debounces a raw input value into the term a caller should fetch.
 *
 * - `appliedQuery` is `""` while the term is below `minLength`, so callers can
 *   keep rendering the unfiltered list instead of a term the server ignores.
 * - `isDebouncing` is true while the box has outrun the settled term.
 * - `flush()` applies the current term immediately (explicit Enter/submit).
 * - `clear()` drops the settled term without touching the caller's input.
 *
 * `initial` seeds the settled term for server-rendered searches, and `enabled`
 * gates the debounce on context the input does not know (for example a user id
 * that arrives after the first render).
 */
export function useDebouncedTerm(
  value: string,
  {
    initial = "",
    minLength = MIN_SEARCH_LENGTH,
    enabled = true,
  }: {
    initial?: string;
    minLength?: number;
    enabled?: boolean;
  } = {},
) {
  const term = value.trim();
  const isActive = enabled && term.length >= minLength;
  const [debouncedTerm, setDebouncedTerm] = useState(initial);

  useEffect(() => {
    if (!isActive) {
      setDebouncedTerm("");
      return;
    }
    if (term === debouncedTerm) return;

    const timer = setTimeout(() => setDebouncedTerm(term), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [term, isActive, debouncedTerm]);

  const appliedQuery = isActive ? debouncedTerm : "";
  const isDebouncing = isActive && term !== debouncedTerm;

  const flush = useCallback(() => {
    if (isActive) setDebouncedTerm(term);
  }, [term, isActive]);

  const clear = useCallback(() => setDebouncedTerm(""), []);

  return { appliedQuery, isDebouncing, isActive, flush, clear };
}
