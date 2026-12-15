"use client";

import { usePathname, useRouter } from "next/navigation";

import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { buildFilterHref } from "@/lib/list-filters/parse";
import type { FilterSpec, FilterValues } from "@/lib/list-filters/types";

/**
 * Learning Zone chip row.
 *
 * The shared bar is multi-select; these fields are single-select because the
 * exam loaders accept one subject/unit slug. Picking another option replaces
 * the previous one, and `resetParams` drops a dependent URL parameter (the unit
 * of the old subject, the paper of the old subject) so a stale value cannot
 * keep filtering silently after its parent changes.
 *
 * Navigation goes through the router (not `useListFilters`' shallow
 * `replaceState`) because the list itself is server-rendered: the page must
 * re-render with the new searchParams for `AsyncListRegion` to refetch.
 */
export function ExamFilterBar({
  spec,
  values,
  resetParams,
  className,
}: {
  spec: FilterSpec;
  values: FilterValues;
  /** Filter key -> URL params to drop when that key changes. */
  resetParams?: Record<string, readonly string[]>;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const apply = (next: FilterValues, reset: readonly string[] = []) => {
    let href = buildFilterHref(pathname, window.location.search, spec, next);
    if (reset.length > 0) {
      const url = new URL(href, window.location.origin);
      for (const key of reset) url.searchParams.delete(key);
      href = `${url.pathname}${url.search}`;
    }
    router.push(href);
  };

  const toggle = (key: string, option: string) => {
    const next: FilterValues = { ...values };
    const selected = next[key] ?? [];
    if (selected.includes(option)) delete next[key];
    else next[key] = [option];
    apply(next, resetParams?.[key]);
  };

  return (
    <ListFilterBar
      spec={spec}
      values={values}
      onToggle={toggle}
      onClearAll={() => apply({})}
      className={className}
    />
  );
}
