"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useIsFetching } from "@tanstack/react-query";
import { BookOpen, Clock, Play, Sparkles, Trophy } from "lucide-react";
import { CacheBackedList } from "@/components/layout/CacheBackedList";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { ListFilterBar } from "@/components/ui/filters/ListFilterBar";
import { useListFilters } from "@/hooks/useListFilters";
import { useListSearch } from "@/hooks/useListSearch";
import { listEmptyMessage } from "@/lib/list-search";
import { serializeFilterValues } from "@/lib/list-filters/parse";
import type { FilterValues } from "@/lib/list-filters/types";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import { buildExamSubjectFilterSpec } from "@/lib/exam-prep/filters";
import { EXAM_LIST_PAGE_SIZE } from "@/lib/exam-prep/pagination";
import { formatPaperSessionLabel } from "@/lib/format";
import { getExamPaperPage } from "@/app/actions/exam-prep";

interface SubjectOption {
  id: string;
  name: string;
  slug: string;
  examType: string;
  units: Array<{ id: string; unitNumber: number; title: string; slug: string }>;
}

interface PublishedPaper {
  id: string;
  slug: string;
  title: string;
  year: number | null;
  session: string | null;
  shift: string | null;
  durationMinutes: number;
  totalMarks: number;
  attemptCount: number;
  subject: { name: string; slug: string };
}

