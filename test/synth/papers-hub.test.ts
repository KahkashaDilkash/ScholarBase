import { beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_URL } from "@/constants/seo";
import {
  PAPER_SITEMAP_SHARDS,
  paperSitemapUrls,
  SITEMAP_CACHE_SHARD_SIZE,
} from "@/lib/sitemap";
import {
  formatApaCitation,
  formatSummaryFieldLabel,
  getCandidateExternalUrl,
  hasRankedJournalQuality,
  mergeStructuredSummaries,
  parseStructuredSummary,
  toImportCandidatePayload,
} from "@/lib/synth/paper-seo";
import {
  buildIndexablePapersWhere,
  getJournalOpenAlexFallbackPapers,
  getRelatedAnalyzedPapers,
  type JournalHubContext,
} from "@/lib/synth/papers";
import { shouldPromoteWorkIndexable } from "@/lib/synth/seo-enrichment";
import type { ExtractedCellPayload, PaperCandidate } from "@/lib/synth/types";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  searchOpenAlexPapers: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  default: {
    literatureWork: {
      findMany: mocks.findMany,
    },
  },
}));

vi.mock("@/lib/synth/openalex", () => ({
  searchOpenAlexPapers: (...args: unknown[]) => mocks.searchOpenAlexPapers(...args),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
}));

import { generateMetadata } from "@/app/synth/papers/page";
import sitemap, { generateSitemaps } from "@/app/synth/papers/sitemap";

