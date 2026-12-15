"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  buildFilterHref,
  countActiveFilters,
  sanitizeFieldSelection,
  serializeFilterValues,
} from "@/lib/list-filters/parse";
import {
  DEFAULT_SORT,
  type FilterSpec,
  type FilterValues,
  type ListSortOption,
} from "@/lib/list-filters/types";

/**
 * Coalesce rapid chip toggles into one list fetch. The filtered path bypasses
 * the shared list cache, so each change is a database query; a burst of clicks
 * should cost one request, not one per click.
 */
export const FILTER_DEBOUNCE_MS = 250;

/**
 * A static spec, or one resolved from the current selection.
 *
 * The resolver exists for dependent filters (a unit chip whose options come
 * from the selected subject). It is called with the values being acted on, so
 * the hook never has to keep a second copy of the selection in sync.
 */
export type FilterSpecSource =
  | FilterSpec
  | ((values: FilterValues) => FilterSpec);

/**
 * Filter state for a list page.
 *
 * `values` updates immediately so the chips feel instant; `appliedValues` is
 * what the list should fetch, debounced. The URL mirrors `appliedValues` with a
 * shallow `replaceState`, so a filtered view stays shareable and refreshable
 * without an RSC navigation. Other params (`q`, `tab`) are preserved.
 */
export function useListFilters(
  spec: FilterSpecSource,
  pathname: string,
  initialValues: FilterValues = {},
  options: {
    /** Orderings the list exposes. Omit for a page with no sort control. */
    sorts?: readonly ListSortOption[];
    initialSort?: string;
    /**
     * Fields hold at most one value: toggling another option replaces the
     * current one. Defaults to multi-select.
     */
    singleSelect?: boolean;
  } = {},
) {
  const sorts = options.sorts ?? [];
  const hasSorts = sorts.length > 0;
  const singleSelect = options.singleSelect ?? false;
  const resolveSpec = useCallback(
    (values: FilterValues) =>
      typeof spec === "function" ? spec(values) : spec,
    [spec],
  );
  const [values, setValues] = useState<FilterValues>(initialValues);
  const [appliedValues, setAppliedValues] = useState<FilterValues>(initialValues);
  const [sort, setSort] = useState(() =>
    hasSorts && options.initialSort
      ? (sorts.find((option) => option.value === options.initialSort)?.value ??
        DEFAULT_SORT)
      : DEFAULT_SORT,
  );

  const toggle = useCallback(
    (key: string, option: string) => {
      setValues((previous) => {
        const field = resolveSpec(previous).find((entry) => entry.key === key);
        if (!field) return previous;

        const current = previous[key] ?? [];
        const selected = singleSelect
          ? current.includes(option)
            ? []
            : [option]
          : current.includes(option)
            ? current.filter((value) => value !== option)
            : [...current, option];
        // Spec order keeps the URL canonical; sanitizing drops options the new
        // selection disables (picking "Formerly indexed" clears quartiles).
        const ordered = sanitizeFieldSelection(field, selected);

        const next = { ...previous };
        if (ordered.length > 0) next[key] = ordered;
        else delete next[key];
        return next;
      });
    },
    [resolveSpec, singleSelect],
  );

  const clearField = useCallback((key: string) => {
    setValues((previous) => {
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);

  const clearAll = useCallback(() => setValues({}), []);

  // Debounce the fetch-relevant values. Comparing serialized forms avoids
  // replacing state with an equal selection (which would churn query keys).
  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedValues((previous) =>
        serializeFilterValues(previous) === serializeFilterValues(values)
          ? previous
          : values,
      );
    }, FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [values]);

  // Shallow URL sync: no RSC fetch, no skeleton, but reload/share still works.
  useEffect(() => {
    const sortParam = hasSorts
      ? sort === DEFAULT_SORT
        ? ""
        : sort
      : undefined;
    const href = buildFilterHref(
      pathname,
      window.location.search,
      resolveSpec(appliedValues),
      appliedValues,
      sortParam,
    );
    if (`${window.location.pathname}${window.location.search}` !== href) {
      window.history.replaceState(null, "", href);
    }
  }, [pathname, resolveSpec, appliedValues, sort, hasSorts]);

  const activeCount = useMemo(() => countActiveFilters(values), [values]);
  const appliedCount = useMemo(
    () => countActiveFilters(appliedValues),
    [appliedValues],
  );

  return {
    values,
    appliedValues,
    activeCount,
    appliedCount,
    /** Chips changed but the debounced fetch values have not caught up. */
    isDebouncing: activeCount !== appliedCount,
    toggle,
    clearField,
    clearAll,
    /** Selected ordering; `DEFAULT_SORT` when the list has no sort control. */
    sort,
    setSort,
    hasSorts,
  };
}
