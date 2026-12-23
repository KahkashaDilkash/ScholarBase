import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtractedCellPayload, PaperCandidate } from "@/lib/synth/types";

const redisGetMock = vi.fn();
const redisSetMock = vi.fn();
const redisDelMock = vi.fn();
const redisLpopMock = vi.fn();
const redisLpushMock = vi.fn();
const redisLlenMock = vi.fn();
const redisLtrimMock = vi.fn();
const redisRpushMock = vi.fn();
const redisExpireMock = vi.fn();
const redisIncrMock = vi.fn();
/** In-memory backing for the Redis list commands the enrichment uses. */
const listStore = new Map<string, string[]>();

const journalFindManyMock = vi.fn();
const workFindManyMock = vi.fn();
const workFindUniqueMock = vi.fn();
const workUpsertMock = vi.fn();
const workUpdateManyMock = vi.fn();
const workUpdateMock = vi.fn();
const workCreateMock = vi.fn();

const searchOpenAlexPapersMock = vi.fn();
const extractOaPdfInMemoryMock = vi.fn();
const extractGroundedMatrixCellsMock = vi.fn();

vi.mock("@upstash/redis", () => ({
  Redis: {
    fromEnv: () => ({
      get: (...args: unknown[]) => redisGetMock(...args),
      set: (...args: unknown[]) => redisSetMock(...args),
      del: (...args: unknown[]) => redisDelMock(...args),
      lpop: (...args: unknown[]) => redisLpopMock(...args),
      lpush: (...args: unknown[]) => redisLpushMock(...args),
      llen: (...args: unknown[]) => redisLlenMock(...args),
      ltrim: (...args: unknown[]) => redisLtrimMock(...args),
      rpush: (...args: unknown[]) => redisRpushMock(...args),
      expire: (...args: unknown[]) => redisExpireMock(...args),
      incr: (...args: unknown[]) => redisIncrMock(...args),
    }),
  },
}));

vi.mock("@/lib/db", () => ({
  default: {
    journal: {
      findMany: (...args: unknown[]) => journalFindManyMock(...args),
    },
    literatureWork: {
      findMany: (...args: unknown[]) => workFindManyMock(...args),
      findUnique: (...args: unknown[]) => workFindUniqueMock(...args),
      upsert: (...args: unknown[]) => workUpsertMock(...args),
      updateMany: (...args: unknown[]) => workUpdateManyMock(...args),
      update: (...args: unknown[]) => workUpdateMock(...args),
      create: (...args: unknown[]) => workCreateMock(...args),
    },
  },
}));

vi.mock("@/lib/synth/openalex", () => ({
  searchOpenAlexPapers: (...args: unknown[]) => searchOpenAlexPapersMock(...args),
}));

vi.mock("@/lib/synth/oa-resolver", () => ({
  extractOaPdfInMemory: (...args: unknown[]) => extractOaPdfInMemoryMock(...args),
  isPermanentOaFailure: (error: unknown) =>
    error instanceof Error && error.name === "OaFetchError" &&
    (error as Error & { permanent?: boolean }).permanent === true,
  isHostRefusalOaFailure: (error: unknown) => {
    if (!(error instanceof Error) || error.name !== "OaFetchError") return false;
    const e = error as Error & { permanent?: boolean; hostRefusal?: boolean };
    return e.hostRefusal ?? e.permanent === true;
  },
}));

vi.mock("@/lib/synth/extractor", () => ({
  extractGroundedMatrixCells: (...args: unknown[]) =>
    extractGroundedMatrixCellsMock(...args),
}));

import {
  clampSeoEnrichLimit,
  classifyAiError,
  isHighSearchQualityCandidate,
  runSynthSeoEnrichment,
} from "@/lib/synth/seo-enrichment";

function makeCandidate(overrides: Partial<PaperCandidate> = {}): PaperCandidate {
  return {
    tempId: "W1",
    openAlexId: "W1",
    doi: "10.1000/test-1",
    title: "Corporate ESG Disclosure and Cost of Equity Capital",
    authors: ["Jane Doe"],
    publicationYear: 2022,
    abstract:
      "We examine a panel of 4,200 listed firms across 28 economies from 2010 to 2021 using two-stage least squares regression.",
    journalName: "Journal of Corporate Finance",
    journalIssn: "0929-1199",
    openAlexSourceId: "S1",
    oaPdfUrl: "https://example.org/paper.pdf",
    landingUrl: "https://example.org/paper",
    citationCount: 85,
    referencedCount: 40,
    referencedWorks: [],
    journalTier: {
      journalId: "j-1",
      journalTitle: "Journal of Corporate Finance",
      abdcRanking: "A_STAR",
      scopusQuartile: "NONE",
      scopusIndexStatus: "VERIFIED",
      sjrQuartile: "Q1",
      wosIndex: "SSCI",
      wosQuartile: "Q1",
      jcrImpactFactor: 6.1,
      jcrQuartile: "Q1",
      openAccess: "CLOSED",
      openAlexDoajListed: false,
      openAlexSourceId: "S1",
    },
    ...overrides,
  };
}

