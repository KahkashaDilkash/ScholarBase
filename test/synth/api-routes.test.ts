import { beforeEach, describe, expect, it, vi } from "vitest";

const checkRateLimitMock = vi.fn();
const getUserMock = vi.fn();
const searchOpenAlexPapersMock = vi.fn();
const matchJournalTiersForBatchMock = vi.fn();

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => checkRateLimitMock(...args),
  getRequestIpKey: () => "ip:127.0.0.1",
  RATE_LIMIT_ERROR: "Too many requests. Please slow down.",
  RATE_LIMIT_DEGRADED_ERROR: "Rate limit unavailable.",
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: () => getUserMock(),
    },
  }),
}));

vi.mock("@/lib/synth/openalex", () => ({
  searchOpenAlexPapers: (...args: unknown[]) => searchOpenAlexPapersMock(...args),
  fetchSnowballPapers: vi.fn(),
}));

vi.mock("@/lib/synth/journal-tiers", () => ({
  matchJournalTiersForBatch: (...args: unknown[]) =>
    matchJournalTiersForBatchMock(...args),
  resolveJournalTierBadge: vi.fn(() => null),
}));

import { GET as searchGet } from "@/app/api/synth/search/route";
import { POST as tagJournalsPost } from "@/app/api/synth/tag-journals/route";
import { GET as snowballGet } from "@/app/api/synth/snowball/route";

describe("Scholar Synth API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkRateLimitMock.mockResolvedValue({ allowed: true, degraded: false });
    getUserMock.mockResolvedValue({ data: { user: null } });
  });

  it("GET /api/synth/search rejects empty query & filters with 400", async () => {
    const req = new Request("https://scholarbase.app/api/synth/search");
    const res = await searchGet(req);
    expect(res.status).toBe(400);
  });

  it("GET /api/synth/search returns 429 when rate limited", async () => {
    checkRateLimitMock.mockResolvedValue({ allowed: false, degraded: false });
    const req = new Request("https://scholarbase.app/api/synth/search?q=esg");
    const res = await searchGet(req);
    expect(res.status).toBe(429);
  });

  it("GET /api/synth/search forwards parsed Journal Finder tier filters", async () => {
    searchOpenAlexPapersMock.mockResolvedValue({ results: [], totalOpenAlexHits: 0 });
    const req = new Request(
      "https://scholarbase.app/api/synth/search?q=esg&abdc=A_STAR,A&scopus=VERIFIED&sjr=Q1&oa=DIAMOND&oaPdf=true",
    );
    const res = await searchGet(req);
    expect(res.status).toBe(200);
    expect(searchOpenAlexPapersMock).toHaveBeenCalledWith("esg", {
      journalFilters: {
        abdc: ["A_STAR", "A"],
        scopus: ["VERIFIED"],
        sjr: ["Q1"],
        oa: ["DIAMOND"],
      },
      yearFrom: undefined,
      yearTo: undefined,
      openAccessOnly: true,
      journalIds: undefined,
      page: 1,
      perPage: 25,
    });
  });

  it("POST /api/synth/tag-journals rejects oversized/invalid payloads with 400", async () => {
    const req = new Request("https://scholarbase.app/api/synth/tag-journals", {
      method: "POST",
      body: JSON.stringify({ items: "bad" }),
    });
    const res = await tagJournalsPost(req);
    expect(res.status).toBe(400);
  });

  it("GET /api/synth/snowball requires authentication", async () => {
    const req = new Request(
      "https://scholarbase.app/api/synth/snowball?openAlexId=W123&direction=backward",
    );
    const res = await snowballGet(req);
    expect(res.status).toBe(401);
  });
});
