import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  averageVectors,
  cosineSimilarity,
  scoreQueueVectors,
} from "@/lib/synth/rerank";
import {
  clampSeoEnrichLimit,
  shouldPromoteWorkIndexable,
} from "@/lib/synth/seo-enrichment";
import type { ExtractedCellPayload, PaperCandidate } from "@/lib/synth/types";

const verifyCronSecretMock = vi.fn();
const checkRateLimitMock = vi.fn();
const getUserMock = vi.fn();

vi.mock("@/lib/cron", () => ({
  verifyCronSecret: () => verifyCronSecretMock(),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => checkRateLimitMock(...args),
  RATE_LIMIT_ERROR: "Too many requests.",
  RATE_LIMIT_DEGRADED_ERROR: "Rate limit unavailable.",
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: () => getUserMock(),
    },
  }),
}));

import { GET as enrichCronGet } from "@/app/api/cron/enrich-synth-papers/route";
import { POST as rerankPost } from "@/app/api/synth/rerank/route";
import { POST as enrichDoisPost } from "@/app/api/synth/enrich-dois/route";

describe("V2 Active-Learning Semantic Re-Ranker math", () => {
  it("computes cosine similarity and averages unit centroids cleanly", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0);

    const avg = averageVectors([
      [1, 0],
      [0, 1],
    ]);
    expect(avg).not.toBeNull();
    expect(avg![0]).toBeCloseTo(Math.SQRT1_2);
  });

  it("ranks papers aligned with included seeds higher than excluded noise", () => {
    const scores = scoreQueueVectors({
      positiveVectors: [[1, 0, 0]],
      negativeVectors: [[0, 1, 0]],
      candidates: [
        { id: "relevant", vector: [0.95, 0.05, 0] },
        { id: "noise", vector: [0.05, 0.95, 0] },
      ],
    });
    expect(scores.relevant).toBeGreaterThan(scores.noise);
  });
});

describe("V2 Background SEO Enrichment Gates", () => {
  it("clamps cron batch size safely between 1 and 10", () => {
    expect(clampSeoEnrichLimit(undefined)).toBe(2);
    expect(clampSeoEnrichLimit(0)).toBe(1);
    expect(clampSeoEnrichLimit(50)).toBe(50);
  });

  it("requires both a ranked journal tier and >= 2 verified quotes to promote isIndexable", () => {
    const candidate: PaperCandidate = {
      tempId: "W1",
      openAlexId: "W1",
      doi: "10.1000/test",
      title: "Empirical ESG",
      authors: ["A"],
      publicationYear: 2024,
      abstract: "Abstract",
      journalName: "Top Journal",
      journalIssn: "12345678",
      openAlexSourceId: "S1",
      oaPdfUrl: "https://example.org/p.pdf",
      landingUrl: "https://example.org/p",
      citationCount: 25,
      referencedCount: 10,
      referencedWorks: [],
      journalTier: {
        journalId: "j1",
        journalTitle: "Top Journal",
        abdcRanking: "A",
        scopusQuartile: "NONE",
        scopusIndexStatus: "VERIFIED",
        sjrQuartile: "Q1",
        wosIndex: "SSCI",
        wosQuartile: "Q1",
        jcrImpactFactor: 4.5,
        jcrQuartile: "Q1",
        openAccess: "CLOSED",
        openAlexDoajListed: false,
        openAlexSourceId: "S1",
      },
    };

    const oneVerified: ExtractedCellPayload[] = [
      { columnKey: "a", value: "v", verbatimQuote: "q", sectionHint: null, isQuoteVerified: true },
      { columnKey: "c", value: "v", verbatimQuote: null, sectionHint: null, isQuoteVerified: false },
    ];
    const twoVerified: ExtractedCellPayload[] = [
      ...oneVerified,
      { columnKey: "b", value: "v", verbatimQuote: "q", sectionHint: null, isQuoteVerified: true },
    ];
    const threeVerified: ExtractedCellPayload[] = [
      ...twoVerified,
      { columnKey: "d", value: "v", verbatimQuote: "q", sectionHint: null, isQuoteVerified: true },
    ];

    expect(shouldPromoteWorkIndexable(candidate, oneVerified)).toBe(false);
    expect(shouldPromoteWorkIndexable(candidate, twoVerified)).toBe(true);
    expect(shouldPromoteWorkIndexable(candidate, threeVerified)).toBe(true);
    expect(
      shouldPromoteWorkIndexable({ ...candidate, journalTier: null }, threeVerified),
    ).toBe(false);
  });
});

describe("V2 Route Security Gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyCronSecretMock.mockResolvedValue(false);
    getUserMock.mockResolvedValue({ data: { user: null } });
    checkRateLimitMock.mockResolvedValue({ allowed: true, degraded: false });
  });

  it("GET /api/cron/enrich-synth-papers rejects unauthorized callers with 401", async () => {
    const req = new NextRequest("https://scholarbase.app/api/cron/enrich-synth-papers");
    const res = await enrichCronGet(req);
    expect(res.status).toBe(401);
  });

  it("POST /api/synth/rerank and /api/synth/enrich-dois require auth", async () => {
    const r1 = await rerankPost(
      new Request("https://scholarbase.app/api/synth/rerank", {
        method: "POST",
        body: JSON.stringify({ projectId: "p1" }),
      }),
    );
    expect(r1.status).toBe(401);

    const r2 = await enrichDoisPost(
      new Request("https://scholarbase.app/api/synth/enrich-dois", {
        method: "POST",
        body: JSON.stringify({ dois: ["10.1000/abc"] }),
      }),
    );
    expect(r2.status).toBe(401);
  });
});