function makeVerifiedCells(verifiedCount = 4): ExtractedCellPayload[] {
  return ["methodology", "tools_software", "dataset_sample", "key_findings", "research_gap"].map(
    (key, idx) => ({
      columnKey: key,
      value: `Value ${key}`,
      verbatimQuote: idx < verifiedCount ? `Verified verbatim quote ${key}` : null,
      sectionHint: "Results",
      isQuoteVerified: idx < verifiedCount,
    }),
  );
}

describe("Scholar Synth SEO enrichment pipeline (Gemini + Groq parallel + fallback)", () => {
  // The cron may only use the numbered pool; the primary key is reserved for
  // user-facing requests, so the fixtures configure `_1` and leave the base
  // key unset.
  const originalGemini = process.env.GEMINI_API_KEY_1;
  const originalGroq = process.env.GROQ_API_KEY_1;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY_1 = "gem-test-key";
    process.env.GROQ_API_KEY_1 = "groq-test-key";

    listStore.clear();
    redisGetMock.mockResolvedValue(null);
    redisSetMock.mockResolvedValue("OK");
    redisDelMock.mockResolvedValue(1);
    redisLlenMock.mockImplementation(
      async (key: string) => (listStore.get(key) ?? []).length,
    );
    redisLpopMock.mockImplementation(
      async (key: string) => (listStore.get(key) ?? []).shift() ?? null,
    );
    redisLpushMock.mockImplementation(
      async (key: string, ...values: string[]) => {
        const list = listStore.get(key) ?? [];
        for (const value of values) list.unshift(String(value));
        listStore.set(key, list);
        return list.length;
      },
    );
    redisRpushMock.mockImplementation(
      async (key: string, ...values: string[]) => {
        const list = listStore.get(key) ?? [];
        list.push(...values.map(String));
        listStore.set(key, list);
        return list.length;
      },
    );
    redisLtrimMock.mockImplementation(
      async (key: string, start: number, stop: number) => {
        const list = listStore.get(key) ?? [];
        const from = start < 0 ? Math.max(0, list.length + start) : start;
        const to = stop < 0 ? list.length + stop : stop;
        listStore.set(key, list.slice(from, to + 1));
        return "OK";
      },
    );
    redisExpireMock.mockResolvedValue(1);
    redisIncrMock.mockResolvedValue(1);

    journalFindManyMock.mockResolvedValue([{ id: "j-1" }, { id: "j-2" }]);
    workFindManyMock.mockResolvedValue([]);
    workFindUniqueMock.mockResolvedValue(null);
    workUpsertMock.mockResolvedValue({ id: "w-1" });
    workUpdateManyMock.mockResolvedValue({ count: 0 });
    workUpdateMock.mockResolvedValue({ id: "w-1" });
    workCreateMock.mockResolvedValue({ id: "w-failed" });
  });

  afterEach(() => {
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY_1;
    else process.env.GEMINI_API_KEY_1 = originalGemini;
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY_1;
    else process.env.GROQ_API_KEY_1 = originalGroq;
  });

  it("filters out low-citation, missing-abstract, or unranked papers", () => {
    expect(isHighSearchQualityCandidate(makeCandidate(), 10)).toBe(true);
    expect(isHighSearchQualityCandidate(makeCandidate({ citationCount: 2 }), 10)).toBe(false);
    expect(isHighSearchQualityCandidate(makeCandidate({ abstract: "Too short" }), 10)).toBe(false);
    expect(isHighSearchQualityCandidate(makeCandidate({ journalTier: null }), 10)).toBe(false);
  });

  it("keeps scanning past blocked PDFs and extracts every readable paper in parallel", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [
        makeCandidate({ openAlexId: "W-BLOCKED-1", oaPdfUrl: "https://blocked.test/1.pdf" }),
        makeCandidate({ openAlexId: "W-OK-1", oaPdfUrl: "https://ok.test/1.pdf", title: "All-Time Landmark Green Bond Paper" }),
        makeCandidate({ openAlexId: "W-OK-2", oaPdfUrl: "https://ok.test/2.pdf", title: "Panel Quantile ESG Performance Paper" }),
      ],
      totalOpenAlexHits: 3,
      filteredCount: 3,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    extractOaPdfInMemoryMock
      .mockRejectedValueOnce(new Error("Could not retrieve Open Access PDF (HTTP 403)."))
      .mockResolvedValueOnce({ cleanedText: "Full paper text 1", pageCount: 12, wordCount: 4000, strippedReferences: true })
      .mockResolvedValueOnce({ cleanedText: "Full paper text 2", pageCount: 10, wordCount: 3500, strippedReferences: true });

    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 3 });

    expect(res).toMatchObject({
      success: true,
      processed: 2,
      promotedIndexable: 2,
      enrichedNoindex: 0,
      pdfFailed: 1,
      mode: "all_time",
      // Both texts fit Groq's cap, so both papers go there: Gemini's larger
      // context buys nothing and its quota is the scarce one.
      providersUsed: { gemini: 0, groq: 2 },
    });
    expect(extractGroundedMatrixCellsMock).toHaveBeenCalledTimes(2);
    for (const [call] of extractGroundedMatrixCellsMock.mock.calls) {
      expect(call).toEqual(expect.objectContaining({ provider: "groq" }));
    }
    expect(workUpsertMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to Groq and skips persisting unverified noindex papers", async () => {
    delete process.env.GEMINI_API_KEY_1; // Only Groq configured initially
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [
        makeCandidate({ openAlexId: "W-UNVERIFIED", oaPdfUrl: "https://ok.test/unverified.pdf" }),
        makeCandidate({ openAlexId: "W-VERIFIED", oaPdfUrl: "https://ok.test/verified.pdf" }),
      ],
      totalOpenAlexHits: 2,
      filteredCount: 2,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Clean PDF body",
      pageCount: 14,
      wordCount: 4800,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock
      .mockResolvedValueOnce(makeVerifiedCells(1)) // insufficient quotes -> skipped
      .mockResolvedValueOnce(makeVerifiedCells(4)); // >= 3 -> saved as indexable

    const res = await runSynthSeoEnrichment({ limit: 2 });

    expect(res).toMatchObject({
      success: true,
      processed: 1,
      promotedIndexable: 1,
      enrichedNoindex: 0,
      skippedUnverified: 1,
      providersUsed: { gemini: 0, groq: 2 },
    });
    expect(workUpsertMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to Groq immediately when Gemini hits 429 during extraction", async () => {
    // Above Groq's cap, so Gemini is the only provider that reads the whole
    // paper and therefore leads.
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-FALLBACK" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Paper body ".repeat(3_000),
      pageCount: 80,
      wordCount: 30_000,
      strippedReferences: true,
    });

    extractGroundedMatrixCellsMock
      .mockRejectedValueOnce(new Error("Gemini rate limit reached (429)"))
      .mockResolvedValueOnce(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 1 });

    expect(res).toMatchObject({
      success: true,
      processed: 1,
      promotedIndexable: 1,
      providersUsed: { gemini: 0, groq: 1 },
    });
    // No app-level provider cooldown: rotation is handled per key, and a
    // failed provider must not park the whole job for the next scheduled tick.
    expect(
      redisSetMock.mock.calls.some(([key]) => String(key).includes("cooldown")),
    ).toBe(false);
  });

  it("caps PDF attempts so one cron run cannot monopolise the web process", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: Array.from({ length: 8 }, (_, idx) =>
        makeCandidate({
          openAlexId: `W-BLOCKED-${idx}`,
          doi: `10.1000/blocked-${idx}`,
          oaPdfUrl: `https://blocked.test/${idx}.pdf`,
        }),
      ),
      totalOpenAlexHits: 8,
      filteredCount: 8,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    extractOaPdfInMemoryMock.mockRejectedValue(
      Object.assign(new Error("Could not retrieve Open Access PDF (HTTP 403)."), {
        name: "OaFetchError",
        permanent: true,
      }),
    );

    const res = await runSynthSeoEnrichment({ limit: 2 });

    // The candidate walk is now strictly tied to the passed limit.
    expect(extractOaPdfInMemoryMock).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({
      success: true,
      processed: 0,
      pdfFailed: 2,
      skippedReason: "all_oa_pdfs_failed",
    });
  });

  it("tries every OA location before counting a paper as a PDF failure", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [
        makeCandidate({
          openAlexId: "W-MULTI",
          oaPdfUrl: "https://publisher.test/first.pdf",
          oaPdfUrls: [
            "https://publisher.test/first.pdf",
            "https://repository.test/second.pdf",
          ],
        }),
      ],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    extractOaPdfInMemoryMock
      .mockRejectedValueOnce(new Error("Could not retrieve Open Access PDF (HTTP 403)."))
      .mockResolvedValueOnce({
        cleanedText: "Repository copy of the paper",
        pageCount: 9,
        wordCount: 3200,
        strippedReferences: true,
      });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 1 });

    expect(extractOaPdfInMemoryMock).toHaveBeenNthCalledWith(
      1,
      "https://publisher.test/first.pdf",
      expect.objectContaining({ deadlineAt: expect.any(Number) }),
    );
    expect(extractOaPdfInMemoryMock).toHaveBeenNthCalledWith(
      2,
      "https://repository.test/second.pdf",
      expect.objectContaining({ deadlineAt: expect.any(Number) }),
    );
    expect(res).toMatchObject({ success: true, processed: 1, pdfFailed: 0 });
  });

  it("retries a queued paper instead of losing it", async () => {
    const queued = makeCandidate({
      openAlexId: "W-RETRY",
      oaPdfUrl: "https://retry.test/paper.pdf",
    });
    listStore.set("synth:seo-enrich:retry", [
      JSON.stringify({ candidate: queued, attempts: 1 }),
    ]);
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [],
      totalOpenAlexHits: 0,
      filteredCount: 0,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Recovered paper text",
      pageCount: 11,
      wordCount: 4100,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 1 });

    expect(extractOaPdfInMemoryMock).toHaveBeenCalledWith(
      "https://retry.test/paper.pdf",
      expect.objectContaining({ deadlineAt: expect.any(Number) }),
    );
    expect(res).toMatchObject({
      success: true,
      processed: 1,
      pdfRetried: 1,
    });
    // A recovered paper leaves the queue.
    expect(redisRpushMock).not.toHaveBeenCalled();
  });

  it("re-queues a failed paper after every location was exhausted", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-REQUEUE" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockRejectedValue(
      new Error("Could not retrieve Open Access PDF (HTTP 403)."),
    );

    await runSynthSeoEnrichment({ limit: 1 });

    expect(redisRpushMock).toHaveBeenCalledWith(
      "synth:seo-enrich:retry",
      expect.stringContaining('"attempts":1'),
    );
  });

  it("asks OpenAlex for indexed full text so the walk stops burning 403s", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-FULLTEXT" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Paper body",
      pageCount: 9,
      wordCount: 3100,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    await runSynthSeoEnrichment({ limit: 1 });

    expect(searchOpenAlexPapersMock).toHaveBeenCalledWith(
      "",
      expect.objectContaining({ openAccessOnly: true, hasFulltext: true }),
      // The background script may not spend the anonymous OpenAlex pool that
      // front-end users share.
      { allowAnonymousFallback: false },
    );
  });

  it("walks fresh candidates before queued retries", async () => {
    listStore.set("synth:seo-enrich:retry", [
      JSON.stringify({
        candidate: makeCandidate({
          openAlexId: "W-OLD",
          oaPdfUrl: "https://old.test/paper.pdf",
        }),
        attempts: 1,
      }),
    ]);
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [
        makeCandidate({
          openAlexId: "W-NEW",
          oaPdfUrl: "https://new.test/paper.pdf",
        }),
      ],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Fresh paper body",
      pageCount: 10,
      wordCount: 3600,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 1 });

    expect(extractOaPdfInMemoryMock.mock.calls[0]?.[0]).toBe(
      "https://new.test/paper.pdf",
    );
    expect(res).toMatchObject({ success: true, processed: 1 });
  });

  it("records a durable attempt when every OA location failed", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-DEAD" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockRejectedValue(
      Object.assign(new Error("Could not retrieve Open Access PDF (HTTP 403)."), {
        name: "OaFetchError",
        permanent: true,
      }),
    );

    await runSynthSeoEnrichment({ limit: 1 });

    expect(workUpdateManyMock).toHaveBeenCalledWith({
      where: { openAlexId: "W-DEAD" },
      data: expect.objectContaining({
        enrichAttempts: { increment: 3 },
        lastEnrichError: expect.stringContaining("403"),
      }),
    });
    expect(workCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        openAlexId: "W-DEAD",
        enrichAttempts: 3,
      }),
    });
  });

  it("skips a work that already exhausted its enrichment attempts", async () => {
    workFindManyMock.mockResolvedValue([
      {
        openAlexId: "W-DEAD",
        isEnriched: false,
        enrichAttempts: 3,
        lastEnrichAt: new Date(),
      },
    ]);
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-DEAD" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    const res = await runSynthSeoEnrichment({ limit: 1 });

    expect(extractOaPdfInMemoryMock).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      success: true,
      processed: 0,
      skippedReason: "batch_exhausted",
    });
  });

  it("skips the run gracefully when OpenAlex is rate-limited instead of throwing 500", async () => {
    // OpenAlex returns 429 / insufficient budget: the cron must not fail.
    searchOpenAlexPapersMock.mockRejectedValue(
      new Error(
        'OpenAlex search failed (429): {"error":"Rate limit exceeded","message":"Insufficient budget."}',
      ),
    );

    const res = await runSynthSeoEnrichment({ limit: 2 });

    expect(res).toMatchObject({
      success: true,
      processed: 0,
      promotedIndexable: 0,
      enrichedNoindex: 0,
      skippedReason: "openalex_unavailable",
    });
    // No PDF walk or AI extraction happened.
    expect(extractOaPdfInMemoryMock).not.toHaveBeenCalled();
    expect(extractGroundedMatrixCellsMock).not.toHaveBeenCalled();
    // The journal batch must not be skipped forever just because OpenAlex
    // failed once.
    expect(redisSetMock).not.toHaveBeenCalledWith(
      "synth:seo-enrich:cursor",
      expect.anything(),
    );
  });

  it("keeps the rest of the OpenAlex batch for the next run", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [1, 2, 3].map((n) =>
        makeCandidate({
          openAlexId: `W-BATCH-${n}`,
          oaPdfUrl: `https://ok.test/${n}.pdf`,
        }),
      ),
      totalOpenAlexHits: 3,
      filteredCount: 3,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Paper body",
      pageCount: 9,
      wordCount: 3000,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    await runSynthSeoEnrichment({ limit: 1 });

    const stored = (listStore.get("synth:seo-enrich:pool") ?? []).map(
      (raw) => JSON.parse(raw) as { mode: string; candidate: { openAlexId: string } },
    );
    expect(stored.map((entry) => entry.candidate.openAlexId)).toEqual([
      "W-BATCH-2",
      "W-BATCH-3",
    ]);
    expect(stored[0]?.mode).toBe("all_time");

    // The next run drains the stored pool instead of querying OpenAlex again.
    searchOpenAlexPapersMock.mockClear();
    await runSynthSeoEnrichment({ limit: 1 });

    expect(searchOpenAlexPapersMock).not.toHaveBeenCalled();
    expect(extractOaPdfInMemoryMock).toHaveBeenLastCalledWith(
      "https://ok.test/2.pdf",
      expect.objectContaining({ deadlineAt: expect.any(Number) }),
    );
  });

  it("gives each shard its own lease", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [],
      totalOpenAlexHits: 0,
      filteredCount: 0,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    await runSynthSeoEnrichment({ limit: 1, shard: 0 });
    await runSynthSeoEnrichment({ limit: 1, shard: 2 });

    const lockKeys = redisSetMock.mock.calls
      .map(([key]) => String(key))
      .filter((key) => key.startsWith("synth:seo-enrich:lock"));
    expect(lockKeys).toEqual([
      "synth:seo-enrich:lock",
      "synth:seo-enrich:lock:2",
    ]);
  });

  it("fetches OA locations concurrently instead of one at a time", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [1, 2].map((n) =>
        makeCandidate({
          openAlexId: `W-CONCURRENT-${n}`,
          oaPdfUrl: `https://ok${n}.test/paper.pdf`,
        }),
      ),
      totalOpenAlexHits: 2,
      filteredCount: 2,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    let inFlight = 0;
    let maxInFlight = 0;
    extractOaPdfInMemoryMock.mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((resolve) => queueMicrotask(resolve));
      inFlight -= 1;
      return {
        cleanedText: "Concurrent paper body",
        pageCount: 9,
        wordCount: 3000,
        strippedReferences: true,
      };
    });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 2 });

    expect(maxInFlight).toBe(2);
    expect(extractOaPdfInMemoryMock).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ success: true, processed: 2 });
  });

  it("caps concurrent AI extraction calls across a batch of readable papers", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: Array.from({ length: 12 }, (_, idx) =>
        makeCandidate({
          openAlexId: `W-AI-CAP-${idx}`,
          doi: `10.1000/ai-cap-${idx}`,
          oaPdfUrl: `https://cap.test/${idx}.pdf`,
        }),
      ),
      totalOpenAlexHits: 12,
      filteredCount: 12,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Readable paper body",
      pageCount: 8,
      wordCount: 2000,
      strippedReferences: true,
    });

    let inFlight = 0;
    let maxInFlight = 0;
    extractGroundedMatrixCellsMock.mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return makeVerifiedCells(4);
    });

    const res = await runSynthSeoEnrichment({ limit: 12 });

    expect(res).toMatchObject({ success: true, processed: 12 });
    expect(maxInFlight).toBeLessThanOrEqual(8);
    expect(maxInFlight).toBeGreaterThan(1);
  });

  it("stops walking PDFs once the wall-clock budget is spent", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: Array.from({ length: 4 }, (_, idx) =>
        makeCandidate({
          openAlexId: `W-SLOW-${idx}`,
          doi: `10.1000/slow-${idx}`,
          oaPdfUrl: `https://slow.test/${idx}.pdf`,
        }),
      ),
      totalOpenAlexHits: 4,
      filteredCount: 4,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });

    let clock = 0;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => clock);
    extractOaPdfInMemoryMock.mockImplementation(async () => {
      clock += 50_000; // one slow publisher link
      throw new Error("Could not retrieve Open Access PDF (HTTP 403).");
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const res = await runSynthSeoEnrichment({ limit: 2, pdfWalkConcurrency: 1 });

      expect(extractOaPdfInMemoryMock).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject({
        success: true,
        processed: 0,
        pdfFailed: 1,
        skippedReason: "all_oa_pdfs_failed",
      });
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("PDF walk time budget reached"),
        expect.anything(),
      );
      // The candidate the budget never reached goes back to the pool instead
      // of being consumed and lost.
      const poolHead = JSON.parse(
        listStore.get("synth:seo-enrich:pool")?.[0] ?? "{}",
      ) as { candidate?: { openAlexId?: string } };
      expect(poolHead.candidate?.openAlexId).toBe("W-SLOW-1");
    } finally {
      nowSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("never spends the primary key on scheduled work", async () => {
    // Only the user-facing key exists: the cron must go idle, not borrow it.
    delete process.env.GEMINI_API_KEY_1;
    delete process.env.GROQ_API_KEY_1;
    process.env.GEMINI_API_KEY = "reserved-for-users";
    process.env.GROQ_API_KEY = "reserved-for-users";
    try {
      searchOpenAlexPapersMock.mockResolvedValue({
        results: [makeCandidate({ openAlexId: "W-RESERVED", oaPdfUrl: "https://ok.test/1.pdf" })],
        totalOpenAlexHits: 1,
        filteredCount: 1,
        page: 1,
        perPage: 50,
        cached: false,
        usedBroadTierFilter: false,
        compiledOpenAlexUrl: "https://api.openalex.org/works",
      });
      extractOaPdfInMemoryMock.mockResolvedValue({
        cleanedText: "Full paper text",
        pageCount: 8,
        wordCount: 2000,
        strippedReferences: true,
      });
      extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

      const res = await runSynthSeoEnrichment({ limit: 1 });

      expect(extractGroundedMatrixCellsMock).not.toHaveBeenCalled();
      // Idle, not failing: the run leaves the work for when the pool exists.
      expect(res).toMatchObject({
        success: true,
        processed: 0,
        skippedReason: "missing_ai_keys",
      });
    } finally {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GROQ_API_KEY;
    }
  });

  it("routes by what each provider can read: Groq for short papers, Gemini for long ones", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [
        makeCandidate({ openAlexId: "W-SHORT", doi: "10.1000/short", oaPdfUrl: "https://ok.test/short.pdf" }),
        makeCandidate({ openAlexId: "W-LONG", doi: "10.1000/long", oaPdfUrl: "https://ok.test/long.pdf" }),
      ],
      totalOpenAlexHits: 2,
      filteredCount: 2,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock
      .mockResolvedValueOnce({
        cleanedText: "short ".repeat(3_000), // 18k: Groq reads all of it
        pageCount: 6,
        wordCount: 3000,
        strippedReferences: true,
      })
      .mockResolvedValueOnce({
        cleanedText: "long ".repeat(10_000), // 50k: Groq would truncate
        pageCount: 20,
        wordCount: 10_000,
        strippedReferences: true,
      });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    const res = await runSynthSeoEnrichment({ limit: 2 });

    expect(
      extractGroundedMatrixCellsMock.mock.calls.map(
        ([call]) => (call as { provider: string }).provider,
      ),
    ).toEqual(["groq", "gemini"]);
    expect(res).toMatchObject({ providersUsed: { gemini: 1, groq: 1 } });
  });

  it("stops walking a host after three refusals and defers the paper", async () => {
    // Host memory lives in Redis: back the mock with a Map so incr/get agree.
    const store = new Map<string, number>();
    redisGetMock.mockImplementation(async (key: string) => store.get(key) ?? null);
    redisIncrMock.mockImplementation(async (key: string) => {
      const next = (store.get(key) ?? 0) + 1;
      store.set(key, next);
      return next;
    });
    redisDelMock.mockImplementation(async (key: string) =>
      store.delete(key) ? 1 : 0,
    );

    searchOpenAlexPapersMock.mockResolvedValue({
      results: [1, 2, 3, 4].map((n) =>
        makeCandidate({
          openAlexId: `W-HOSTILE-${n}`,
          oaPdfUrl: `https://hostile.test/${n}.pdf`,
        }),
      ),
      totalOpenAlexHits: 4,
      filteredCount: 4,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockRejectedValue(
      Object.assign(new Error("Could not retrieve Open Access PDF (HTTP 403)."), {
        name: "OaFetchError",
        permanent: true,
      }),
    );

    // One fetch at a time keeps the refusal counter deterministic.
    const res = await runSynthSeoEnrichment({ limit: 4, pdfWalkConcurrency: 1 });

    // Three attempts teach us the host refuses us; the fourth is skipped
    // instead of spending another timeout.
    expect(extractOaPdfInMemoryMock).toHaveBeenCalledTimes(3);
    expect(redisIncrMock).toHaveBeenCalledWith("synth:pdf-host-v2:hostile.test");
    expect(redisExpireMock).toHaveBeenCalledWith(
      "synth:pdf-host-v2:hostile.test",
      6 * 60 * 60,
    );
    expect(res).toMatchObject({
      success: true,
      pdfFailed: 3,
      skippedReason: "all_oa_pdfs_failed",
    });
  });

  it("does not host-block a publisher for per-paper rejections", async () => {
    const store = new Map<string, number>();
    redisGetMock.mockImplementation(async (key: string) => store.get(key) ?? null);
    redisIncrMock.mockImplementation(async (key: string) => {
      const next = (store.get(key) ?? 0) + 1;
      store.set(key, next);
      return next;
    });

    searchOpenAlexPapersMock.mockResolvedValue({
      results: [1, 2, 3, 4].map((n) =>
        makeCandidate({
          openAlexId: `W-LONG-${n}`,
          oaPdfUrl: `https://long.test/${n}.pdf`,
        }),
      ),
      totalOpenAlexHits: 4,
      filteredCount: 4,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockRejectedValue(
      Object.assign(
        new Error("Open Access PDF has 82 pages (limit 30); treating as a long-form document."),
        { name: "OaFetchError", permanent: true, hostRefusal: false },
      ),
    );

    await runSynthSeoEnrichment({ limit: 4, pdfWalkConcurrency: 1 });

    expect(extractOaPdfInMemoryMock).toHaveBeenCalledTimes(4);
    expect(store.has("synth:pdf-host-v2:long.test")).toBe(false);
    expect(store.has("synth:pdf-host-soft:long.test")).toBe(false);
  });

  it("parks a host only briefly after repeated transient timeouts", async () => {
    const store = new Map<string, number>();
    redisGetMock.mockImplementation(async (key: string) => store.get(key) ?? null);
    redisIncrMock.mockImplementation(async (key: string) => {
      const next = (store.get(key) ?? 0) + 1;
      store.set(key, next);
      return next;
    });

    searchOpenAlexPapersMock.mockResolvedValue({
      results: [1, 2].map((n) =>
        makeCandidate({
          openAlexId: `W-SLOW-${n}`,
          oaPdfUrl: `https://slow.test/${n}.pdf`,
        }),
      ),
      totalOpenAlexHits: 2,
      filteredCount: 2,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockRejectedValue(
      new Error("Open Access PDF fetch timed out."),
    );

    await runSynthSeoEnrichment({ limit: 2, pdfWalkConcurrency: 1 });

    expect(redisIncrMock).toHaveBeenCalledWith("synth:pdf-host-soft:slow.test");
    expect(redisExpireMock).toHaveBeenCalledWith(
      "synth:pdf-host-soft:slow.test",
      10 * 60,
    );
  });

  it("forgets a host's refusals as soon as it serves a PDF", async () => {
    const store = new Map<string, number>([
      ["synth:pdf-host-v2:ok.test", 2],
      ["synth:pdf-host-soft:ok.test", 5],
    ]);
    redisGetMock.mockImplementation(async (key: string) => store.get(key) ?? null);
    redisDelMock.mockImplementation(async (...keys: string[]) => {
      let removed = 0;
      for (const key of keys) if (store.delete(key)) removed++;
      return removed;
    });

    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-OK", oaPdfUrl: "https://ok.test/1.pdf" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Full paper text",
      pageCount: 8,
      wordCount: 2000,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock.mockResolvedValue(makeVerifiedCells(4));

    await runSynthSeoEnrichment({ limit: 1 });

    expect(redisDelMock).toHaveBeenCalledWith(
      "synth:pdf-host-v2:ok.test",
      "synth:pdf-host-soft:ok.test",
    );
    expect(store.has("synth:pdf-host-v2:ok.test")).toBe(false);
    expect(store.has("synth:pdf-host-soft:ok.test")).toBe(false);
  });

  it("records why extraction failed instead of swallowing the error", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({
      results: [makeCandidate({ openAlexId: "W-AI", oaPdfUrl: "https://ok.test/1.pdf" })],
      totalOpenAlexHits: 1,
      filteredCount: 1,
      page: 1,
      perPage: 50,
      cached: false,
      usedBroadTierFilter: false,
      compiledOpenAlexUrl: "https://api.openalex.org/works",
    });
    extractOaPdfInMemoryMock.mockResolvedValue({
      cleanedText: "Full paper text",
      pageCount: 8,
      wordCount: 2000,
      strippedReferences: true,
    });
    extractGroundedMatrixCellsMock.mockRejectedValue(
      new Error("Gemini rate limit reached (429). Wait a few seconds or supply a BYOK key."),
    );

    const res = await runSynthSeoEnrichment({ limit: 1 });

    // The distinction that matters: the provider refused us, it did not answer
    // with nothing usable.
    expect(res).toMatchObject({
      success: true,
      aiFailed: 1,
      aiFailedReasons: { rate_limited: 1 },
      providersUsed: { gemini: 0, groq: 0 },
    });
    // The PDF was readable, so a quota failure must not lose the paper.
    expect(redisRpushMock).toHaveBeenCalledWith(
      "synth:seo-enrich:retry",
      expect.stringContaining("W-AI"),
    );
    expect(classifyAiError(new Error("Gemini returned an empty extraction payload."))).toBe(
      "empty_payload",
    );
    expect(classifyAiError(new Error("AI model returned invalid JSON."))).toBe(
      "invalid_json",
    );
    // The status is the actionable part: 400 is a restricted organization,
    // 503 is the provider being down, and 429 stays a rate limit.
    expect(
      classifyAiError(
        new Error(
          "Groq request failed (400): Organization has been restricted.",
        ),
      ),
    ).toBe("http_400");
    expect(
      classifyAiError(new Error("Gemini request failed (503): overloaded")),
    ).toBe("http_503");
    expect(
      classifyAiError(new Error("Gemini request failed (429): quota")),
    ).toBe("rate_limited");
  });
});

describe("clampSeoEnrichLimit", () => {
  it("defaults to 2 and clamps the cron limit to 1..10", () => {
    expect(clampSeoEnrichLimit(undefined)).toBe(2);
    expect(clampSeoEnrichLimit(Number.NaN)).toBe(2);
    expect(clampSeoEnrichLimit(0)).toBe(1);
    expect(clampSeoEnrichLimit(3.9)).toBe(3);
    expect(clampSeoEnrichLimit(10)).toBe(10);
    expect(clampSeoEnrichLimit(50)).toBe(50);
  });
});
