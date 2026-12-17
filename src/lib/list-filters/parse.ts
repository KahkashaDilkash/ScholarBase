/**
 * URL and payload handling for declarative list filters.
 *
 * Everything that enters the system passes through here first: values are
 * matched against the module's {@link FilterSpec}, unknown keys and values are
 * dropped, duplicates collapse, and the result is ordered by the spec so the
 * same selection always serializes identically (stable query keys and URLs).
 */
import type { FilterSpec, FilterValues, ListSortOption } from "./types";

/** Option values are joined with this in the URL. Values may not contain it. */
const VALUE_SEPARATOR = ",";

/** Anything a filter can arrive as: a URL, a raw query string, or Next's searchParams. */
export type RawFilterParams =
  | URLSearchParams
  | string
  | Record<string, string | string[] | undefined>;

function toSearchParams(input: RawFilterParams): URLSearchParams {
  if (input instanceof URLSearchParams) return input;
  if (typeof input === "string") return new URLSearchParams(input);

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (Array.isArray(value)) {
      // `?wos=SCIE&wos=SSCI` repeats the key; the comma form means the same.
      if (value.length > 0) params.set(key, value.join(VALUE_SEPARATOR));
    } else if (value !== undefined) {
      params.set(key, value);
    }
  }
  return params;
}

/**
 * Keeps declared options only, in spec order. Used for URL input, server
 * payloads, and the live toggle alike.
 */
export function sanitizeFieldSelection(
  field: FilterSpec[number],
  raw: readonly string[],
): string[] {
  const present = new Set(raw.map((value) => value.trim()));
  return field.options
    .map((option) => option.value)
    .filter((value) => present.has(value));
}

/**
 * Toggles an option within one filter field and returns the updated values map,
 * ordered and sanitized against the spec.
 */
export function toggleFilterValue(
  spec: FilterSpec,
  previous: FilterValues,
  key: string,
  option: string,
  singleSelect = false,
): FilterValues {
  const field = spec.find((entry) => entry.key === key);
  if (!field) return previous;

  const current = previous[key] ?? [];
  const selected = singleSelect
    ? current.includes(option)
      ? []
      : [option]
    : current.includes(option)
      ? current.filter((value) => value !== option)
      : [...current, option];
  // Spec order keeps URLs and payloads canonical; sanitizing drops options
  // disabled by the new selection (e.g. "Formerly indexed" clears quartiles).
  const ordered = sanitizeFieldSelection(field, selected);

  const next = { ...previous };
  if (ordered.length > 0) next[key] = ordered;
  else delete next[key];
  return next;
}

function normalizeValues(
  spec: FilterSpec,
  candidates: Record<string, readonly string[]>,
): FilterValues {
  const values: FilterValues = {};
  for (const field of spec) {
    const selected = sanitizeFieldSelection(field, candidates[field.key] ?? []);
    if (selected.length > 0) values[field.key] = selected;
  }
  return values;
}

/** Reads `?scopus=VERIFIED,STALE` into whitelisted, ordered values. */
export function parseFilterParams(
  spec: FilterSpec,
  input: RawFilterParams,
): FilterValues {
  const params = toSearchParams(input);
  const candidates: Record<string, string[]> = {};
  for (const field of spec) {
    const raw = params.get(field.key);
    if (raw) candidates[field.key] = raw.split(VALUE_SEPARATOR);
  }
  return normalizeValues(spec, candidates);
}

/**
 * Validates filter values arriving from a server action or JSON body.
 *
 * Accepts `{ key: string[] }` (the app's own shape) and `{ key: "a,b" }` (a
 * hand-written payload). Anything else for a key is ignored.
 */
export function parseFilterValues(spec: FilterSpec, input: unknown): FilterValues {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};

  const record = input as Record<string, unknown>;
  const candidates: Record<string, string[]> = {};
  for (const field of spec) {
    const raw = record[field.key];
    if (Array.isArray(raw)) {
      candidates[field.key] = raw.filter(
        (value): value is string => typeof value === "string",
      );
    } else if (typeof raw === "string") {
      candidates[field.key] = raw.split(VALUE_SEPARATOR);
    }
  }
  return normalizeValues(spec, candidates);
}

/**
 * True when a raw filter payload has at least one non-empty selection.
 *
 * Deliberately does not validate against a spec: callers use it to decide
 * whether a request is "filtered" (and therefore uncached and rate-limited),
 * and an unknown key should still count as work rather than slip through.
 */
export function hasActiveFilters(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  return Object.values(input as Record<string, unknown>).some((value) =>
    Array.isArray(value)
      ? value.some((entry) => typeof entry === "string" && entry.trim() !== "")
      : typeof value === "string" && value.trim() !== "",
  );
}

/** Total number of selected options across every filter. */
export function countActiveFilters(values: FilterValues): number {
  return Object.values(values).reduce((total, selected) => total + selected.length, 0);
}

/**
 * Canonical string for equality checks and React Query keys.
 *
 * Key order comes from insertion (always spec order), values are already spec
 * ordered by {@link parseFilterParams}, so equal selections compare equal.
 */
export function serializeFilterValues(values: FilterValues): string {
  return Object.entries(values)
    .filter(([, selected]) => selected.length > 0)
    .map(([key, selected]) => `${key}:${selected.join(VALUE_SEPARATOR)}`)
    .join("|");
}

/**
 * Writes the selected filters into the URL, preserving every other parameter
 * (`q`, `tab`, ...). An empty selection removes the parameter entirely so the
 * URL falls back to the plain list.
 *
 * `sort` is tri-state: `undefined` leaves the parameter untouched (a page with
 * no sort control), `""` removes it (the default ordering), and any other value
 * writes `?sort=value`.
 */
export function buildFilterHref(
  pathname: string,
  currentSearch: string,
  spec: FilterSpec,
  values: FilterValues,
  sort?: string,
): string {
  const params = new URLSearchParams(currentSearch);
  for (const field of spec) {
    const selected = values[field.key];
    if (selected && selected.length > 0) {
      params.set(field.key, selected.join(VALUE_SEPARATOR));
    } else {
      params.delete(field.key);
    }
  }
  if (sort !== undefined) {
    if (sort) params.set("sort", sort);
    else params.delete("sort");
  }
  const search = params.toString().replaceAll("%2C", ",");
  return search ? `${pathname}?${search}` : pathname;
}

/**
 * The `orderBy` map a list loader accepts, derived from the same sort options
 * the UI renders. Options without `orderBy` (the default) are skipped.
 */
export function toSortOrderByMap(
  sorts: readonly ListSortOption[] | undefined,
): Record<string, Record<string, unknown> | Record<string, unknown>[]> {
  return Object.fromEntries(
    (sorts ?? []).flatMap((sort) =>
      sort.orderBy ? [[sort.value, sort.orderBy] as const] : [],
    ),
  );
}

/**
 * The per-request `where` map a list loader accepts, derived from the same
 * sort options the UI renders. Options without `where` are skipped.
 */
export function toSortWhereMap(
  sorts: readonly ListSortOption[] | undefined,
): Record<string, () => Record<string, unknown>> {
  return Object.fromEntries(
    (sorts ?? []).flatMap((sort) =>
      sort.where ? [[sort.value, sort.where] as const] : [],
    ),
  );
}
