import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectYouTube } from "@/lib/netnokit/providers/youtube";
import { collectScrapeCreators } from "@/lib/netnokit/providers/scrapecreators";

describe("collectYouTube", () => {
  const originalFetch = globalThis.fetch;
  beforeEach(() => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          {
            id: "t1",
            snippet: {
              topLevelComment: {
                id: "c1",
                snippet: {
                  authorDisplayName: "Alice",
                  authorChannelId: { value: "UC1" },
                  textDisplay: "hello https://x.com",
                  likeCount: 3,
                  publishedAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-01T00:00:00Z",
                },
              },
              totalReplyCount: 1,
            },
            replies: {
              comments: [
                {
                  id: "r1",
                  snippet: {
                    authorDisplayName: "Bob",
                    authorChannelId: { value: "UC2" },
                    textDisplay: "reply",
                    likeCount: 1,
                    publishedAt: "2026-01-02T00:00:00Z",
                    updatedAt: "2026-01-02T00:00:00Z",
                  },
                },
              ],
            },
          },
        ],
        nextPageToken: undefined,
      }),
    })) as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("collects top-level + replies when includeReplies", async () => {
    const out = await collectYouTube({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      apiKey: "key",
      maxComments: 10,
      includeReplies: true,
      anonymize: false,
      studySalt: "salt",
    });
    expect(out).toHaveLength(2);
    expect(out[0].commentId).toBe("c1");
    expect(out[1].parentId).toBe("c1");
    expect(out[0].cleanedText).toBe("hello [URL]");
  });

  it("defaults to top comments (order=relevance) and omits replies when includeReplies=false", async () => {
    const out = await collectYouTube({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      apiKey: "key",
      maxComments: 10,
      includeReplies: false,
      anonymize: false,
      studySalt: "salt",
    });
    expect(out).toHaveLength(1);
    expect(out[0].likeCount).toBe(3);
    expect(out[0].replyCount).toBe(1);

    const calledUrl = new URL((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string);
    expect(calledUrl.searchParams.get("order")).toBe("relevance");
    expect(calledUrl.searchParams.get("part")).toBe("snippet");
  });

  it("fetches all replies via comments.list when totalReplyCount exceeds inline snippet", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/commentThreads")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: "t1",
                snippet: {
                  topLevelComment: {
                    id: "c1",
                    snippet: {
                      authorDisplayName: "Alice",
                      authorChannelId: { value: "UC1" },
                      textDisplay: "top comment",
                      likeCount: 100,
                      publishedAt: "2026-01-01T00:00:00Z",
                      updatedAt: "2026-01-01T00:00:00Z",
                    },
                  },
                  totalReplyCount: 2,
                },
                replies: {
                  comments: [
                    {
                      id: "r1",
                      snippet: {
                        authorDisplayName: "Bob",
                        authorChannelId: { value: "UC2" },
                        textDisplay: "inline only",
                        likeCount: 1,
                        publishedAt: "2026-01-02T00:00:00Z",
                        updatedAt: "2026-01-02T00:00:00Z",
                      },
                    },
                  ],
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            {
              id: "r1",
              snippet: {
                authorDisplayName: "Bob",
                authorChannelId: { value: "UC2" },
                textDisplay: "first reply",
                likeCount: 1,
                publishedAt: "2026-01-02T00:00:00Z",
                updatedAt: "2026-01-02T00:00:00Z",
              },
            },
            {
              id: "r2",
              snippet: {
                authorDisplayName: "Carol",
                authorChannelId: { value: "UC3" },
                textDisplay: "second reply",
                likeCount: 5,
                publishedAt: "2026-01-03T00:00:00Z",
                updatedAt: "2026-01-03T00:00:00Z",
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const out = await collectYouTube({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      apiKey: "key",
      maxComments: 10,
      includeReplies: true,
      anonymize: false,
      studySalt: "salt",
      order: "time",
    });
    expect(out).toHaveLength(3);
    expect(out[1].commentId).toBe("r1");
    expect(out[2].commentId).toBe("r2");
    expect(out[2].parentId).toBe("c1");
    const firstCall = new URL((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string);
    expect(firstCall.searchParams.get("order")).toBe("time");
  });

  it("respects maxComments", async () => {
    const out = await collectYouTube({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      apiKey: "key",
      maxComments: 1,
      includeReplies: true,
      anonymize: true,
      studySalt: "salt",
    });
    expect(out).toHaveLength(1);
    expect(out[0].authorId).toMatch(/^Participant_/);
    expect(out[0].authorUsername).toBeNull();
    expect(out[0].authorDisplayName).toBeNull();
  });
});

describe("collectScrapeCreators", () => {
  const originalFetch = globalThis.fetch;
  beforeEach(() => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        comments: [
          { id: "ic1", text: "nice post", created_at: "2026-01-01T00:00:00Z", comment_like_count: 2, user: { username: "alice", full_name: "Alice", id: "u1" } },
        ],
        cursor: null,
      }),
    })) as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("collects instagram comments", async () => {
    const out = await collectScrapeCreators({
      url: "https://www.instagram.com/p/ABC123/",
      apiKey: "key",
      maxComments: 10,
      includeReplies: false,
      anonymize: false,
      studySalt: "salt",
    });
    expect(out).toHaveLength(1);
    expect(out[0].authorUsername).toBe("alice");
    expect(out[0].text).toBe("nice post");
  });

  it("anonymizes instagram authors when requested", async () => {
    const out = await collectScrapeCreators({
      url: "https://www.instagram.com/p/ABC123/",
      apiKey: "key",
      maxComments: 10,
      includeReplies: false,
      anonymize: true,
      studySalt: "salt",
    });
    expect(out).toHaveLength(1);
    expect(out[0].authorId).toMatch(/^Participant_/);
    expect(out[0].authorUsername).toBeNull();
    expect(out[0].authorDisplayName).toBeNull();
  });
});
