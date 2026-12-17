import type { Prisma2020Counts } from "./types";

export interface DecisionPairInput {
  reviewPaperId: string;
  userId: string;
  decision: "INCLUDED" | "EXCLUDED" | "MAYBE";
}

/**
 * Compute Cohen's Kappa (κ) across dual-screened papers where at least 2 reviewers
 * cast a clear INCLUDED / EXCLUDED vote at the same screening stage.
 */
export function calculateCohensKappa(decisions: DecisionPairInput[]): {
  kappa: number | null;
  agreementPercent: number | null;
  pairCount: number;
} {
  const byPaper = new Map<string, Array<"INCLUDED" | "EXCLUDED">>();

  for (const d of decisions) {
    if (d.decision !== "INCLUDED" && d.decision !== "EXCLUDED") continue;
    const list = byPaper.get(d.reviewPaperId) ?? [];
    list.push(d.decision);
    byPaper.set(d.reviewPaperId, list);
  }

  const pairs: Array<["INCLUDED" | "EXCLUDED", "INCLUDED" | "EXCLUDED"]> = [];
  for (const votes of byPaper.values()) {
    if (votes.length >= 2) {
      pairs.push([votes[0], votes[1]]);
    }
  }

  if (pairs.length === 0) {
    return { kappa: null, agreementPercent: null, pairCount: 0 };
  }

  let agree = 0;
  let r1Inc = 0;
  let r2Inc = 0;
  for (const [a, b] of pairs) {
    if (a === b) agree++;
    if (a === "INCLUDED") r1Inc++;
    if (b === "INCLUDED") r2Inc++;
  }

  const n = pairs.length;
  const po = agree / n;
  const p1Inc = r1Inc / n;
  const p2Inc = r2Inc / n;
  const pe = p1Inc * p2Inc + (1 - p1Inc) * (1 - p2Inc);

  const kappa = pe >= 1 ? 1 : Number(((po - pe) / (1 - pe)).toFixed(3));
  const agreementPercent = Number((po * 100).toFixed(1));

  return { kappa, agreementPercent, pairCount: n };
}

export function computePrisma2020Counts(params: {
  recordsIdentified: number;
  duplicatesRemoved: number;
  papers: Array<{
    id: string;
    stage: "TITLE_ABSTRACT" | "FULL_TEXT" | "INCLUDED";
    finalStatus: "PENDING" | "INCLUDED" | "EXCLUDED" | "MAYBE" | "CONFLICT";
    exclusionReason: string | null;
    fullTextSource: "NONE" | "OA_URL" | "LOCAL_BROWSER_PDF" | "ABSTRACT_ONLY";
  }>;
  decisions: Array<{
    reviewPaperId: string;
    userId: string;
    stage: "TITLE_ABSTRACT" | "FULL_TEXT" | "INCLUDED";
    decision: "PENDING" | "INCLUDED" | "EXCLUDED" | "MAYBE" | "CONFLICT";
  }>;
}): Prisma2020Counts {
  const { recordsIdentified, duplicatesRemoved, papers, decisions } = params;

  const recordsScreened = papers.length;
  const excludedTitleAbstract = papers.filter(
    (p) => p.stage === "TITLE_ABSTRACT" && p.finalStatus === "EXCLUDED",
  ).length;

  const fullTextStagePapers = papers.filter(
    (p) => p.stage === "FULL_TEXT" || p.stage === "INCLUDED",
  );
  const reportsSought = fullTextStagePapers.length;
  const reportsNotRetrieved = fullTextStagePapers.filter(
    (p) =>
      p.stage === "FULL_TEXT" &&
      p.finalStatus === "EXCLUDED" &&
      p.exclusionReason?.toLowerCase().includes("unavailable"),
  ).length;
  const reportsAssessed = Math.max(0, reportsSought - reportsNotRetrieved);
  const excludedFullText = fullTextStagePapers.filter(
    (p) =>
      p.stage === "FULL_TEXT" &&
      p.finalStatus === "EXCLUDED" &&
      !p.exclusionReason?.toLowerCase().includes("unavailable"),
  ).length;

  const studiesIncluded = papers.filter(
    (p) => p.stage === "INCLUDED" && p.finalStatus === "INCLUDED",
  ).length;

  // Exclusion reasons belong to the stage that produced them: a title/abstract
  // exclusion must never appear under the full-text box (or vice versa).
  const collectReasons = (
    predicate: (paper: (typeof papers)[number]) => boolean,
  ) => {
    const reasonMap = new Map<string, number>();
    for (const p of papers) {
      if (p.finalStatus !== "EXCLUDED" || !predicate(p)) continue;
      const key = p.exclusionReason?.trim() || "Unspecified reason";
      reasonMap.set(key, (reasonMap.get(key) ?? 0) + 1);
    }
    return Array.from(reasonMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);
  };

  const titleAbstractExclusionReasons = collectReasons(
    (p) => p.stage === "TITLE_ABSTRACT",
  );
  const fullTextExclusionReasons = collectReasons(
    (p) =>
      p.stage === "FULL_TEXT" &&
      !p.exclusionReason?.toLowerCase().includes("unavailable"),
  );

  const titleDecisions: DecisionPairInput[] = decisions
    .filter(
      (d) =>
        d.stage === "TITLE_ABSTRACT" &&
        (d.decision === "INCLUDED" || d.decision === "EXCLUDED" || d.decision === "MAYBE"),
    )
    .map((d) => ({
      reviewPaperId: d.reviewPaperId,
      userId: d.userId,
      decision: d.decision as "INCLUDED" | "EXCLUDED" | "MAYBE",
    }));

  const kappaResult = calculateCohensKappa(titleDecisions);

  return {
    recordsIdentified: Math.max(recordsIdentified, recordsScreened + duplicatesRemoved),
    duplicatesRemoved,
    recordsScreened,
    excludedTitleAbstract,
    reportsSought,
    reportsNotRetrieved,
    reportsAssessed,
    excludedFullText,
    studiesIncluded,
    titleAbstractExclusionReasons,
    fullTextExclusionReasons,
    cohensKappa: kappaResult.kappa,
    agreementPercent: kappaResult.agreementPercent,
    pairCount: kappaResult.pairCount,
  };
}