describe("Paper SEO Helpers (/data tier alignment & summary merging)", () => {
  it("recognizes /data-populated quality tiers (ABDC, SJR, JCR, WoS, Scopus Indexed)", () => {
    expect(hasRankedJournalQuality(null)).toBe(false);
    expect(
      hasRankedJournalQuality({
        abdcRanking: "NONE",
        sjrQuartile: "NONE",
        jcrQuartile: "NONE",
        scopusQuartile: "NONE",
        scopusIndexStatus: "NOT_FOUND",
        wosIndex: "NONE",
      }),
    ).toBe(false);
    expect(hasRankedJournalQuality({ scopusIndexStatus: "STALE" })).toBe(false);

    expect(hasRankedJournalQuality({ sjrQuartile: "Q1" })).toBe(true);
    expect(hasRankedJournalQuality({ jcrQuartile: "Q2" })).toBe(true);
    expect(hasRankedJournalQuality({ abdcRanking: "A_STAR" })).toBe(true);
    expect(hasRankedJournalQuality({ scopusIndexStatus: "VERIFIED" })).toBe(true);
    expect(hasRankedJournalQuality({ wosIndex: "ESCI" })).toBe(true);
  });

  it("promotes indexable papers using SJR Q1 or JCR Q1 even without scopusQuartile", () => {
    const sjrCandidate: PaperCandidate = {
      tempId: "W2",
      openAlexId: "W2",
      doi: "10.1000/sjr",
      title: "Panel Study",
      authors: ["B"],
      publicationYear: 2025,
      abstract: "Abstract",
      journalName: "Q1 Journal",
      journalIssn: "00001111",
      openAlexSourceId: "S2",
      oaPdfUrl: "https://example.org/q1.pdf",
      landingUrl: "https://example.org/q1",
      citationCount: 15,
      referencedCount: 8,
      referencedWorks: [],
      journalTier: {
        journalId: "j2",
        journalTitle: "Q1 Journal",
        abdcRanking: "NONE",
        scopusQuartile: "NONE",
        scopusIndexStatus: "VERIFIED",
        sjrQuartile: "Q1",
        wosIndex: "NONE",
        wosQuartile: "NONE",
        jcrImpactFactor: null,
        jcrQuartile: "NONE",
        openAccess: "GOLD",
        openAlexDoajListed: true,
        openAlexSourceId: "S2",
      },
    };

    const threeVerified: ExtractedCellPayload[] = [
      { columnKey: "methodology", value: "DID", verbatimQuote: "q1", sectionHint: null, isQuoteVerified: true },
      { columnKey: "tools_software", value: "Stata", verbatimQuote: "q2", sectionHint: null, isQuoteVerified: true },
      { columnKey: "dataset_sample", value: "N=500", verbatimQuote: "q3", sectionHint: null, isQuoteVerified: true },
    ];

    expect(shouldPromoteWorkIndexable(sjrCandidate, threeVerified)).toBe(true);
  });

  it("merges structured summaries without wiping prior verified columns", () => {
    const existing = {
      methodology: {
        value: "Difference-in-Differences",
        verbatimQuote: "We estimate a DID regression.",
        isQuoteVerified: true,
      },
      tools_software: {
        value: "Stata 18",
        verbatimQuote: "All regressions run in Stata 18.",
        isQuoteVerified: true,
      },
      key_findings: {
        value: "Draft summary",
        verbatimQuote: null,
        isQuoteVerified: false,
      },
    };

    const merged = mergeStructuredSummaries(existing, {
      methodology: {
        value: "Unverified custom note",
        verbatimQuote: null,
        isQuoteVerified: false,
      },
      key_findings: {
        value: "Carbon tax reduces emissions by 12%",
        verbatimQuote: "emissions fell by 12% post-policy",
        isQuoteVerified: true,
      },
      country_focus: {
        value: "India",
        verbatimQuote: "Indian manufacturing firms",
        isQuoteVerified: true,
      },
    });

    expect(merged.methodology.value).toBe("Difference-in-Differences");
    expect(merged.tools_software.value).toBe("Stata 18");
    expect(merged.key_findings.value).toBe("Carbon tax reduces emissions by 12%");
    expect(merged.country_focus.value).toBe("India");
    expect(Object.keys(parseStructuredSummary(merged))).toHaveLength(4);
  });

  it("formats APA citation strings and readable field labels", () => {
    expect(formatSummaryFieldLabel("tools_software")).toBe("Tools & Software");
    expect(formatSummaryFieldLabel("sample_context_notes")).toBe("Sample Context Notes");

    const apa = formatApaCitation({
      authors: ["A. Smith", "B. Lee", "C. Patel", "D. Kim"],
      publicationYear: 2025,
      title: "ESG Disclosure and Debt Costs.",
      journalName: "Journal of Corporate Finance",
      doi: "https://doi.org/10.1016/j.jcorpfin.2025.01",
    });
    expect(apa).toBe(
      "A. Smith, B. Lee, C. Patel, et al. (2025). ESG Disclosure and Debt Costs. Journal of Corporate Finance. https://doi.org/10.1016/j.jcorpfin.2025.01",
    );

    expect(
      getCandidateExternalUrl({
        landingUrl: null,
        doi: "https://doi.org/10.1016/j.jcorpfin.2025.01",
      }),
    ).toBe("https://doi.org/10.1016/j.jcorpfin.2025.01");

    const payload = toImportCandidatePayload({
      tempId: "W9",
      openAlexId: "W9",
      doi: "10.1000/xyz",
      title: "Battery Degradation",
      authors: ["A"],
      publicationYear: 2024,
      abstract: "Abstract",
      journalName: "JPS",
      journalIssn: "03787753",
      openAlexSourceId: "S1",
      oaPdfUrl: null,
      landingUrl: "https://example.org",
      citationCount: 10,
      referencedCount: 5,
      referencedWorks: [],
      journalTier: null,
    });
    expect(payload.title).toBe("Battery Degradation");
    expect(payload.journalTier).toBeNull();
  });
});

