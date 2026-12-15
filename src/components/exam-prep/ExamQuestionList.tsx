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
import {
  buildExamQuestionFilterSpec,
  type ExamSubjectFilterSource,
} from "@/lib/exam-prep/filters";
import { getExamQuestions } from "@/app/actions/exam-prep";

import { ExamQuestionCard, type ExamQuestionCardData } from "./ExamQuestionCard";

/** One page of questions; matches the default list chunk size in the app. */
export const EXAM_QUESTIONS_PAGE_SIZE = 10;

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
          syllabusHref ? (
            <Link
              href={syllabusHref}
              className="text-xs font-semibold text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
            >
              Syllabus Hub →
            </Link>
          ) : null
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
        chunkSize={EXAM_QUESTIONS_PAGE_SIZE}
        fetchPage={(cursor) =>
          getExamQuestions({
            q: appliedQuery,
            subjectSlug: appliedValues.subject?.[0],
            unitSlug: appliedValues.unit?.[0],
            paperSlug,
            limit: EXAM_QUESTIONS_PAGE_SIZE,
            cursor,
          }) as unknown as Promise<ExamQuestionCardData[]>
        }
        renderItem={(question) => (
          <ExamQuestionCard
            key={question.id}
            question={question}
            currentUserId={currentUserId}
          />
        )}
        className="flex flex-col gap-5"
        emptyMessage={listEmptyMessage(appliedQuery, "No practice questions match this filter yet.")}
      />
    </div>
  );
}
