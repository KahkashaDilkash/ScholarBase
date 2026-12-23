import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractGroundedMatrixCells,
  resolveGeminiApiKey,
} from "@/lib/synth/extractor";
import {
  appendJournalFiltersToSearchParams,
  matchesJournalFilterSpec,
  toggleSynthJournalFilter,
} from "@/lib/synth/filters";
import {
  matchesJournalTierFilters,
  normalizeOpenAlexSourceId,
  resolveJournalTierBadge,
} from "@/lib/synth/journal-tiers";
import {
  assertSafeOaUrl,
  assertSafeOaUrlWithDns,
  extractOaPdfInMemory,
  isPrivateOrBlockedHost,
} from "@/lib/synth/oa-resolver";
import { fetchOpenAlexJson, reconstructAbstract } from "@/lib/synth/openalex";

const lookupMock = vi.fn();

vi.mock("node:dns/promises", () => ({
  lookup: (...args: unknown[]) => lookupMock(...args),
}));

describe("fetchOpenAlexJson key-budget fallback", () => {
  const originalKey = process.env.OPENALEX_API_KEY;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalKey === undefined) delete process.env.OPENALEX_API_KEY;
    else process.env.OPENALEX_API_KEY = originalKey;
  });

  it("retries anonymously when the key budget is spent", async () => {
    process.env.OPENALEX_API_KEY = "test-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "Rate limit exceeded",
            message: "Insufficient budget. This request costs $0.0001 but you only have $0 remaining.",
          }),
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [] }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchOpenAlexJson("https://api.openalex.org/works?per-page=1"),
    ).resolves.toEqual({ results: [] });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(new Headers(secondInit.headers).get("Authorization")).toBeNull();
  });

  it("keeps the anonymous pool for front-end callers only", async () => {
    process.env.OPENALEX_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "Rate limit exceeded",
          message: "Insufficient budget.",
        }),
        { status: 429 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchOpenAlexJson("https://api.openalex.org/works", false),
    ).rejects.toThrow(/OpenAlex request failed \(429\)/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry anonymously on other errors", async () => {
    process.env.OPENALEX_API_KEY = "test-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("boom", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchOpenAlexJson("https://api.openalex.org/works"),
    ).rejects.toThrow(/OpenAlex request failed \(500\)/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("assertSafeOaUrl & DNS/Redirect SSRF Guard", () => {
  it("allows standard public HTTPS PDF URLs", () => {
    const parsed = assertSafeOaUrl("https://arxiv.org/pdf/2401.00001.pdf");
    expect(parsed.hostname).toBe("arxiv.org");
  });

  it("blocks localhost, metadata IPs, private CIDRs, IPv4-mapped IPv6, and custom ports", () => {
    expect(() => assertSafeOaUrl("http://127.0.0.1/secret.pdf")).toThrow();
    expect(() => assertSafeOaUrl("http://169.254.169.254/latest/meta-data")).toThrow();
    expect(() => assertSafeOaUrl("http://10.0.0.5/internal.pdf")).toThrow();
    expect(() => assertSafeOaUrl("https://localhost/file.pdf")).toThrow();
    expect(() => assertSafeOaUrl("https://example.org:8443/file.pdf")).toThrow();
    expect(isPrivateOrBlockedHost("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrBlockedHost("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateOrBlockedHost("93.184.216.34")).toBe(false);
  });

  it("blocks domains that resolve via DNS to private/loopback IPs", async () => {
    lookupMock.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    await expect(
      assertSafeOaUrlWithDns("https://rebind.example.com/paper.pdf"),
    ).rejects.toThrow(/private address/i);

    lookupMock.mockResolvedValue([{ address: "104.18.20.1", family: 4 }]);
    const ok = await assertSafeOaUrlWithDns("https://arxiv.org/pdf/2401.00001.pdf");
    expect(ok.hostname).toBe("arxiv.org");
  });

  it("blocks 302 redirects targeting private loopback addresses", async () => {
    lookupMock.mockResolvedValue([{ address: "104.18.20.1", family: 4 }]);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/admin" },
      }),
    ) as typeof fetch;

    try {
      await expect(
        extractOaPdfInMemory("https://arxiv.org/pdf/2401.00001.pdf"),
      ).rejects.toThrow(/Blocked non-public host/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects non-PDF payloads lacking the %PDF- magic header", async () => {
    lookupMock.mockResolvedValue([{ address: "104.18.20.1", family: 4 }]);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("<html><body>Not a PDF</body></html>", {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    ) as typeof fetch;

    try {
      await expect(
        extractOaPdfInMemory("https://arxiv.org/pdf/2401.00001.pdf"),
      ).rejects.toThrow(/not a valid PDF/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("honours the caller's walk deadline instead of starting a doomed fetch", async () => {
    lookupMock.mockResolvedValue([{ address: "104.18.20.1", family: 4 }]);
    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    try {
      await expect(
        extractOaPdfInMemory("https://arxiv.org/pdf/2401.00001.pdf", {
          deadlineAt: Date.now() - 1,
        }),
      ).rejects.toThrow(/time budget/i);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects a web page content type before downloading the body", async () => {
    lookupMock.mockResolvedValue([{ address: "104.18.20.1", family: 4 }]);
    const originalFetch = globalThis.fetch;
    const cancelSpy = vi.fn();
    globalThis.fetch = vi.fn().mockImplementation(async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("<html>paywall</html>"));
            controller.close();
          },
          cancel: cancelSpy,
        }),
        { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
      ),
    ) as unknown as typeof fetch;

    try {
      await expect(
        extractOaPdfInMemory("https://arxiv.org/pdf/2401.00001.pdf"),
      ).rejects.toThrow(/web page instead of a direct PDF/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("BYOK resolution & Grounded Extractor", () => {
  it("prefers explicit BYOK key over environment key", () => {
    const info = resolveGeminiApiKey("user-byok-key-123");
    expect(info).toEqual({ apiKey: "user-byok-key-123", isByok: true });
  });

  it("maps case-insensitive and label-matched AI keys without dropping extracted cells", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  cells: [
                    {
                      columnKey: "Methodology & Model",
                      value: "Comparative qualitative review",
                      verbatimQuote: "This study conducts a comparative qualitative review of digital banking.",
                      sectionHint: "Methods",
                    },
                    {
                      columnKey: "DATASET_SAMPLE",
                      value: "USA and Nigeria policy documents",
                      verbatimQuote: "policy documents across the USA and Nigeria from 2015 to 2024.",
                      sectionHint: "Data",
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ) as typeof fetch;

    try {
      const cells = await extractGroundedMatrixCells({
        title: "Digital Banking Review",
        sourceText:
          "## Methods\nThis study conducts a comparative qualitative review of digital banking using policy documents across the USA and Nigeria from 2015 to 2024.",
        sourceBasis: "LOCAL_BROWSER_PDF",
        apiKey: "groq-test-key",
        provider: "groq",
        columns: [
          {
            key: "methodology",
            label: "Methodology & Model",
            promptInstruction: "Research design",
            dataType: "TEXT",
          },
          {
            key: "dataset_sample",
            label: "Dataset & Sample Size",
            promptInstruction: "Sample",
            dataType: "TEXT",
          },
        ],
      });

      expect(cells).toHaveLength(2);
      expect(cells[0]).toMatchObject({
        columnKey: "methodology",
        value: "Comparative qualitative review",
        isQuoteVerified: true,
      });
      expect(cells[1]).toMatchObject({
        columnKey: "dataset_sample",
        value: "USA and Nigeria policy documents",
        isQuoteVerified: true,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("OpenAlex abstract reconstruction & Journal tier matching", () => {
  it("reconstructs OpenAlex inverted index abstracts in word order", () => {
    const abstract = reconstructAbstract({
      Green: [0],
      finance: [1],
      reduces: [2],
      "emissions.": [3],
    });
    expect(abstract).toBe("Green finance reduces emissions.");
  });

  it("resolves and filters journal tiers by OpenAlex Source ID or ISSN", () => {
    const badge = {
      journalId: "j1",
      journalTitle: "Journal of Finance",
      abdcRanking: "A_STAR" as const,
      scopusQuartile: "NONE" as const,
      scopusIndexStatus: "VERIFIED" as const,
      sjrQuartile: "Q1" as const,
      wosIndex: "SSCI" as const,
      wosQuartile: "Q1" as const,
      jcrImpactFactor: 7.6,
      jcrQuartile: "Q1" as const,
      openAccess: "CLOSED" as const,
      openAlexDoajListed: false,
      openAlexSourceId: "S12345",
    };

    const lookup = {
      byOpenAlexId: { S12345: badge },
      byIssn: { "00221082": badge },
    };

    expect(normalizeOpenAlexSourceId("https://openalex.org/s12345")).toBe("S12345");
    expect(
      resolveJournalTierBadge(lookup, { openAlexSourceId: "https://openalex.org/S12345" }),
    )?.toEqual(badge);
    expect(
      resolveJournalTierBadge(lookup, { issns: ["0022-1082"] }),
    )?.toEqual(badge);

    expect(matchesJournalTierFilters(badge, { journalFilters: { abdc: ["A_STAR"] } })).toBe(true);
    expect(matchesJournalTierFilters(badge, { journalFilters: { abdc: ["B"] } })).toBe(false);
    expect(
      matchesJournalTierFilters(badge, {
        journalFilters: { sjr: ["Q1"], scopus: ["VERIFIED"], wos: ["INDEXED"] },
      }),
    ).toBe(true);
    expect(matchesJournalTierFilters(badge, { journalFilters: { oa: ["DIAMOND"] } })).toBe(false);
    expect(matchesJournalTierFilters(null, { journalFilters: { sjr: ["Q1"] } })).toBe(false);
  });

  it("toggles, serializes, and client-filters JOURNAL_FILTER_SPEC values cleanly", () => {
    const step1 = toggleSynthJournalFilter({}, "scopus", "VERIFIED");
    expect(step1).toEqual({ scopus: ["VERIFIED"] });

    const step2 = toggleSynthJournalFilter(step1, "abdc", "A_STAR");
    const step3 = toggleSynthJournalFilter(step2, "abdc", "A");
    expect(step3).toEqual({ scopus: ["VERIFIED"], abdc: ["A_STAR", "A"] });

    const step4 = toggleSynthJournalFilter(step3, "scopus", "VERIFIED");
    expect(step4).toEqual({ abdc: ["A_STAR", "A"] });

    const params = appendJournalFiltersToSearchParams(new URLSearchParams({ q: "esg" }), step3);
    expect(params.get("scopus")).toBe("VERIFIED");
    expect(params.get("abdc")).toBe("A_STAR,A");

    const diamondJournal = {
      journalId: "j2",
      journalTitle: "Open Economics",
      abdcRanking: "A" as const,
      scopusQuartile: "NONE" as const,
      scopusIndexStatus: "VERIFIED" as const,
      sjrQuartile: "Q2" as const,
      wosIndex: "ESCI" as const,
      wosQuartile: "NONE" as const,
      jcrImpactFactor: null,
      jcrQuartile: "NONE" as const,
      openAccess: "DIAMOND" as const,
      openAlexDoajListed: true,
      openAlexSourceId: null,
    };

    expect(matchesJournalFilterSpec(diamondJournal, {})).toBe(true);
    expect(matchesJournalFilterSpec(diamondJournal, step3)).toBe(true);
    expect(matchesJournalFilterSpec(diamondJournal, { wos: ["INDEXED"], oa: ["DIAMOND"] })).toBe(
      true,
    );
    expect(matchesJournalFilterSpec(diamondJournal, { oa: ["CLOSED"] })).toBe(false);
    expect(matchesJournalFilterSpec(null, step3)).toBe(false);
  });
});
