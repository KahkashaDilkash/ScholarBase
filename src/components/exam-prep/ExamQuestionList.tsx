"use client";

import Link from "next/link";
import { useCallback, useMemo } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";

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
}: {
  questions: ExamQuestionCardData[];
  currentUserId?: string;
  initialQuery?: string;
  paperSlug?: string;
  subjects: readonly ExamSubjectFilterSource[];
  initialFilterValues: FilterValues;
}) {
  const { query, setQuery, appliedQuery, isDebouncing, handleSearch, handleClear } =
    useListSearch("/learn", initialQuery);

  // The unit options depend on the selected subject, so the spec is resolved
  // from the current selection instead of being frozen at render time. Keeping
  // the unit field in the spec even when it has no options lets the URL parser
  // drop a stale `?unit=` after its subject is cleared.
  const filterSpecSource = useCallback(
    (values: FilterValues) =>
      buildExamQuestionFilterSpec(
        subjects,
        values.subject?.[0],
        values.exam?.[0],
      ),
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
    if (key === "exam") {
      clearField("subject");
      clearField("unit");
    }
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

      {subjects.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <BookOpen className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Syllabus Hubs (10 Units):
          </span>
          {subjects.map((subject) => {
            const active = subject.slug === activeSubject?.slug;
            return (
              <Link
                key={subject.id}
                href={withReturnTo(
                  `/learn/subjects/${subject.slug}`,
                  currentQuestionBankUrl,
                )}
                prefetch={false}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? "border-emerald-600 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                }`}
              >
                <span>{subject.name}</span>
                {typeof subject.questionCount === "number" &&
                subject.questionCount > 0 ? (
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    ({subject.questionCount.toLocaleString("en-US")})
                  </span>
                ) : null}
                <span aria-hidden>→</span>
              </Link>
            );
          })}
        </div>
      ) : null}

      {/* Same placement as every other list module: search first, filters
          directly below it, both feeding the same list query. */}
      <ListFilterBar
        spec={buildExamQuestionFilterSpec(
          subjects,
          values.subject?.[0],
          values.exam?.[0],
        )}
        values={values}
        onToggle={handleToggle}
        onClearAll={clearAll}
        className="mb-4"
        trailing={
          totalScopedCount !== null && totalScopedCount > 0 ? (
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {totalScopedCount.toLocaleString("en-US")}{" "}
              {totalScopedCount === 1 ? "question" : "questions"}
            </span>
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
