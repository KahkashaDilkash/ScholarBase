/**
 * P1-1 — rate-limit fail-open / fail-closed policy.
 *
 * Redis (Upstash) is the enforcement point for every limiter in the app. When
 * it goes down — missing env, network error, quota exhausted — the app must
 * make a deliberate choice per caller, not a global one:
 *
 *  - WRITES (create/edit/delete, votes, follows, messages, auth, contact,
 *    exports) FAIL CLOSED. An unguarded write burst during an outage spends
 *    the shared Supabase pool, Resend's 100/day cap, and QStash fan-out —
 *    exactly the resources AGENTS.md Rule 1 calls precious.
 *  - READS (search, feed browse, mark-as-read) FAIL OPEN. Returning an empty
 *    page or a hot cache hit is a better outage than locking every reader
 *    out, and the min-length floor already keeps 1-2 char searches off the
 *    database entirely.
 *
 * This file pins both halves:
 *  1. Behavioural — what checkRateLimit/enforceRateLimit actually return when
 *     the Redis client cannot be constructed or limiter.limit() throws.
 *  2. A source scan — every checkRateLimit call in the app must declare its
 *     policy explicitly (onDegraded), so a future write path cannot be
 *     added fail-open by default.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Upstash mocks. Behaviour is switched per test via the control vars.
// ---------------------------------------------------------------------------

let fromEnvThrows = false;
let limitMode: "ok" | "throw" | "deny" = "ok";

vi.mock("@upstash/redis", () => ({
  Redis: {
    fromEnv: vi.fn(() => {
      if (fromEnvThrows) throw new Error("Missing UPSTASH_REDIS_REST_URL");
      return {};
    }),
  },
}));

vi.mock("@upstash/ratelimit", () => {
  const limit = vi.fn(async () => {
    if (limitMode === "throw") throw new Error("connection timed out");
    if (limitMode === "deny") return { success: false };
    return { success: true };
  });
  class Ratelimit {
    limit = limit;
    constructor(_config: unknown) {}
    static slidingWindow(_limit: number, _window: string) {
      return { kind: "sliding" };
    }
  }
  return { Ratelimit };
});

// Distinct from "@/lib/rate-limit" statics in mocks elsewhere: this file
// exercises the REAL implementation with Upstash stubbed underneath.
import {
  checkRateLimit,
  enforceRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
  getClientIp,
} from "@/lib/rate-limit";

beforeEach(() => {
  fromEnvThrows = false;
  limitMode = "ok";
  delete process.env.REDIS_RATE_LIMIT_DEGRADED_MODE;
});

describe("client IP proxy trust", () => {
  it("ignores spoofed leftmost forwarded entries", () => {
    expect(
      getClientIp(new Headers({ "x-forwarded-for": "203.0.113.10, 198.51.100.7" })),
    ).toBe("198.51.100.7");
  });

  it("ignores Cloudflare's header unless explicitly trusted", () => {
    delete process.env.TRUST_CLOUDFLARE;
    expect(getClientIp(new Headers({ "cf-connecting-ip": "203.0.113.10" }))).toBe(
      "127.0.0.1",
    );

    process.env.TRUST_CLOUDFLARE = "true";
    expect(getClientIp(new Headers({ "cf-connecting-ip": "203.0.113.10" }))).toBe(
      "203.0.113.10",
    );
    delete process.env.TRUST_CLOUDFLARE;
  });

  it("falls back to loopback when no IP header is present", () => {
    expect(getClientIp(new Headers())).toBe("127.0.0.1");
  });
});

// The limiter caches clients per `${namespace}:${limit}:${window}`, so each
// test uses its own namespace to avoid inheriting a cached null/limiter.
describe("checkRateLimit degraded policy", () => {
  it("fails OPEN by default (reads keep serving when limit() throws)", async () => {
    limitMode = "throw";
    const outcome = await checkRateLimit({
      namespace: "p11:read:throw",
      key: "k",
      limit: 5,
      window: "1 m",
    });
    expect(outcome).toEqual({ allowed: true, limited: false, degraded: true });
  });

  it("fails OPEN by default when the Redis client cannot be built", async () => {
    fromEnvThrows = true;
    const outcome = await checkRateLimit({
      namespace: "p11:read:noenv",
      key: "k",
      limit: 5,
      window: "1 m",
    });
    expect(outcome).toEqual({ allowed: true, limited: false, degraded: true });
  });

  it("fails CLOSED with onDegraded: closed when limit() throws", async () => {
    limitMode = "throw";
    const outcome = await checkRateLimit({
      namespace: "p11:write:throw",
      key: "k",
      limit: 5,
      window: "1 m",
      onDegraded: "closed",
    });
    expect(outcome).toEqual({ allowed: false, limited: false, degraded: true });
  });

  it("fails CLOSED with onDegraded: closed when the client cannot be built", async () => {
    fromEnvThrows = true;
    const outcome = await checkRateLimit({
      namespace: "p11:write:noenv",
      key: "k",
      limit: 5,
      window: "1 m",
      onDegraded: "closed",
    });
    expect(outcome).toEqual({ allowed: false, limited: false, degraded: true });
  });

  it("still throttles normally when Redis is healthy (closed)", async () => {
    limitMode = "deny";
    const outcome = await checkRateLimit({
      namespace: "p11:write:deny",
      key: "k",
      limit: 5,
      window: "1 m",
      onDegraded: "closed",
    });
    expect(outcome).toEqual({ allowed: false, limited: true, degraded: false });
  });

  it("allows degraded closed calls when the emergency override is open", async () => {
    process.env.REDIS_RATE_LIMIT_DEGRADED_MODE = "open";
    limitMode = "throw";
    const outcome = await checkRateLimit({
      namespace: "p11:emergency:open",
      key: "k",
      limit: 5,
      window: "1 m",
      onDegraded: "closed",
    });
    expect(outcome).toEqual({ allowed: true, limited: false, degraded: true });
  });

  it("does not bypass a normal healthy limit denial in emergency mode", async () => {
    process.env.REDIS_RATE_LIMIT_DEGRADED_MODE = "open";
    limitMode = "deny";
    const outcome = await checkRateLimit({
      namespace: "p11:emergency:deny",
      key: "k",
      limit: 5,
      window: "1 m",
      onDegraded: "closed",
    });
    expect(outcome).toEqual({ allowed: false, limited: true, degraded: false });
  });
});

describe("enforceRateLimit fails closed (write paths)", () => {
  // These must RETURN the decision, never throw: a thrown Server Action error
  // is masked in production as "Minified React error #441", so the form shows
  // an opaque 500 instead of the rate-limit message.
  it("returns the degraded message when Redis is down", async () => {
    limitMode = "throw";
    await expect(
      enforceRateLimit({
        namespace: "p11:enforce:throw",
        key: "k",
        limit: 5,
        window: "10 m",
      }),
    ).resolves.toEqual({ allowed: false, error: RATE_LIMIT_DEGRADED_ERROR });
  });

  it("returns the throttle message when over the limit", async () => {
    limitMode = "deny";
    await expect(
      enforceRateLimit({
        namespace: "p11:enforce:deny",
        key: "k",
        limit: 5,
        window: "10 m",
      }),
    ).resolves.toEqual({ allowed: false, error: RATE_LIMIT_ERROR });
  });

  it("allows when Redis is healthy", async () => {
    await expect(
      enforceRateLimit({
        namespace: "p11:enforce:ok",
        key: "k",
        limit: 5,
        window: "10 m",
      }),
    ).resolves.toEqual({ allowed: true });
  });

  it("allows normally fail-closed writes when emergency mode is open and Redis is down", async () => {
    process.env.REDIS_RATE_LIMIT_DEGRADED_MODE = "open";
    limitMode = "throw";
    await expect(
      enforceRateLimit({
        namespace: "p11:enforce:emergency",
        key: "k",
        limit: 5,
        window: "10 m",
      }),
    ).resolves.toEqual({ allowed: true });
  });
});

// ---------------------------------------------------------------------------
// Source scan: every checkRateLimit call site must declare its policy.
// ---------------------------------------------------------------------------

describe("call-site policy declarations (source scan)", () => {
  const READ_ALLOWLIST = new Set([
    // Search is deliberately uncached and served to anonymous callers;
    // degrading to an empty page beats a hard error (see search-guardrails).
    "search:",
    // markConversationAsRead is a passive read-shaped write — silently
    // skipping it during an outage only delays badge updates.
    "message:read",
  ]);

  function* walk(dir: string): Generator<string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) yield* walk(full);
      else if (entry.name.endsWith(".ts")) yield full;
    }
  }

  it("every write-path checkRateLimit declares onDegraded", () => {
    const missing: string[] = [];
    for (const dir of ["src/app/actions", "src/app/api"]) {
      for (const file of walk(dir)) {
        const source = readFileSync(file, "utf8");
        for (const match of source.matchAll(/checkRateLimit\(\{/g)) {
          // Slice out the object literal — braces are balanced and this file's
          // call sites never nest another object literal inside the config.
          const start = match.index ?? 0;
          const end = source.indexOf("})", start);
          const block = source.slice(start, end);
          if (block.includes("onDegraded")) continue;
          const ns = block.match(/namespace:\s*[`"']([^`"']+)/)?.[1] ?? "?";
          const isRead = [...READ_ALLOWLIST].some((p) => ns.startsWith(p));
          if (!isRead) missing.push(`${file} → namespace ${ns}`);
        }
      }
    }
    expect(missing, "checkRateLimit calls missing onDegraded:").toEqual([]);
  });

  it("read paths never opt into fail-closed", () => {
    const violations: string[] = [];
    for (const file of [
      "src/lib/search-rate-limit.ts",
      "src/app/actions/messages.ts",
    ]) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/checkRateLimit\(\{/g)) {
        const start = match.index ?? 0;
        const end = source.indexOf("})", start);
        const block = source.slice(start, end);
        const ns = block.match(/namespace:\s*[`"']([^`"']+)/)?.[1] ?? "";
        if (
          (ns.startsWith("search:") || ns.startsWith("message:read")) &&
          block.includes('onDegraded: "closed"')
        ) {
          violations.push(`${file} → ${ns}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  // enforceRateLimit now returns the denial instead of throwing (a throw is
  // masked as "Minified React error #441" in production). A call site that
  // ignores the decision would silently allow every write, so pin the shape.
  it("every enforceRateLimit call site returns the denial to the caller", () => {
    const violations: string[] = [];

    for (const file of walk("src/app/actions")) {
      const source = readFileSync(file, "utf8");
      const calls = [...source.matchAll(/enforceRateLimit\(/g)];
      if (calls.length === 0) continue;

      const assignments = [
        ...source.matchAll(
          /(?:const|let)\s+(\w+)\s*=\s*await\s+enforceRateLimit\(/g,
        ),
      ];
      if (assignments.length !== calls.length) {
        violations.push(`${file} → an enforceRateLimit call ignores the result`);
        continue;
      }

      for (const match of assignments) {
        const variable = match[1];
        const rest = source.slice((match.index ?? 0) + match[0].length);
        const guarded = new RegExp(
          `if\\s*\\(\\s*!${variable}\\.allowed\\s*\\)\\s*return\\s*\\{\\s*success:\\s*false`,
        );
        if (!guarded.test(rest.slice(0, 400))) {
          violations.push(`${file} → ${variable} is never checked`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});

