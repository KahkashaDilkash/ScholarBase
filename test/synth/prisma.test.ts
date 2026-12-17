import { describe, expect, it } from "vitest";
import {
  buildPrismaMethodsParagraph,
  calculateCohensKappa,
  computePrisma2020Counts,
  summarizeExclusionReasons,
} from "@/lib/synth/prisma";

describe("calculateCohensKappa", () => {
  it("returns 1.0 for perfect dual-reviewer agreement", () => {
    const res = calculateCohensKappa([
      { reviewPaperId: "p1", userId: "u1", decision: "INCLUDED" },
      { reviewPaperId: "p1", userId: "u2", decision: "INCLUDED" },
      { reviewPaperId: "p2", userId: "u1", decision: "EXCLUDED" },
      { reviewPaperId: "p2", userId: "u2", decision: "EXCLUDED" },
    ]);
    expect(res.kappa).toBe(1);
    expect(res.agreementPercent).toBe(100);
    expect(res.pairCount).toBe(2);
  });

  it("returns null when fewer than 2 reviewers screened any paper", () => {
    const res = calculateCohensKappa([
      { reviewPaperId: "p1", userId: "u1", decision: "INCLUDED" },
    ]);
    expect(res.kappa).toBeNull();
    expect(res.pairCount).toBe(0);
  });
});

describe("computePrisma2020Counts", () => {
  it("computes accurate PRISMA 2020 box counts and exclusion reasons", () => {
    const counts = computePrisma2020Counts({
      recordsIdentified: 120,
      duplicatesRemoved: 20,
      papers: [
        {
          id: "1",
          stage: "TITLE_ABSTRACT",
          finalStatus: "EXCLUDED",
          exclusionReason: "Wrong population",
          fullTextSource: "NONE",
        },
        {
          id: "2",
          stage: "FULL_TEXT",
          finalStatus: "EXCLUDED",
          exclusionReason: "Full text unavailable",
          fullTextSource: "NONE",
        },
        {
          id: "3",
          stage: "FULL_TEXT",
          finalStatus: "EXCLUDED",
          exclusionReason: "No empirical data",
          fullTextSource: "OA_URL",
        },
        {
          id: "4",
          stage: "INCLUDED",
          finalStatus: "INCLUDED",
          exclusionReason: null,
          fullTextSource: "LOCAL_BROWSER_PDF",
        },
      ],
      decisions: [],
    });

    expect(counts.recordsIdentified).toBe(120);
    expect(counts.duplicatesRemoved).toBe(20);
    expect(counts.recordsScreened).toBe(4);
    expect(counts.excludedTitleAbstract).toBe(1);
    expect(counts.reportsSought).toBe(3);
    expect(counts.reportsNotRetrieved).toBe(1);
    expect(counts.reportsAssessed).toBe(2);
    expect(counts.excludedFullText).toBe(1);
    expect(counts.studiesIncluded).toBe(1);
    expect(counts.titleAbstractExclusionReasons).toEqual([
      { reason: "Wrong population", count: 1 },
    ]);
    expect(counts.fullTextExclusionReasons).toEqual([
      { reason: "No empirical data", count: 1 },
    ]);

    const methods = buildPrismaMethodsParagraph({
      projectTitle: "ESG Review",
      counts,
      searchLogs: [
        {
          sourceDatabase: "OPENALEX",
          queryString: "ESG",
          executedAt: "2026-12-11T00:00:00.000Z",
          totalHits: 120,
        },
      ],
    });
    expect(methods).toContain("PRISMA 2020 guidelines");
    expect(methods).toContain("n = 1 studies included");
    expect(methods).toContain("n = 1 reports were excluded (primary reasons: No empirical data (n = 1))");
    expect(methods).not.toContain("Wrong population");
  });

  it("keeps title/abstract reasons out of the full-text bucket and methods prose", () => {
    const counts = computePrisma2020Counts({
      recordsIdentified: 10,
      duplicatesRemoved: 0,
      papers: [
        {
          id: "1",
          stage: "TITLE_ABSTRACT",
          finalStatus: "EXCLUDED",
          exclusionReason: "No empirical data / conceptual only",
          fullTextSource: "NONE",
        },
        {
          id: "2",
          stage: "INCLUDED",
          finalStatus: "INCLUDED",
          exclusionReason: null,
          fullTextSource: "OA_URL",
        },
        {
          id: "3",
          stage: "INCLUDED",
          finalStatus: "INCLUDED",
          exclusionReason: null,
          fullTextSource: "OA_URL",
        },
      ],
      decisions: [],
    });

    expect(counts.excludedFullText).toBe(0);
    expect(counts.fullTextExclusionReasons).toEqual([]);
    expect(counts.titleAbstractExclusionReasons).toEqual([
      { reason: "No empirical data / conceptual only", count: 1 },
    ]);

    const methods = buildPrismaMethodsParagraph({
      projectTitle: "PICO Review",
      counts,
      searchLogs: [],
    });
    expect(methods).toContain(
      "Following full-text assessment, n = 0 reports were excluded, leaving n = 2 studies included in the final synthesis.",
    );
    expect(methods).not.toContain("No empirical data / conceptual only");
  });

  it("accounts for unspecified reasons and rolls up extra reasons so diagram totals match n", () => {
    const counts = computePrisma2020Counts({
      recordsIdentified: 10,
      duplicatesRemoved: 0,
      papers: [
        { id: "1", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: "Not in target journal quality tier", fullTextSource: "NONE" },
        { id: "2", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: "Not in target journal quality tier", fullTextSource: "NONE" },
        { id: "3", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: "Wrong methodology or study design", fullTextSource: "NONE" },
        { id: "4", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: null, fullTextSource: "NONE" },
        { id: "5", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: "Duplicate record", fullTextSource: "NONE" },
        { id: "6", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: "Non-English full text", fullTextSource: "NONE" },
        { id: "7", stage: "TITLE_ABSTRACT", finalStatus: "EXCLUDED", exclusionReason: "Out of date", fullTextSource: "NONE" },
      ],
      decisions: [],
    });

    expect(counts.excludedTitleAbstract).toBe(7);
    expect(counts.titleAbstractExclusionReasons).toContainEqual({
      reason: "Unspecified reason",
      count: 1,
    });

    const summarized5 = summarizeExclusionReasons(counts.titleAbstractExclusionReasons, 5);
    expect(summarized5).toHaveLength(5);
    expect(summarized5.reduce((s, r) => s + r.count, 0)).toBe(7);
    expect(summarized5[4].reason).toBe("Other reasons");
    expect(summarized5[4].count).toBe(2);
  });
});
