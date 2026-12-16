/**
 * `/api/health` is the Coolify/Docker healthcheck target, so the property that
 * matters most is that it stays cheap and independent of Postgres: a probe that
 * goes red when the database is slow would fail deploys during exactly the
 * incident it is meant to help diagnose. `?deep=1` is the opt-in exception.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
}));

// Overrides the global throwing proxy from test/setup.ts for this file only.
vi.mock("@/lib/db", () => ({
  default: { $queryRaw: mocks.queryRaw },
}));

import { GET } from "@/app/api/health/route";

const health = (query = "") =>
  GET(new Request(`https://scholarbase.app/api/health${query}`));

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  });

  it("answers ok without touching the database", async () => {
    const response = await health();

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("cache-control")).toBe("no-store");
    // The healthcheck must stay up when Postgres is the thing that is down.
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("is not cached", async () => {
    // A cached "ok" would outlive the process and keep a dead origin healthy.
    expect((await health()).headers.get("cache-control")).toBe("no-store");
    expect((await health("?deep=1")).headers.get("cache-control")).toBe(
      "no-store",
    );
  });

  it("runs SELECT 1 only when asked with ?deep=1", async () => {
    const response = await health("?deep=1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, db: "up" });
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1);
  });

  it("reports 503 when the deep check cannot reach the database", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("password authentication failed"));

    const response = await health("?deep=1");

    expect(response.status).toBe(503);
    // Unauthenticated endpoint: the driver message must not be echoed back.
    expect(await response.json()).toEqual({ ok: false, db: "down" });
  });

  it("is excluded from the proxy, so the probe never depends on Supabase Auth", () => {
    // Every path the proxy matches awaits supabase.auth.getUser(). If the
    // healthcheck went through it, a stalled Auth (or database) would mark the
    // container unhealthy while the Node process was perfectly fine, and the
    // probe would be useless for the incident it is meant to diagnose.
    const proxySource = readFileSync(
      join(process.cwd(), "src", "proxy.ts"),
      "utf8",
    );
    const matcher = proxySource.match(/matcher:\s*\[[\s\S]*?\]/)?.[0] ?? "";

    expect(matcher).toContain("api/health");
  });
});
