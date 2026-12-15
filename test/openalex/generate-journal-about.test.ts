import type { Redis } from "@upstash/redis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, resetFakeDb } from "../fake-prisma";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

vi.mock("@/lib/tri-split/modules/registry", () => ({
  revalidateContent: vi.fn(),
}));

import {
  clampJournalAboutLimit,
  fetchGeminiUrlJournalAbout,
  fetchJournalAboutWithFallback,
  fetchGroqSearchedJournalAbout,
  journalAboutRetryDelayMinutes,
  parseGroqSearchedJournalAbout,
  runJournalAboutGeneration,
} from "@/lib/openalex/generate-journal-about";

const journal = {
  id: "journal-1",
  title: "Journal of Virology",
  issn: "0022-538X",
  publisher: "Publisher",
  website: "https://journal.example",
  aimsScopeUrl: "https://journal.example/aims-and-scope",
  doajJournalUrl: null,
  doajAuthorInstructionsUrl: null,
  doajEditorialBoardUrl: null,
  subjectArea: "Virology",
  openAlexTopics: [],
  authorId: "catalog",
  aboutAttempts: 0,
};

const sourceUrl = "https://journal.example/about";

function groqResponse(about: string, citedUrl = sourceUrl) {
  return {
    choices: [
      {
        message: {
          content: `${JSON.stringify({ about, sourceUrl })}\n\nSource: ${citedUrl}`,
          executed_tools: [
            {
              type: "browser_search",
              search_results: {
                results: [{ url: citedUrl }],
              },
            },
          ],
        },
      },
    ],
  };
}