/** One page of papers; matches the default list chunk size in the app. */
export function MockLauncherClient({
  subjects,
  papers,
  initialQuery,
  initialFilterValues,
}: {
  subjects: SubjectOption[];
  papers: PublishedPaper[];
  initialQuery?: string;
  initialFilterValues: FilterValues;
}) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? "");
  const [unitId, setUnitId] = useState("");
  const [questionCount, setQuestionCount] = useState(25);

  const activeSubject = subjects.find((s) => s.id === subjectId);

  const { query, setQuery, appliedQuery, isDebouncing, handleSearch, handleClear } =
    useListSearch("/learn", initialQuery);
  const filterSpec = useCallback(
    (values: FilterValues) =>
      buildExamSubjectFilterSpec(subjects, values.exam?.[0]),
    [subjects],
  );
  const { values, appliedValues, toggle, clearAll } = useListFilters(
    filterSpec,
    "/learn",
    initialFilterValues,
    { singleSelect: true },
  );
  const appliedFilterKey = serializeFilterValues(appliedValues);
  const initialFilterKey = serializeFilterValues(initialFilterValues);
  const queryKey = useMemo(
    () => ["examPapers", appliedQuery, appliedFilterKey],
    [appliedFilterKey, appliedQuery],
  );
  const currentMocksUrl = useMemo(() => {
    const qs = new URLSearchParams({ tab: "mocks" });
    if (appliedQuery) qs.set("q", appliedQuery);
    const exam = appliedValues.exam?.[0];
    if (exam) qs.set("exam", exam);
    const subj = appliedValues.subject?.[0];
    if (subj) qs.set("subject", subj);
    return `/learn?${qs.toString()}`;
  }, [appliedQuery, appliedValues.exam, appliedValues.subject]);
  const isFetching = useIsFetching({ queryKey, exact: true }) > 0;

  const handleLaunchCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (subjectId) qs.set("subjectId", subjectId);
    if (unitId) qs.set("unitId", unitId);
    qs.set("count", String(questionCount));
    router.push(`/learn/mock/practice?${qs.toString()}`);
  };

  return (
    <div className="space-y-8">
      {/* Custom Timed Drill Builder */}
      <form
        onSubmit={handleLaunchCustom}
        className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Start a Custom Timed Drill
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Practice by Paper 1, Commerce, Management, or any individual syllabus unit with authentic NTA CBT controls.
              </p>
            </div>
          </div>
          {activeSubject ? (
            <Link
              href={withReturnTo(
                `/learn/subjects/${activeSubject.slug}`,
                currentMocksUrl,
              )}
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 hover:border-emerald-300 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>{activeSubject.name} Units →</span>
            </Link>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <FieldLabel htmlFor="mock-subject">Subject</FieldLabel>
            <Select
              id="mock-subject"
              value={subjectId}
              disabled={subjects.length === 0}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setUnitId("");
              }}
            >
              {subjects.length === 0 ? (
                <option value="">No subjects available</option>
              ) : (
                subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              )}
            </Select>
          </div>

          <div>
            <FieldLabel htmlFor="mock-unit">Syllabus Unit</FieldLabel>
            <Select
              id="mock-unit"
              value={unitId}
              disabled={!activeSubject}
              onChange={(e) => setUnitId(e.target.value)}
            >
              <option value="">All 10 Units (Mixed)</option>
              {(activeSubject?.units ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  Unit {u.unitNumber}: {u.title}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <FieldLabel htmlFor="mock-count">Questions</FieldLabel>
            <Select
              id="mock-count"
              value={String(questionCount)}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
            >
              <option value="10">10 Questions (12 min)</option>
              <option value="25">25 Questions (30 min)</option>
              <option value="50">50 Questions (60 min)</option>
              <option value="100">100 Questions (120 min)</option>
            </Select>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
          >
            <Play className="h-3.5 w-3.5" />
            Launch Timed CBT Drill
          </button>
        </div>
      </form>

      {/* Published Previous Year & Full Mock Papers */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            Previous Year &amp; Ranked CBT Papers
          </h2>
          <span className="text-xs text-slate-500">
            Ranked via percentile &amp; leaderboard
          </span>
        </div>

        <form onSubmit={handleSearch}>
          <SearchInput
            value={query}
            activeQuery={appliedQuery}
            onChange={(event) => setQuery(event.target.value)}
            onClear={handleClear}
            loading={isDebouncing || isFetching}
            placeholder="Search papers by title, year, session, or subject..."
            className="mb-3"
          />
        </form>

        <ListFilterBar
          spec={filterSpec(values)}
          values={values}
          onToggle={toggle}
          onClearAll={clearAll}
          className="mb-3"
        />

        <CacheBackedList<PublishedPaper>
          queryKey={queryKey}
          initialItems={
            appliedQuery === (initialQuery ?? "") &&
            appliedFilterKey === initialFilterKey
              ? papers
              : undefined
          }
          keepPreviousOnKeyChange
          chunkSize={EXAM_LIST_PAGE_SIZE}
          fetchPage={(cursor) =>
            getExamPaperPage({
              q: appliedQuery,
              subjectSlug: appliedValues.subject?.[0],
              limit: EXAM_LIST_PAGE_SIZE,
              cursor,
            })
          }
          renderItem={(paper) => (
            <article
              key={paper.id}
              className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                    {paper.subject.name}
                  </span>
                  {paper.session || paper.year ? (
                    <span className="rounded-full border border-slate-200 px-2 py-0.5 text-slate-600 dark:border-slate-700 dark:text-slate-300">
                      {formatPaperSessionLabel(paper)}
                    </span>
                  ) : null}
                </div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  <Link
                    href={withReturnTo(`/learn/papers/${paper.slug}`, currentMocksUrl)}
                    className="hover:underline"
                    prefetch={false}
                  >
                    {paper.title}
                  </Link>
                </h3>
                <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> {paper.durationMinutes} min
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Trophy className="h-3.5 w-3.5" /> {paper.attemptCount} attempts
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <Link
                  href={`/learn/mock/${paper.id}`}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  prefetch={false}
                >
                  <Play className="h-3.5 w-3.5" />
                  Attempt CBT
                </Link>
                <Link
                  href={withReturnTo(`/learn/papers/${paper.slug}`, currentMocksUrl)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  prefetch={false}
                >
                  View Questions
                </Link>
              </div>
            </article>
          )}
          className="flex flex-col gap-4"
          emptyMessage={listEmptyMessage(
            appliedQuery,
            "Published previous-year papers are coming soon. In the meantime, launch a custom timed drill above or contribute a PYQ to the Question Bank.",
            appliedFilterKey.length > 0,
          )}
        />
      </section>
    </div>
  );
}
