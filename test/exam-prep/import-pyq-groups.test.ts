/**
 * Group upsert matching for the PYQ importer.
 *
 * The property that matters: a repeated group title must never make two
 * different groups collapse into one row. Title matching is only safe when
 * the title is unique in the payload; otherwise the stimulus prefix decides.
 */
import { describe, expect, it } from "vitest";
import { findExistingGroup } from "../../scripts/exam-prep/import-pyq.mjs";

type ExistingGroup = { id: string; title: string | null; stimulusText: string };

const existing: ExistingGroup[] = [
  { id: "g1", title: "Passage", stimulusText: "First passage about epistemology and knowledge" },
  { id: "g2", title: "Passage", stimulusText: "Second passage about pedagogy and curriculum" },
];

describe("findExistingGroup", () => {
  it("matches by stimulus prefix when a title repeats", () => {
    const group = { title: "Passage", stimulusText: "Second passage about pedagogy and curriculum" };
    const titleCounts = new Map([["Passage", 2]]);

    const match = findExistingGroup(existing, group, group.stimulusText, titleCounts);

    expect(match?.id).toBe("g2");
  });

  it("falls back to a unique title when the stimulus text changed", () => {
    const group = { title: "Diagram", stimulusText: "A rewritten stimulus" };
    const rows = [...existing, { id: "g3", title: "Diagram", stimulusText: "Old wording" }];
    const titleCounts = new Map([
      ["Passage", 2],
      ["Diagram", 1],
    ]);

    const match = findExistingGroup(rows, group, group.stimulusText, titleCounts);

    expect(match?.id).toBe("g3");
  });

  it("does not match a repeated title against the wrong group", () => {
    const group = { title: "Passage", stimulusText: "A brand new passage" };
    const titleCounts = new Map([["Passage", 2]]);

    expect(findExistingGroup(existing, group, group.stimulusText, titleCounts)).toBeUndefined();
  });
});
