import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "scholar-1" } as { id: string } | null,
  dbUser: { isFrozen: false, isDeleted: false } as {
    isFrozen: boolean;
    isDeleted: boolean;
  } | null,
}));

vi.mock("@/lib/db", () => ({
  default: {
    user: {
      findUnique: async () => mocks.dbUser,
    },
  },
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true, degraded: false }),
  RATE_LIMIT_ERROR: "Too many requests.",
  RATE_LIMIT_DEGRADED_ERROR: "Service temporarily unavailable.",
}));

import { POST } from "@/app/api/shield/rewrite/route";

const paragraph = Array.from({ length: 42 }, (_, index) => `word${index}`).join(
  " ",
);

describe("POST /api/shield/rewrite", () => {
  beforeEach(() => {
    mocks.user = { id: "scholar-1" };
    mocks.dbUser = { isFrozen: false, isDeleted: false };
    vi.stubEnv("GROQ_API_KEY", "shared-key");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses the scholar's Groq key only when BYOK is selected", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer personal-key",
      );
      return Response.json({
        choices: [{ message: { content: paragraph } }],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new Request("https://scholarbase.test/api/shield/rewrite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          paragraph,
          provider: "byok",
          apiKey: "personal-key",
        }),
      }),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.providerUsed).toBe("Groq Cloud (your key)");
    expect(body).not.toHaveProperty("apiKey");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("uses ScholarBase's key when shared mode is selected", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer shared-key",
      );
      return Response.json({
        choices: [{ message: { content: paragraph } }],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new Request("https://scholarbase.test/api/shield/rewrite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          paragraph,
          provider: "shared",
          apiKey: "ignored-key",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).providerUsed).toBe("Groq Cloud");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("requires a personal key when BYOK is selected and does not fall back", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new Request("https://scholarbase.test/api/shield/rewrite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paragraph, provider: "byok" }),
      }),
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
