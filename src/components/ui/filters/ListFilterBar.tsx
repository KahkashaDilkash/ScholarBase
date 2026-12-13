"use client";

import { SlidersHorizontal } from "lucide-react";

import { Select } from "@/components/ui/Select";
import type { FilterSpec, FilterValues } from "@/lib/list-filters/types";

import { FilterMenu } from "./FilterMenu";

/**
 * The filter row shared by every list page: one chip per declared filter, a
 * clear-all once anything is selected. Search stays separate (see
 * `SearchInput`), so a list can opt into filters without changing its search.
 */
export function ListFilterBar({
  spec,
  values,
  onToggle,
  onClearAll,
  sort,
  className = "",
}: {
  spec: FilterSpec;
  values: FilterValues;
  onToggle: (key: string, value: string) => void;
  onClearAll: () => void;
  /** Optional ordering control rendered at the end of the row. */
  sort?: {
    options: readonly { value: string; label: string }[];
    value: string;
    onChange: (value: string) => void;
  };
  className?: string;
}) {
  if (spec.length === 0 && !sort) return null;

  const activeCount = spec.reduce(
    (total, field) => total + (values[field.key]?.length ?? 0),
    0,
  );

  return (
    <div
      role="group"
      aria-label="Filters"
      className={`flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center ${className}`.trim()}
    >
      {(spec.length > 0 || activeCount > 0) && (
        // One strip on phones: icon, a scrollable chip row that takes the
        // remaining width, then Clear all pinned to the right edge. From `sm`
        // up everything wraps inline as before. The hidden scrollbar keeps it
        // tidy when a module declares many chips.
        <div className="flex min-w-0 items-center gap-2 max-sm:-mx-4 max-sm:px-4 sm:flex-wrap">
          {spec.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide sm:text-sm text-slate-500 dark:text-slate-400">
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="max-sm:hidden">Filter</span>
            </span>
          )}
          {spec.length > 0 && (
            <div className="flex min-w-0 items-center gap-2 max-sm:flex-1 max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden sm:flex-wrap">
              {spec.map((field) => (
                <FilterMenu
                  key={field.key}
                  field={field}
                  selected={values[field.key] ?? []}
                  onToggle={(value) => onToggle(field.key, value)}
                />
              ))}
            </div>
          )}
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="shrink-0 rounded-full px-2 py-1 text-xs font-medium text-slate-600 sm:text-sm underline-offset-2 transition hover:text-slate-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Clear all
            </button>
          )}
        </div>
      )}
      {sort && sort.options.length > 0 && (
        <div className="flex items-center gap-1.5 max-sm:w-full sm:ml-auto">
          <span className="shrink-0 text-xs font-medium text-slate-500 sm:text-sm dark:text-slate-400">
            Sort
          </span>
          <Select
            aria-label="Sort order"
            value={sort.value}
            onChange={(event) => sort.onChange(event.target.value)}
            className="min-h-0 py-1.5 text-xs max-sm:min-h-11 sm:text-sm"
            containerClassName="min-w-36 max-sm:min-w-0 max-sm:flex-1"
          >
            {sort.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}
