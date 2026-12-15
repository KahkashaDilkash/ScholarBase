/**
 * Filter surface for the Learning Zone lists.
 *
 * Subject and unit are server-resolved vocabulary (syllabus tables), not an
 * enum, so the spec is built per request and parsed with the same
 * {@link FilterSpec} machinery Journal Finder and the opportunity lists use.
 * Values stay single-select: the content loaders accept one subject/unit slug,
 * and a unit belongs to exactly one subject.
 *
 * `column` is descriptive only here. The exam loaders resolve the relation by
 * slug (`subject: { slug }`), they never feed this spec to `buildFilterWhere`.
 */
import type { FilterField, FilterSpec } from "@/lib/list-filters/types";

/** The subset of a syllabus subject the filter chips need. */
export type ExamSubjectFilterSource = {
  id: string;
  name: string;
  slug: string;
  units?: ReadonlyArray<{
    id: string;
    unitNumber: number;
    title: string;
    slug: string;
  }>;
  _count?: {
    questions?: number;
  };
};

function subjectField(
  subjects: readonly ExamSubjectFilterSource[],
  withQuestionCounts: boolean,
): FilterField {
  return {
    key: "subject",
    label: "Subject",
    column: "subjectId",
    options: subjects.map((subject) => {
      const count = subject._count?.questions;
      return {
        value: subject.slug,
        label:
          withQuestionCounts && count !== undefined
            ? `${subject.name} (${count})`
            : subject.name,
      };
    }),
  };
}

function unitField(subject?: ExamSubjectFilterSource): FilterField {
  return {
    key: "unit",
    label: "Unit",
    column: "unitId",
    options: (subject?.units ?? []).map((unit) => ({
      value: unit.slug,
      label: `Unit ${unit.unitNumber}: ${unit.title}`,
    })),
  };
}

/** Subject-only spec for tabs that do not narrow by unit (leaderboards). */
export function buildExamSubjectFilterSpec(
  subjects: readonly ExamSubjectFilterSource[],
): FilterSpec {
  return [subjectField(subjects, false)];
}

/**
 * Question Bank spec.
 *
 * The unit field is always present so the URL parser can drop a stale
 * `?unit=` once its subject is gone; without a subject it has no options and
 * `ListFilterBar` hides it. With a subject, its options can never mix units
 * from different subjects.
 */
export function buildExamQuestionFilterSpec(
  subjects: readonly ExamSubjectFilterSource[],
  activeSubjectSlug?: string,
): FilterSpec {
  const activeSubject = activeSubjectSlug
    ? subjects.find((subject) => subject.slug === activeSubjectSlug)
    : undefined;

  return [subjectField(subjects, true), unitField(activeSubject)];
}
