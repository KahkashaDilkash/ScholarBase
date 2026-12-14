"use client";

import { useMemo } from "react";
import { useIsFetching } from "@tanstack/react-query";

import { CacheBackedList } from "@/components/layout/CacheBackedList";
import { SearchInput } from "@/components/ui/SearchInput";
import { useListSearch } from "@/hooks/useListSearch";
import { listEmptyMessage } from "@/lib/list-search";
import { getExamQuestions } from "@/app/actions/exam-prep";

import { ExamQuestionCard, type ExamQuestionCardData } from "./ExamQuestionCard";

const PAGE_SIZE = 15;

export function ExamQuestionList({
  questions,
  currentUserId,
  initialQuery,
  subjectSlug,
  unitSlug,
  paperSlug,
}: {
  questions: ExamQuestionCardData[];
  currentUserId?: string;
  initialQuery?: string;
  subjectSlug?: string;
  unitSlug?: string;
  paperSlug?: string;
}) {
  const { query, setQuery, appliedQuery, isDebouncing, handleSearch, handleClear } =
    useListSearch("/learn", initialQuery);
  const queryKey = useMemo(
    () => ["examQuestions", appliedQuery, subjectSlug ?? "", unitSlug ?? "", paperSlug ?? ""],
    [appliedQuery, paperSlug, subjectSlug, unitSlug],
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

      <CacheBackedList<ExamQuestionCardData>
        queryKey={queryKey}
        initialItems={appliedQuery === (initialQuery ?? "") ? questions : undefined}
        keepPreviousOnKeyChange
        fetchPage={(cursor) =>
          getExamQuestions({
            q: appliedQuery,
            subjectSlug,
            unitSlug,
            paperSlug,
            limit: PAGE_SIZE,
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