describe("Journal About summaries", () => {
  it("clamps request batches", () => {
    expect(clampJournalAboutLimit(undefined)).toBe(1);
    expect(clampJournalAboutLimit(1.9)).toBe(1);
    expect(clampJournalAboutLimit(50)).toBe(1);
  });

  describe("Gemini URL-context journal About summaries", () => {
    const geminiResponse = (
      about: string,
      source = journal.aimsScopeUrl,
      retrievedUrl = journal.aimsScopeUrl,
    ) => ({
      candidates: [
        {
          content: { parts: [{ text: JSON.stringify({ about, sourceUrl: source }) }] },
          urlContextMetadata: {
            urlMetadata: [
              {
                retrievedUrl,
                urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS",
              },
            ],
          },
        },
      ],
    });

    it("uses URL Context without Google Search and accepts only retrieved citations", async () => {
      let requestUrl = "";
      let requestHeaders: HeadersInit | undefined;
      let requestBody: Record<string, unknown> | undefined;
      const fetcher: typeof fetch = async (input, init) => {
        requestUrl = String(input);
        requestHeaders = init?.headers;
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json(
          geminiResponse("The journal publishes virology research."),
        );
      };

      await expect(
        fetchGeminiUrlJournalAbout(
          journal,
          journal.aimsScopeUrl,
          "gemini-test-key",
          fetcher,
        ),
      ).resolves.toEqual({
        status: "found",
        summary: {
          about: "The journal publishes virology research.",
          sourceUrl: journal.aimsScopeUrl,
        },
      });

      expect(requestUrl).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      );
      expect(new Headers(requestHeaders).get("x-goog-api-key")).toBe(
        "gemini-test-key",
      );
      expect(requestBody?.tools).toEqual([{ urlContext: {} }]);
      expect(JSON.stringify(requestBody)).not.toContain("googleSearch");
      expect(JSON.stringify(requestBody)).toContain(journal.aimsScopeUrl);

      await expect(
        fetchGeminiUrlJournalAbout(
          journal,
          journal.aimsScopeUrl,
          "gemini-test-key",
          async () =>
            Response.json(
              geminiResponse(
                "Unverified summary.",
                "https://not-retrieved.example/scope",
                journal.aimsScopeUrl,
              ),
            ),
        ),
      ).resolves.toEqual({
        status: "retryable",
        reason: "source_not_in_url_context",
      });
    });

    it("prefers Gemini when the DOAJ page is retrieved successfully", async () => {
      const fetcher = vi.fn<typeof fetch>(async () =>
        Response.json(
          geminiResponse("The journal publishes virology research."),
        ),
      );

      await expect(
        fetchJournalAboutWithFallback(journal, {
          geminiApiKey: "gemini-test-key",
          fetcher,
        }),
      ).resolves.toEqual({
        result: {
          status: "found",
          summary: {
            about: "The journal publishes virology research.",
            sourceUrl: journal.aimsScopeUrl,
          },
        },
        model: "gemini-3.5-flash-lite",
      });
      expect(fetcher).toHaveBeenCalledOnce();
    });

    it("tries the official homepage after the DOAJ URL fails", async () => {
      const requestedBodies: Array<Record<string, unknown>> = [];
      const fetcher: typeof fetch = async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        requestedBodies.push(body);
        const userMessage = body.contents as Array<{
          parts: Array<{ text: string }>;
        }>;
        const prompt = userMessage[0]?.parts[0]?.text ?? "";
        const homepageRequest = prompt.startsWith(
          "Summarize the journal scope from this page: https://journal.example/\n",
        );
        return Response.json(
          homepageRequest
            ? geminiResponse(
                "The journal publishes virology research.",
                journal.website,
                journal.website,
              )
            : geminiResponse(
                "",
                "",
                journal.aimsScopeUrl,
              ),
        );
      };

      await expect(
        fetchJournalAboutWithFallback(journal, {
          geminiApiKey: "gemini-test-key",
          fetcher,
        }),
      ).resolves.toEqual({
        result: {
          status: "found",
          summary: {
            about: "The journal publishes virology research.",
            sourceUrl: "https://journal.example/",
          },
        },
        model: "gemini-3.5-flash-lite",
      });
      expect(requestedBodies).toHaveLength(2);
      expect(JSON.stringify(requestedBodies[0])).toContain(journal.aimsScopeUrl);
      expect(JSON.stringify(requestedBodies[1])).toContain(journal.website);
    });

    it("tries official pages before using an explicit-scope DOAJ record", async () => {
      const journalWithSourceUrls = {
        ...journal,
        doajAuthorInstructionsUrl: "https://journal.example/authors",
        doajEditorialBoardUrl: "https://journal.example/editorial-board",
        doajJournalUrl: "https://doaj.org/toc/12345678",
      };
      const requestedUrls: string[] = [];
      const fetcher: typeof fetch = async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as {
          contents: Array<{ parts: Array<{ text: string }> }>;
        };
        const prompt = body.contents[0]?.parts[0]?.text ?? "";
        const requestedUrl = prompt.match(
          /Summarize the journal scope from this page: (https:\/\/[^\n]+)/u,
        )?.[1];
        if (requestedUrl) requestedUrls.push(requestedUrl);

        return Response.json(
          requestedUrl === journalWithSourceUrls.doajJournalUrl
            ? geminiResponse(
                "The journal publishes virology research.",
                requestedUrl,
                requestedUrl,
              )
            : geminiResponse("", "", requestedUrl),
        );
      };

      await expect(
        fetchJournalAboutWithFallback(journalWithSourceUrls, {
          geminiApiKey: "gemini-test-key",
          groqApiKey: "groq-test-key",
          fetcher,
        }),
      ).resolves.toMatchObject({
        model: "gemini-3.5-flash-lite",
        result: {
          status: "found",
          summary: {
            sourceUrl: journalWithSourceUrls.doajJournalUrl,
          },
        },
      });
      expect(requestedUrls).toEqual([
        journalWithSourceUrls.aimsScopeUrl,
        `${journalWithSourceUrls.website}/`,
        journalWithSourceUrls.doajAuthorInstructionsUrl,
        journalWithSourceUrls.doajEditorialBoardUrl,
        journalWithSourceUrls.doajJournalUrl,
      ]);
    });

    it("falls back to Groq when Gemini URL Context fails", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const requestedUrls: string[] = [];
      const fetcher: typeof fetch = async (input) => {
        requestedUrls.push(String(input));
        if (String(input).includes("generativelanguage.googleapis.com")) {
          return new Response("URL Context unavailable", { status: 503 });
        }
        return Response.json(
          groqResponse("The journal publishes virology research."),
        );
      };

      try {
        await expect(
          fetchJournalAboutWithFallback(journal, {
            geminiApiKey: "gemini-test-key",
            groqApiKey: "groq-test-key",
            fetcher,
          }),
        ).resolves.toEqual({
          result: {
            status: "found",
            summary: {
              about: "The journal publishes virology research.",
              sourceUrl,
            },
          },
          model: "openai/gpt-oss-20b",
        });
        expect(warn).toHaveBeenCalledTimes(2);
      } finally {
        warn.mockRestore();
      }

      expect(requestedUrls).toHaveLength(3);
      expect(requestedUrls[0]).toContain("generativelanguage.googleapis.com");
      expect(requestedUrls[1]).toContain("generativelanguage.googleapis.com");
      expect(requestedUrls[2]).toContain("api.groq.com");
    });

    it("tries the homepage when there is no DOAJ URL", async () => {
      const journalWithoutUrl = { ...journal, aimsScopeUrl: null };
      const fetcher = vi.fn<typeof fetch>(async () =>
        Response.json(
          geminiResponse(
            "The journal publishes virology research.",
            journal.website,
            journal.website,
          ),
        ),
      );

      await expect(
        fetchJournalAboutWithFallback(journalWithoutUrl, {
          geminiApiKey: "gemini-test-key",
          fetcher,
        }),
      ).resolves.toMatchObject({
        model: "gemini-3.5-flash-lite",
        result: { status: "found" },
      });
      expect(fetcher).toHaveBeenCalledOnce();
      expect(String(fetcher.mock.calls[0]?.[0])).toContain(
        "generativelanguage.googleapis.com",
      );
    });

    it("uses Groq directly when neither DOAJ nor homepage URL exists", async () => {
      const journalWithoutUrls = {
        ...journal,
        aimsScopeUrl: null,
        website: null,
      };
      const fetcher = vi.fn<typeof fetch>(async () =>
        Response.json(groqResponse("The journal publishes virology research.")),
      );

      await expect(
        fetchJournalAboutWithFallback(journalWithoutUrls, {
          geminiApiKey: "gemini-test-key",
          groqApiKey: "groq-test-key",
          fetcher,
        }),
      ).resolves.toMatchObject({
        model: "openai/gpt-oss-20b",
        result: { status: "found" },
      });
      expect(fetcher).toHaveBeenCalledOnce();
      expect(String(fetcher.mock.calls[0]?.[0])).toContain("api.groq.com");
    });
  });

  it("uses Groq browser search with the journal search model", async () => {
    let requestUrl = "";
    let requestHeaders: HeadersInit | undefined;
    let requestBody: Record<string, unknown> | undefined;
    const fetcher: typeof fetch = async (input, init) => {
      requestUrl = String(input);
      requestHeaders = init?.headers;
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json(
        groqResponse("The journal publishes virology research."),
      );
    };

    await expect(
      fetchGroqSearchedJournalAbout(journal, "test-api-key", fetcher),
    ).resolves.toEqual({
      status: "found",
      summary: {
        about: "The journal publishes virology research.",
        sourceUrl,
      },
    });

    expect(requestUrl).toBe(
      "https://api.groq.com/openai/v1/chat/completions",
    );
    expect(new Headers(requestHeaders).get("authorization")).toBe(
      "Bearer test-api-key",
    );
    expect(requestBody?.model).toBe("openai/gpt-oss-20b");
    expect(requestBody?.tools).toEqual([{ type: "browser_search" }]);
    expect(requestBody?.tool_choice).toBe("required");
    expect(requestBody?.max_completion_tokens).toBe(1024);
    expect(requestBody?.reasoning_effort).toBe("low");
    const messages = requestBody?.messages as Array<{
      role: string;
      content: string;
    }>;
    expect(messages[1]?.content).toContain(
      "https://journal.example/aims-and-scope",
    );
  });

  it("includes relevant stored journal URLs in the Groq search context", async () => {
    let requestBody: Record<string, unknown> | undefined;
    const journalWithSourceUrls = {
      ...journal,
      doajJournalUrl: "https://doaj.org/toc/12345678",
      doajAuthorInstructionsUrl: "https://journal.example/authors",
      doajEditorialBoardUrl: "https://journal.example/editorial-board",
    };

    await fetchGroqSearchedJournalAbout(
      journalWithSourceUrls,
      "test-api-key",
      async (_input, init) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json(
          groqResponse("The journal publishes virology research."),
        );
      },
    );

    const messages = requestBody?.messages as Array<{
      role: string;
      content: string;
    }>;
    expect(messages[1]?.content).toContain(
      journalWithSourceUrls.doajJournalUrl,
    );
    expect(messages[1]?.content).toContain(
      journalWithSourceUrls.doajAuthorInstructionsUrl,
    );
    expect(messages[1]?.content).toContain(
      journalWithSourceUrls.doajEditorialBoardUrl,
    );
  });

  it("accepts only a summary whose source URL is included in citations", () => {
    expect(
      parseGroqSearchedJournalAbout(
        groqResponse("The journal publishes research in public health."),
      ),
    ).toEqual({
      about: "The journal publishes research in public health.",
      sourceUrl,
    });
    expect(
      parseGroqSearchedJournalAbout({
        choices: [
          {
            message: {
              content: JSON.stringify({
                about: "The journal publishes research in public health.",
                sourceUrl,
              }),
              executed_tools: [
                {
                  type: "browser_search",
                  search_results: { results: [{ url: sourceUrl }] },
                },
              ],
            },
          },
        ],
      }),
    ).toEqual({
      about: "The journal publishes research in public health.",
      sourceUrl,
    });
    expect(
      parseGroqSearchedJournalAbout(
        groqResponse(
          "A summary without a matching citation.",
          "https://other.example/about",
        ),
      ),
    ).toBeNull();
    expect(
      parseGroqSearchedJournalAbout({
        choices: [
          {
            message: {
              content: JSON.stringify({
                about: "A source URL inside JSON is not a citation.",
                sourceUrl,
              }),
            },
          },
        ],
      }),
    ).toBeNull();
    expect(
      parseGroqSearchedJournalAbout({
        choices: [
          {
            message: {
              content: `${JSON.stringify({
                about: "A cited page absent from the search results.",
                sourceUrl,
              })}\n\nSource: ${sourceUrl}`,
              executed_tools: [
                {
                  type: "browser_search",
                  search_results: {
                    results: [{ url: "https://another.example/scope" }],
                  },
                },
              ],
            },
          },
        ],
      }),
    ).toBeNull();
  });

  it("preserves safe rich-text formatting and removes unsafe markup", () => {
    const formattedAbout =
      "<p><strong>Aims.</strong> The journal advances virology.</p>" +
      "<ul><li>Host-virus interactions</li><li>Viral evolution</li></ul>" +
      "<script>alert('unsafe')</script>";

    expect(
      parseGroqSearchedJournalAbout(groqResponse(formattedAbout)),
    ).toEqual({
      about:
        "<p><strong>Aims.</strong> The journal advances virology.</p>" +
        "<ul><li>Host-virus interactions</li><li>Viral evolution</li></ul>",
      sourceUrl,
    });
  });

  it("rejects malformed, oversized, and non-HTTPS summaries", () => {
    expect(parseGroqSearchedJournalAbout({ choices: [] })).toBeNull();
    expect(
      parseGroqSearchedJournalAbout({
        choices: [{ message: { content: "not JSON" } }],
      }),
    ).toBeNull();
    expect(
      parseGroqSearchedJournalAbout(
        groqResponse("scope", "http://journal.example"),
      ),
    ).toBeNull();
    expect(
      parseGroqSearchedJournalAbout(
        groqResponse("x".repeat(2049)),
      ),
    ).toBeNull();
  });

  it("distinguishes no source from a response that should be retried", async () => {
    const fetcher: typeof fetch = async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ about: "", sourceUrl: "" }),
              executed_tools: [
                {
                  type: "browser_search",
                  search_results: { results: [] },
                },
              ],
            },
          },
        ],
      });

    await expect(
      fetchGroqSearchedJournalAbout(journal, "test-api-key", fetcher),
    ).resolves.toEqual({
      status: "unavailable",
      reason: "no_official_scope_source",
    });

    const malformedFetcher: typeof fetch = async () =>
      Response.json({
        choices: [{ message: { content: "Unexpected Groq response" } }],
      });
    await expect(
      fetchGroqSearchedJournalAbout(
        journal,
        "test-api-key",
        malformedFetcher,
      ),
    ).resolves.toEqual({
      status: "retryable",
      reason: "malformed_json",
    });
  });
});