describe("Analyzed Papers Query Builder & Sitemap Shards", () => {
  beforeEach(() => {
    mocks.findMany.mockReset();
  });

  it("builds Journal Finder spec queries joined cleanly through LiteratureWork.journal", () => {
    const where = buildIndexablePapersWhere({
      query: "SmartPLS",
      filters: { sjr: ["Q1"], abdc: ["A_STAR"], oa: ["DIAMOND"] },
    });

    expect(where).toEqual({
      AND: [
        { isIndexable: true, slug: { not: null } },
        {
          journal: {
            AND: [
              { sjrQuartile: { in: ["Q1"] } },
              { abdcRanking: { in: ["A_STAR"] } },
              { openAccess: { in: ["DIAMOND"] } },
            ],
          },
        },
        {
          OR: [
            { title: { contains: "SmartPLS", mode: "insensitive" } },
            { journalName: { contains: "SmartPLS", mode: "insensitive" } },
            { abstract: { contains: "SmartPLS", mode: "insensitive" } },
          ],
        },
      ],
    });
  });

  it("enumerates and generates dedicated /synth/papers sitemap shards", async () => {
    await expect(generateSitemaps()).resolves.toEqual(
      Array.from({ length: PAPER_SITEMAP_SHARDS }, (_, id) => ({ id })),
    );
    expect(paperSitemapUrls(2)).toEqual([
      `${SITE_URL}/synth/papers/sitemap/0.xml`,
      `${SITE_URL}/synth/papers/sitemap/1.xml`,
    ]);

    const enrichedAt = new Date("2026-12-10T00:00:00.000Z");
    mocks.findMany.mockResolvedValue([
      { slug: "esg-disclosure-abc123", enrichedAt, createdAt: enrichedAt },
    ]);

    await expect(sitemap({ id: Promise.resolve("1") })).resolves.toEqual([
      {
        url: `${SITE_URL}/synth/papers/esg-disclosure-abc123`,
        lastModified: enrichedAt,
      },
    ]);
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: SITEMAP_CACHE_SHARD_SIZE,
        take: SITEMAP_CACHE_SHARD_SIZE,
      }),
    );
  });

  it("loads live OpenAlex journal fallback without duplicating analyzed works and keeps filtered metadata noindex", async () => {
    mocks.searchOpenAlexPapers.mockReset();

    const journalWithoutOa: JournalHubContext = {
      id: "j-no-oa",
      title: "Local Journal",
      issn: null,
      publisher: null,
      openAlexId: null,
      abdcRanking: "A",
      scopusQuartile: "NONE",
      scopusIndexStatus: "UNKNOWN",
      sjrQuartile: "NONE",
      wosIndex: "NONE",
      jcrImpactFactor: null,
      jcrQuartile: "NONE",
      openAccess: "UNKNOWN",
      openAlexDoajListed: null,
    };
    await expect(
      getJournalOpenAlexFallbackPapers({ journal: journalWithoutOa }),
    ).resolves.toEqual([]);
    expect(mocks.searchOpenAlexPapers).not.toHaveBeenCalled();

    const journalWithOa: JournalHubContext = {
      ...journalWithoutOa,
      id: "j-oa",
      title: "Journal of Power Sources",
      openAlexId: "S123456",
      sjrQuartile: "Q1",
    };
    mocks.searchOpenAlexPapers.mockResolvedValue({
      results: [
        { tempId: "W1", openAlexId: "W1", title: "Already Analyzed" },
        { tempId: "W2", openAlexId: "W2", title: "Fresh Live Paper" },
      ],
      totalOpenAlexHits: 2,
    });

    const fallback = await getJournalOpenAlexFallbackPapers({
      journal: journalWithOa,
      excludeOpenAlexIds: ["W1"],
    });
    expect(fallback.map((p) => p.title)).toEqual(["Fresh Live Paper"]);

    const meta = await generateMetadata({
      searchParams: Promise.resolve({ journalId: "j-oa" }),
    });
    expect(meta.robots).toMatchObject({ index: false, follow: false });
  });

  it("prefers same-journal related papers and revives serialized enrichedAt dates", async () => {
    mocks.findMany.mockResolvedValueOnce([
      {
        id: "w-other",
        journalId: "j-2",
        citationCount: 100,
        enrichedAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "w-same",
        journalId: "j-1",
        citationCount: 10,
        enrichedAt: "2026-12-02T00:00:00.000Z",
      },
    ]);

    const related = await getRelatedAnalyzedPapers({
      workId: "w-src",
      journalId: "j-1",
      publicationYear: 2025,
      take: 2,
    });

    expect(related.map((p) => p.id)).toEqual(["w-same", "w-other"]);
    expect(related[0].enrichedAt).toBeInstanceOf(Date);
    expect(related[0].enrichedAt?.toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });
});
