/**
 * Key rotation for the shared AI provider keys.
 *
 * The properties that matter: numbered keys are actually picked up, requests
 * spread across them, a quota error moves to the next key, a non-quota error
 * does not (retrying would multiply load), and a user's BYOK key never falls
 * back to spending our quota.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aiApiKeys,
  callWithAiKeyRotation,
  hasAvailableAiKey,
  isDailyQuotaError,
  isKeyLevelError,
  isQuotaError,
  isRetryableAiError,
  pickAiApiKey,
  resetAiKeyRotation,
} from "@/lib/ai-keys";

const ENV_NAMES = [
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "SYNTH_ENRICH_USE_PRIMARY_KEY",
  ...Array.from({ length: 20 }, (_, index) => [
    `GEMINI_API_KEY_${index + 1}`,
    `GROQ_API_KEY_${index + 1}`,
  ]).flat(),
];

const originalEnv = new Map(ENV_NAMES.map((name) => [name, process.env[name]]));

describe("ai-keys", () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) delete process.env[name];
    resetAiKeyRotation();
  });

  afterEach(() => {
    for (const [name, value] of originalEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("collects the primary key plus numbered keys, trimmed and deduped", () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: " primary ",
      GEMINI_API_KEY_1: "second",
      GEMINI_API_KEY_2: "",
      GEMINI_API_KEY_3: "primary",
    });

    // `""` is how .env.example ships every numbered key: present but unset.
    expect(aiApiKeys("gemini")).toEqual(["primary", "second"]);
    expect(aiApiKeys("groq")).toEqual([]);
  });

  it("reserves the primary key for user-facing work", () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: "primary",
      GEMINI_API_KEY_1: "k1",
      GEMINI_API_KEY_2: "k2",
    });

    // User-facing keeps the primary first…
    expect(aiApiKeys("gemini")).toEqual(["primary", "k1", "k2"]);
    // …background work may not touch it at all.
    expect(aiApiKeys("gemini", "background")).toEqual(["k1", "k2"]);
    expect([
      pickAiApiKey("gemini", "background"),
      pickAiApiKey("gemini", "background"),
      pickAiApiKey("gemini", "background"),
    ]).toEqual(["k1", "k2", "k1"]);
  });

  it("uses the primary as a last-resort background fallback when enabled", async () => {
    process.env.SYNTH_ENRICH_USE_PRIMARY_KEY = "1";
    Object.assign(process.env, {
      GEMINI_API_KEY: "primary",
      GEMINI_API_KEY_1: "k1",
    });

    expect(aiApiKeys("gemini", "background")).toEqual(["k1", "primary"]);
    const attempt = vi.fn(async (key: string) => {
      if (key === "k1") throw new Error("Gemini rate limit reached (429).");
      return key;
    });
    await expect(
      callWithAiKeyRotation("gemini", "k1", attempt, "background"),
    ).resolves.toBe("primary");
    expect(attempt.mock.calls.map(([key]) => key)).toEqual(["k1", "primary"]);
  });

  it("collects numbered keys beyond the tenth slot", () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: "primary",
      GEMINI_API_KEY_20: "k20",
    });

    expect(aiApiKeys("gemini")).toEqual(["primary", "k20"]);
    // Background work may use the high-numbered pool but never the primary.
    expect(aiApiKeys("gemini", "background")).toEqual(["k20"]);
  });

  it("has a background pool even without a primary key", () => {
    process.env.GROQ_API_KEY_1 = "only";

    expect(aiApiKeys("groq", "background")).toEqual(["only"]);
  });

  it("rotates user-facing work onto the spare keys when the primary is exhausted", async () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: "primary",
      GEMINI_API_KEY_1: "spare",
    });
    const attempt = vi.fn(async (key: string) => {
      if (key === "primary") throw new Error("Gemini rate limit reached (429).");
      return key;
    });

    await expect(
      callWithAiKeyRotation("gemini", "primary", attempt),
    ).resolves.toBe("spare");
  });

  it("never rotates a scheduled job onto the reserved primary key", async () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: "primary",
      GEMINI_API_KEY_1: "background-key",
    });
    const attempt = vi.fn(async (key: string) => {
      throw new Error(`429 for ${key}`);
    });

    await expect(
      callWithAiKeyRotation("gemini", "background-key", attempt, "background"),
    ).rejects.toThrow("429");
    expect(attempt.mock.calls.map(([key]) => key)).toEqual(["background-key"]);
  });

  it("spreads successive requests across the keys", () => {
    Object.assign(process.env, {
      GROQ_API_KEY: "k1",
      GROQ_API_KEY_1: "k2",
      GROQ_API_KEY_2: "k3",
    });

    expect([pickAiApiKey("groq"), pickAiApiKey("groq"), pickAiApiKey("groq")]).toEqual([
      "k1",
      "k2",
      "k3",
    ]);
  });

  it("retries the next key when one is out of quota", async () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: "out-of-quota",
      GEMINI_API_KEY_1: "has-quota",
    });
    const attempt = vi.fn(async (key: string) => {
      if (key === "out-of-quota") throw new Error("Gemini rate limit reached (429).");
      return key;
    });

    await expect(
      callWithAiKeyRotation("gemini", "out-of-quota", attempt),
    ).resolves.toBe("has-quota");
    expect(attempt.mock.calls.map(([key]) => key)).toEqual([
      "out-of-quota",
      "has-quota",
    ]);
  });

  it("rotates past a restricted key instead of failing the provider", async () => {
    Object.assign(process.env, {
      GEMINI_API_KEY: "restricted",
      GEMINI_API_KEY_1: "healthy",
    });
    const attempt = vi.fn(async (key: string) => {
      if (key === "restricted") {
        throw new Error(
          "Gemini request failed (400): Organization has been restricted.",
        );
      }
      return key;
    });

    await expect(
      callWithAiKeyRotation("gemini", "restricted", attempt),
    ).resolves.toBe("healthy");
    expect(attempt.mock.calls.map(([key]) => key)).toEqual([
      "restricted",
      "healthy",
    ]);
  });

  it("parks a restricted key so the picker stops choosing it", async () => {
    Object.assign(process.env, { GEMINI_API_KEY: "k1", GEMINI_API_KEY_1: "k2" });

    await callWithAiKeyRotation("gemini", "k1", async (key) => {
      if (key === "k1") throw new Error("API key is invalid (401)");
      return key;
    });

    expect(pickAiApiKey("gemini")).toBe("k2");
  });

  it("parks a daily-exhausted key longer than a per-minute one", () => {
    // The classification is what the rotation acts on: "per day" means the key
    // is gone for the day, not for the next minute.
    expect(
      isDailyQuotaError(
        new Error(
          "Gemini rate limit reached (429): quota exceeded: requests per day",
        ),
      ),
    ).toBe(true);
    expect(
      isDailyQuotaError(new Error("Groq rate limit reached (429): per minute")),
    ).toBe(false);
    expect(isDailyQuotaError(new Error("AI model returned invalid JSON."))).toBe(
      false,
    );

    expect(isKeyLevelError(new Error("API key is invalid (401)"))).toBe(true);
    expect(
      isKeyLevelError(new Error("Organization has been restricted (400)")),
    ).toBe(true);
    expect(isKeyLevelError(new Error("Gemini request failed (503)"))).toBe(false);
  });

  it("does not retry an error that another key cannot fix", async () => {
    Object.assign(process.env, { GEMINI_API_KEY: "a", GEMINI_API_KEY_1: "b" });
    const attempt = vi.fn(async () => {
      throw new Error("AI model returned invalid JSON.");
    });

    await expect(callWithAiKeyRotation("gemini", "a", attempt)).rejects.toThrow(
      "invalid JSON",
    );
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("never spends server quota for a BYOK key", async () => {
    Object.assign(process.env, { GEMINI_API_KEY: "server-key" });
    const attempt = vi.fn(async (key: string) => {
      throw new Error(`429 for ${key}`);
    });

    await expect(
      callWithAiKeyRotation("gemini", "user-byok-key", attempt),
    ).rejects.toThrow("429");
    expect(attempt.mock.calls.map(([key]) => key)).toEqual(["user-byok-key"]);
  });

  it("skips a key that just answered 429", async () => {
    Object.assign(process.env, { GEMINI_API_KEY: "k1", GEMINI_API_KEY_1: "k2" });

    await callWithAiKeyRotation("gemini", "k1", async (key) => {
      if (key === "k1") throw new Error("429 quota exceeded");
      return key;
    });

    expect(pickAiApiKey("gemini")).toBe("k2");
  });

  it("reports when every key is cooling down", async () => {
    Object.assign(process.env, { GEMINI_API_KEY: "k1", GEMINI_API_KEY_1: "k2" });
    expect(hasAvailableAiKey("gemini")).toBe(true);

    // Both keys answer 429, so the next request has nothing to try.
    await expect(
      callWithAiKeyRotation("gemini", "k1", async () => {
        throw new Error("429 quota exceeded");
      }),
    ).rejects.toThrow("429");
    expect(hasAvailableAiKey("gemini")).toBe(false);
  });

  it("bounds how many keys a background job grinds through", async () => {
    Object.assign(process.env, {
      GEMINI_API_KEY_1: "a",
      GEMINI_API_KEY_2: "b",
      GEMINI_API_KEY_3: "c",
    });
    const attempt = vi.fn(async () => {
      throw new Error("429 quota exceeded");
    });

    await expect(
      callWithAiKeyRotation("gemini", "a", attempt, "background"),
    ).rejects.toThrow("429");
    // The pool has three keys; background work stops after two so the run does
    // not hold its lease for minutes.
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("throws the last error when every key is exhausted", async () => {
    Object.assign(process.env, { GROQ_API_KEY: "a", GROQ_API_KEY_1: "b" });

    await expect(
      callWithAiKeyRotation("groq", "a", async () => {
        throw new Error("429 quota exceeded");
      }),
    ).rejects.toThrow("429 quota exceeded");
  });

  it("recognizes quota errors only", () => {
    expect(isQuotaError(new Error("Gemini request failed (429)"))).toBe(true);
    expect(isQuotaError(new Error("rate limit reached"))).toBe(true);
    expect(isQuotaError(new Error("You exceeded your current quota"))).toBe(true);
    expect(isQuotaError(new Error("Gemini returned an empty payload."))).toBe(false);
    expect(isQuotaError(new Error("fetch failed"))).toBe(false);
  });

  it("classifies transient provider failures without treating model errors as retryable", () => {
    expect(isRetryableAiError(new Error("Gemini request failed (503)"))).toBe(true);
    expect(isRetryableAiError(new Error("fetch failed"))).toBe(true);
    expect(isRetryableAiError(new Error("AI model returned invalid JSON."))).toBe(false);
    expect(isRetryableAiError(new Error("API key is invalid (401)"))).toBe(false);
  });
});