export type ExclusionReasonCount = { reason: string; count: number };

/**
 * Collapses long exclusion-reason lists so every excluded record is accounted
 * for inside bounded PRISMA 2020 diagram boxes (`sum(counts) === total`).
 */
export function summarizeExclusionReasons(
  reasons: ExclusionReasonCount[],
  maxLines = 5,
): ExclusionReasonCount[] {
  if (reasons.length <= maxLines) return reasons;
  const visible = reasons.slice(0, Math.max(1, maxLines - 1));
  const remaining = reasons
    .slice(Math.max(1, maxLines - 1))
    .reduce((sum, item) => sum + item.count, 0);
  return [...visible, { reason: "Other reasons", count: remaining }];
}

export function buildPrismaMethodsParagraph(params: {
  projectTitle: string;
  counts: Prisma2020Counts;
  searchLogs: Array<{
    sourceDatabase: string;
    queryString: string;
    executedAt: Date | string;
    totalHits: number;
  }>;
}): string {
  const { projectTitle, counts, searchLogs } = params;
  const databases = Array.from(new Set(searchLogs.map((l) => l.sourceDatabase))).join(", ") || "OpenAlex";
  const latestDate = searchLogs[0]?.executedAt
    ? new Date(searchLogs[0].executedAt).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const fullTextReasonsText =
    counts.excludedFullText > 0 && counts.fullTextExclusionReasons.length > 0
      ? ` (primary reasons: ${counts.fullTextExclusionReasons
          .slice(0, 4)
          .map((r) => `${r.reason} (n = ${r.count})`)
          .join("; ")})`
      : "";

  const kappaText =
    counts.cohensKappa !== null
      ? ` Inter-rater reliability across ${counts.pairCount} dual-screened records yielded Cohen's κ = ${counts.cohensKappa} (${counts.agreementPercent}% raw agreement).`
      : "";

  return (
    `This systematic literature review ("${projectTitle}") was conducted in accordance with the PRISMA 2020 guidelines using Scholar Synth (ScholarBase). ` +
    `Records were retrieved from ${databases} up to ${latestDate}, identifying n = ${counts.recordsIdentified} total records. ` +
    `After removing n = ${counts.duplicatesRemoved} duplicate records, n = ${counts.recordsScreened} unique titles and abstracts were screened, ` +
    `resulting in n = ${counts.excludedTitleAbstract} exclusions. ` +
    `Of the n = ${counts.reportsSought} reports sought for full-text retrieval, n = ${counts.reportsNotRetrieved} could not be retrieved and n = ${counts.reportsAssessed} were assessed for eligibility. ` +
    `Following full-text assessment, n = ${counts.excludedFullText} reports were excluded${fullTextReasonsText}, leaving n = ${counts.studiesIncluded} studies included in the final synthesis.${kappaText}`
  );
}
