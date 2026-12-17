"use client";

import Link from "next/link";
import { useCallback, useMemo } from "react";
import { useIsFetching } from "@tanstack/react-query";

import { CacheBackedList } from "@/components/layout/CacheBackedList";
import { SearchInput } from "@/components/ui/SearchInput";
import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { useListSearch } from "@/hooks/useListSearch";
import { useListFilters } from "@/hooks/useListFilters";
import { listEmptyMessage } from "@/lib/list-search";
import { serializeFilterValues } from "@/lib/list-filters/parse";
import type { FilterValues } from "@/lib/list-filters/types";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import {
  buildExamQuestionFilterSpec,
  type ExamSubjectFilterSource,
} from "@/lib/exam-prep/filters";
import { EXAM_LIST_PAGE_SIZE } from "@/lib/exam-prep/pagination";
import { getExamQuestions } from "@/app/actions/exam-prep";

import { ExamQuestionCard, type ExamQuestionCardData } from "./ExamQuestionCard";

export function ExamQuestionList({
  questions,
  currentUserId,
  initialQuery,
  paperSlug,
  subjects,
  initialFilterValues,
  syllabusHref,
}: {
  questions: ExamQuestionCardData[];
  currentUserId?: string;
  initialQuery?: string;
  paperSlug?: string;
  subjects: readonly ExamSubjectFilterSource[];
  initialFilterValues: FilterValues;
  syllabusHref?: string;
}) {
  const { query, setQuery, appliedQuery, isDebouncing, handleSearch, handleClear } =
    useListSearch("/learn", initialQuery);

  // The unit options depend on the selected subject, so the spec is resolved
  // from the current selection instead of being frozen at render time. Keeping
  // the unit field in the spec even when it has no options lets the URL parser
  // drop a stale `?unit=` after its subject is cleared.
  const filterSpecSource = useCallback(
    (values: FilterValues) =>
      buildExamQuestionFilterSpec(subjects, values.subject?.[0]),
    [subjects],
  );
  const { values, appliedValues, toggle, clearField, clearAll } = useListFilters(
    filterSpecSource,
    "/learn",
    initialFilterValues,
    { singleSelect: true },
  );

  const handleToggle = (key: string, option: string) => {
    toggle(key, option);
    // A unit belongs to exactly one subject; never keep the old subject's unit.
    if (key === "subject") clearField("unit");
  };

  const appliedFilterKey = serializeFilterValues(appliedValues);
  const initialFilterKey = serializeFilterValues(initialFilterValues);
  const currentQuestionBankUrl = useMemo(() => {
    const qs = new URLSearchParams({ tab: "questions" });
    if (appliedQuery) qs.set("q", appliedQuery);
    const subj = appliedValues.subject?.[0];
    const unit = appliedValues.unit?.[0];
    const status = appliedValues.status?.[0];
    if (subj) qs.set("subject", subj);
    if (unit) qs.set("unit", unit);
    if (status) qs.set("status", status);
    if (paperSlug) qs.set("paper", paperSlug);
    return `/learn?${qs.toString()}`;
  }, [appliedQuery, appliedValues.subject, appliedValues.unit, appliedValues.status, paperSlug]);

  const activeSubject = subjects.find((s) => s.slug === appliedValues.subject?.[0]);
  const activeUnit = activeSubject?.units?.find(
    (u) => u.slug === appliedValues.unit?.[0],
  );
  const totalScopedCount = !appliedQuery && !paperSlug && !appliedValues.status?.length
    ? activeUnit?.questionCount ??
      activeSubject?.questionCount ??
      subjects.reduce((acc, s) => acc + (s.questionCount ?? 0), 0)
    : null;

  const queryKey = useMemo(
    () => ["examQuestions", appliedQuery, appliedFilterKey, paperSlug ?? ""],
    [appliedFilterKey, appliedQuery, paperSlug],
  );
  const isFetching = useIsFetching({ queryKey, exact: true }) > 0;

  return (
    <div>
      <form onSubmit={handleSearch}>
        <SearchInput
          value={query}
          activeQuery={appliedQuery}
          onChange={(event) => setQuery(event.target.value)}
          onClear={handleClear}
          loading={isDebouncing || isFetching}
          placeholder="Search questions, topics, or keywords..."
          className="mb-4"
        />
      </form>

      {/* Same placement as every other list module: search first, filters
          directly below it, both feeding the same list query. */}
      <ListFilterBar
        spec={buildExamQuestionFilterSpec(subjects, values.subject?.[0])}
        values={values}
        onToggle={handleToggle}
        onClearAll={clearAll}
        className="mb-4"
        trailing={
          <div className="flex flex-wrap items-center gap-3">
            {totalScopedCount !== null && totalScopedCount > 0 ? (
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {totalScopedCount.toLocaleString("en-US")}{" "}
                {totalScopedCount === 1 ? "question" : "questions"}
              </span>
            ) : null}
            {syllabusHref ? (
              <Link
                href={withReturnTo(syllabusHref, currentQuestionBankUrl)}
                className="text-xs font-semibold text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                prefetch={false}
              >
                Syllabus Hub →
              </Link>
            ) : null}
          </div>
        }
      />

      <CacheBackedList<ExamQuestionCardData>
        queryKey={queryKey}
        initialItems={
          appliedQuery === (initialQuery ?? "") &&
          appliedFilterKey === initialFilterKey
            ? questions
            : undefined
        }
        keepPreviousOnKeyChange
        // Must match the page size fetched above: CacheBackedList seeds
        // `hasMore` from `initialItems.length === chunkSize`, so a mismatch
        // silently disables infinite loading after the first page.
        chunkSize={EXAM_LIST_PAGE_SIZE}
        fetchPage={(cursor) =>
          getExamQuestions({
            q: appliedQuery,
            subjectSlug: appliedValues.subject?.[0],
            unitSlug: appliedValues.unit?.[0],
            paperSlug,
            status: appliedValues.status?.[0],
            limit: EXAM_LIST_PAGE_SIZE,
            cursor,
          }) as unknown as Promise<ExamQuestionCardData[]>
        }
        renderItem={(question) => (
          <ExamQuestionCard
            key={question.id}
            question={question}
            currentUserId={currentUserId}
            returnTo={currentQuestionBankUrl}
          />
        )}
        className="flex flex-col gap-5"
        emptyMessage={listEmptyMessage(appliedQuery, "No practice questions match this filter yet.")}
      />
    </div>
  );
}
