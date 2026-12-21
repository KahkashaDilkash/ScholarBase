import { describe, expect, it } from "vitest";

import {
  buildExamQuestionFilterSpec,
  buildExamSubjectFilterSpec,
  examSlugToType,
  examTypeToSlug,
  type ExamSubjectFilterSource,
} from "@/lib/exam-prep/filters";

const subjects: ExamSubjectFilterSource[] = [
  {
    id: "s1",
    name: "General Paper",
    slug: "general",
    examType: "UGC_NET",
    units: [
      { id: "u1", unitNumber: 1, title: "Teaching Aptitude", slug: "teaching" },
      { id: "u2", unitNumber: 2, title: "Research Aptitude", slug: "research" },
    ],
  },
  {
    id: "s2",
    name: "Commerce",
    slug: "commerce",
    examType: "UGC_NET",
    units: [
      { id: "u3", unitNumber: 1, title: "Accounting", slug: "accounting" },
    ],
  },
  {
    id: "s3",
    name: "Life Sciences",
    slug: "csir-net-life-sciences",
    examType: "CSIR_NET",
    units: [],
  },
];

describe("Learning Zone filter specs", () => {
  it("puts the exam filter before the subject filter", () => {
    const spec = buildExamQuestionFilterSpec(subjects);

    expect(spec.map((field) => field.key)).toEqual([
      "exam",
      "subject",
      "unit",
      "status",
    ]);
    expect(spec[0].options.map((option) => option.label)).toEqual([
      "UGC-NET",
      "CSIR-NET",
    ]);
    // No live counts in the labels: they came from a per-request `_count`.
    expect(spec[1].options.map((option) => option.label)).toEqual([
      "General Paper",
      "Commerce",
      "Life Sciences",
    ]);
    expect(spec[2].options).toEqual([]);
    expect(spec[3].options.map((option) => option.value)).toEqual([
      "answered",
      "unanswered",
      "no-answers",
    ]);
  });

  it("narrows subject options to the selected exam", () => {
    const spec = buildExamQuestionFilterSpec(subjects, undefined, "csir-net");

    expect(spec[1].options.map((option) => option.label)).toEqual([
      "Life Sciences",
    ]);
  });

  it("adds the active subject's units to the unit chip", () => {
    const spec = buildExamQuestionFilterSpec(subjects, "commerce");

    expect(spec[2].options.map((option) => option.label)).toEqual([
      "Unit 1: Accounting",
    ]);
  });

  it("keeps an empty unit field for an unknown subject so stale URLs are parsed away", () => {
    const spec = buildExamQuestionFilterSpec(subjects, "missing");

    expect(spec[2].options).toEqual([]);
  });

  it("keeps leaderboard subjects label-only and exam-first", () => {
    const spec = buildExamSubjectFilterSpec(subjects);

    expect(spec.map((field) => field.key)).toEqual(["exam", "subject"]);
    expect(spec[1].options.map((option) => option.label)).toEqual([
      "General Paper",
      "Commerce",
      "Life Sciences",
    ]);
  });

  it("round-trips exam slugs", () => {
    expect(examTypeToSlug("CSIR_NET")).toBe("csir-net");
    expect(examSlugToType("ugc-net")).toBe("UGC_NET");
    expect(examSlugToType("nope")).toBeUndefined();
  });
});
