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
  questionCount?: number;
  units?: ReadonlyArray<{
    id: string;
    unitNumber: number;
    title: string;
    slug: string;
    questionCount?: number;
  }>;
};

function subjectField(
  subjects: readonly ExamSubjectFilterSource[],
): FilterField {
  return {
    key: "subject",
    label: "Subject",
    column: "subjectId",
    // Counts are deliberately absent: they used to be a live `_count` over
    // ExamQuestion on every request. The syllabus hub is where per-unit detail
    // belongs.
    options: subjects.map((subject) => ({
      value: subject.slug,
      label: subject.name,
    })),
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

function statusField(): FilterField {
  return {
    key: "status",
    label: "Answer Status",
    column: "answerStatus",
    options: [
      { value: "answered", label: "Solved / Has Key" },
      { value: "unanswered", label: "Needs Key" },
      { value: "no-answers", label: "No Community Answers" },
    ],
  };
}

/** Subject-only spec for tabs that do not narrow by unit (leaderboards). */
export function buildExamSubjectFilterSpec(
  subjects: readonly ExamSubjectFilterSource[],
): FilterSpec {
  return [subjectField(subjects)];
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

  return [subjectField(subjects), unitField(activeSubject), statusField()];
}
