import { describe, expect, it } from "vitest";

import {
  buildExamQuestionFilterSpec,
  buildExamSubjectFilterSpec,
  type ExamSubjectFilterSource,
} from "@/lib/exam-prep/filters";

const subjects: ExamSubjectFilterSource[] = [
  {
    id: "s1",
    name: "General Paper",
    slug: "general",
    units: [
      { id: "u1", unitNumber: 1, title: "Teaching Aptitude", slug: "teaching" },
      { id: "u2", unitNumber: 2, title: "Research Aptitude", slug: "research" },
    ],
  },
  {
    id: "s2",
    name: "Commerce",
    slug: "commerce",
    units: [
      { id: "u3", unitNumber: 1, title: "Accounting", slug: "accounting" },
    ],
  },
];

describe("Learning Zone filter specs", () => {
  it("lists every subject with its question count", () => {
    const spec = buildExamQuestionFilterSpec(subjects);

    expect(spec.map((field) => field.key)).toEqual(["subject", "unit", "status"]);
    // No live counts in the labels: they came from a per-request `_count`.
    expect(spec[0].options.map((option) => option.label)).toEqual([
      "General Paper",
      "Commerce",
    ]);
    expect(spec[1].options).toEqual([]);
    expect(spec[2].options.map((option) => option.value)).toEqual([
      "answered",
      "unanswered",
      "no-answers",
    ]);
  });

  it("adds the active subject's units to the unit chip", () => {
    const spec = buildExamQuestionFilterSpec(subjects, "commerce");

    expect(spec.map((field) => field.key)).toEqual(["subject", "unit", "status"]);
    expect(spec[1].options.map((option) => option.label)).toEqual([
      "Unit 1: Accounting",
    ]);
  });

  it("keeps an empty unit field for an unknown subject so stale URLs are parsed away", () => {
    const spec = buildExamQuestionFilterSpec(subjects, "missing");

    expect(spec.map((field) => field.key)).toEqual(["subject", "unit", "status"]);
    expect(spec[1].options).toEqual([]);
  });

  it("keeps leaderboard subjects label-only", () => {
    const spec = buildExamSubjectFilterSpec(subjects);

    expect(spec).toHaveLength(1);
    expect(spec[0].options.map((option) => option.label)).toEqual([
      "General Paper",
      "Commerce",
    ]);
  });
});
