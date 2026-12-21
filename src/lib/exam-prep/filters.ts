/**
 * Filter surface for the Learning Zone lists.
 *
 * Exam, subject and unit are server-resolved vocabulary (syllabus tables), not
 * an enum, so the spec is built per request and parsed with the same
 * {@link FilterSpec} machinery Journal Finder and the opportunity lists use.
 * Values stay single-select: the content loaders accept one exam/subject/unit
 * slug, and a unit belongs to exactly one subject.
 *
 * `column` is descriptive only here. The exam loaders resolve the relation by
 * slug (`subject: { slug }`, `examType`), they never feed this spec to
 * `buildFilterWhere`.
 */
import { EXAM_TYPE_LABELS } from "@/lib/exam-prep/syllabus";
import type { FilterField, FilterSpec } from "@/lib/list-filters/types";

/** The subset of a syllabus subject the filter chips need. */
export type ExamSubjectFilterSource = {
  id: string;
  name: string;
  slug: string;
  examType: string;
  questionCount?: number;
  units?: ReadonlyArray<{
    id: string;
    unitNumber: number;
    title: string;
    slug: string;
    questionCount?: number;
  }>;
};

/** URL value for an ExamType ("UGC_NET" -> "ugc-net"). */
export function examTypeToSlug(examType: string): string {
  return examType.toLowerCase().replace(/_/g, "-");
}

/** ExamType for a URL value ("ugc-net" -> "UGC_NET"), if known. */
export function examSlugToType(
  slug?: string,
): keyof typeof EXAM_TYPE_LABELS | undefined {
  if (!slug) return undefined;
  const hit = (Object.keys(EXAM_TYPE_LABELS) as Array<keyof typeof EXAM_TYPE_LABELS>).find(
    (key) => examTypeToSlug(key) === slug,
  );
  return hit;
}

function examField(subjects: readonly ExamSubjectFilterSource[]): FilterField {
  const seen = new Set<string>();
  const options = [];
  for (const subject of subjects) {
    if (seen.has(subject.examType)) continue;
    seen.add(subject.examType);
    options.push({
      value: examTypeToSlug(subject.examType),
      label:
        EXAM_TYPE_LABELS[
          subject.examType as keyof typeof EXAM_TYPE_LABELS
        ] ?? subject.examType,
    });
  }
  return {
    key: "exam",
    label: "Exam",
    column: "examType",
    options,
  };
}

function subjectField(
  subjects: readonly ExamSubjectFilterSource[],
  activeExam?: string,
): FilterField {
  const examType = examSlugToType(activeExam);
  const visible = examType
    ? subjects.filter((subject) => subject.examType === examType)
    : subjects;
  return {
    key: "subject",
    label: "Subject",
    column: "subjectId",
    // Counts are deliberately absent: they used to be a live `_count` over
    // ExamQuestion on every request. The syllabus hub is where per-unit detail
    // belongs.
    options: visible.map((subject) => ({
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
  activeExam?: string,
): FilterSpec {
  return [examField(subjects), subjectField(subjects, activeExam)];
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
  activeExam?: string,
): FilterSpec {
  const activeSubject = activeSubjectSlug
    ? subjects.find((subject) => subject.slug === activeSubjectSlug)
    : undefined;

  return [
    examField(subjects),
    subjectField(subjects, activeExam),
    unitField(activeSubject),
    statusField(),
  ];
}