describe("Journal About retry handling", () => {
  const redisStub = {
    get: vi.fn(async () => null),
    set: vi.fn(async () => "OK"),
    del: vi.fn(async () => 1),
    pexpire: vi.fn(async () => 1),
  };
  const redis = redisStub as unknown as Pick<
    Redis,
    "get" | "set" | "del" | "pexpire"
  >;
  function seedJournal(overrides: Record<string, unknown> = {}) {
    fakeDb.seed("journal", {
      id: "journal-1",
      title: "Journal of Virology",
      issn: null,
      publisher: null,
      website: null,
      aboutSourceUrl: null,
      doajJournalUrl: null,
      doajAuthorInstructionsUrl: null,
      doajEditorialBoardUrl: null,
      subjectArea: null,
      openAlexTopics: [],
      authorId: "catalog",
      dataSource: "OPENALEX",
      isDeleted: false,
      isAnonymous: false,
      about: null,
      aboutFetchedAt: null,
      aboutAttempts: 0,
      aboutRetryAt: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      ...overrides,
    });
  }

  beforeEach(() => {
    resetFakeDb();
    redisStub.get.mockClear();
    redisStub.set.mockClear();
    redisStub.del.mockClear();
    // The scheduled job draws from the numbered pool only.
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY_1", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY_1", "groq-test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("backs off exponentially and caps at one day", () => {
    expect(journalAboutRetryDelayMinutes(1)).toBe(30);
    expect(journalAboutRetryDelayMinutes(2)).toBe(60);
    expect(journalAboutRetryDelayMinutes(5)).toBe(480);
    expect(journalAboutRetryDelayMinutes(20)).toBe(1_440);
  });

  it("defers a rejected journal so later journals are not blocked", async () => {
    seedJournal({ id: "journal-stuck" });
    seedJournal({
      id: "journal-next",
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
    });

    const rejectedFetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        choices: [{ message: { content: "Unexpected Groq response" } }],
      }),
    );

    const first = await runJournalAboutGeneration({
      redis,
      fetcher: rejectedFetcher,
    });
    expect(first).toMatchObject({
      success: true,
      processed: 0,
      generated: 0,
      retryable: 1,
      retryReasons: ["malformed_json"],
    });

    const stuck = fakeDb.rows("journal").find((row) => row.id === "journal-stuck");
    expect(stuck?.aboutAttempts).toBe(1);
    expect((stuck?.aboutRetryAt as Date).getTime()).toBeGreaterThan(Date.now());

    const acceptedFetcher = vi.fn<typeof fetch>(async () =>
      Response.json(groqResponse("The journal publishes virology research.")),
    );
    const second = await runJournalAboutGeneration({
      redis,
      fetcher: acceptedFetcher,
    });
    expect(second).toMatchObject({ processed: 1, generated: 1, retryable: 0 });

    const generated = fakeDb.rows("journal").find((row) => row.id === "journal-next");
    expect(generated?.about).toBe("The journal publishes virology research.");

    // Once the backoff passes the deferred journal is eligible again and its
    // attempt count grows.
    (stuck as Record<string, unknown>).aboutRetryAt = new Date(Date.now() - 1_000);
    const third = await runJournalAboutGeneration({
      redis,
      fetcher: rejectedFetcher,
    });
    expect(third).toMatchObject({ retryable: 1 });
    expect(
      fakeDb.rows("journal").find((row) => row.id === "journal-stuck")
        ?.aboutAttempts,
    ).toBe(2);
  });
});

describe("Journal About source URL matching", () => {
  it("accepts citations that differ only by www, trailing slash, or tracking params", () => {
    expect(
      parseGroqSearchedJournalAbout({
        choices: [
          {
            message: {
              content: JSON.stringify({
                about: "The journal publishes virology research.",
                sourceUrl: "https://journal.example/about",
              }),
              executed_tools: [
                {
                  type: "browser_search",
                  search_results: {
                    results: [
                      {
                        url: "https://www.journal.example/about/?utm_source=groq#scope",
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      }),
    ).toEqual({
      about: "The journal publishes virology research.",
      sourceUrl: "https://journal.example/about",
    });
  });
});

