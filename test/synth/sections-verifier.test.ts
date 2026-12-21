import { describe, expect, it } from "vitest";
import { chunkAcademicSections } from "@/lib/synth/sections";
import { verifyVerbatimQuote } from "@/lib/synth/verifier";

describe("chunkAcademicSections", () => {
  it("strips trailing References section after the first quarter of the paper", () => {
    const raw = `Abstract
We examine 450 Indian manufacturing firms using GMM.

1. Introduction
Sustainability disclosures grew sharply after 2021.

2. Methodology
We estimate two-step system GMM with Stata 18.

3. Results
The coefficient is positive and significant (p < 0.01).

References
[1] Author A (2020) Some cited paper.`;

    const res = chunkAcademicSections(raw);
    expect(res.strippedReferences).toBe(true);
    expect(res.cleanedText).toContain("Stata 18");
    expect(res.cleanedText).not.toContain("Some cited paper");
  });

  it("does not catastrophically backtrack on long numeric lines", () => {
    const numericLine = `${"1".repeat(60)} not-a-heading`;
    const raw = `Abstract
Short abstract.

${numericLine}

Conclusion
Done.`;
    const start = performance.now();
    const res = chunkAcademicSections(raw);
    expect(performance.now() - start).toBeLessThan(100);
    expect(res.cleanedText).toContain(numericLine);
  });
});

describe("verifyVerbatimQuote", () => {
  const source =
    "Our final sample comprises 1,240 firm-year observations from NSE-listed enterprises between 2016 and 2023. We employ SmartPLS 4 for PLS-SEM path modeling.";

  it("verifies exact verbatim quotes", () => {
    const res = verifyVerbatimQuote(
      "Our final sample comprises 1,240 firm-year observations from NSE-listed enterprises",
      source,
    );
    expect(res.isVerified).toBe(true);
    expect(res.matchType).toBe("exact");
  });

  it("verifies quotes across PDF line-break hyphenation", () => {
    const pdfSource =
      "We employ SmartPLS 4 for structural equa-\ntion modeling across 1,240 observations.";
    const res = verifyVerbatimQuote(
      "We employ SmartPLS 4 for structural equation modeling",
      pdfSource,
    );
    expect(res.isVerified).toBe(true);
  });

  it("flags fabricated quotes as unverified", () => {
    const res = verifyVerbatimQuote(
      "We analyzed 9,999 European hospitals using Python TensorFlow.",
      source,
    );
    expect(res.isVerified).toBe(false);
    expect(res.matchType).toBe("unverified");
  });
});
