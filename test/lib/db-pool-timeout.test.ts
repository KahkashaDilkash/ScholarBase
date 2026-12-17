/**
 * The pool's statement timeout is a startup-packet parameter, not a `SET`
 * issued from a `connect` listener.
 *
 * pg emits `connect` synchronously and immediately hands the same client to
 * the waiting query, so a listener's `client.query()` ran concurrently with
 * the first real query and printed:
 *   Calling client.query() when the client is already executing a query is
 *   deprecated and will be removed in pg@9.0.
 * Passing `statement_timeout` in the Pool config applies before any query and
 * never shares the wire.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/db");

const mocks = vi.hoisted(() => ({
  poolConfigs: [] as Array<Record<string, unknown>>,
  poolOn: vi.fn(),
}));

vi.mock("pg", () => ({
  Pool: class {
    constructor(config: Record<string, unknown>) {
      mocks.poolConfigs.push(config);
    }
    on(...args: unknown[]) {
      return mocks.poolOn(...args);
    }
  },
}));
vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: class {} }));
vi.mock("@prisma/client", () => ({ PrismaClient: class {} }));

const globalStore = globalThis as unknown as {
  pgPool?: unknown;
  prisma?: unknown;
};

describe("database pool statement timeout", () => {
  beforeEach(() => {
    delete globalStore.pgPool;
    delete globalStore.prisma;
    mocks.poolConfigs.length = 0;
    mocks.poolOn.mockReset();
    vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/db");
  });

  afterEach(() => {
    delete globalStore.pgPool;
    delete globalStore.prisma;
    vi.unstubAllEnvs();
  });

  it("passes DB_STATEMENT_TIMEOUT_MS as a connection parameter", async () => {
    vi.stubEnv("DB_STATEMENT_TIMEOUT_MS", "45000");
    vi.resetModules();
    await import("@/lib/db");

    expect(mocks.poolConfigs).toHaveLength(1);
    expect(mocks.poolConfigs[0].statement_timeout).toBe(45_000);
    // Only the idle-error listener may be registered on "connect"; nothing
    // may issue a query there.
    expect(mocks.poolOn).not.toHaveBeenCalledWith(
      "connect",
      expect.any(Function),
    );
  });

  it("omits the parameter when the timeout is disabled", async () => {
    vi.stubEnv("DB_STATEMENT_TIMEOUT_MS", "0");
    vi.resetModules();
    await import("@/lib/db");

    expect(mocks.poolConfigs).toHaveLength(1);
    expect(mocks.poolConfigs[0]).not.toHaveProperty("statement_timeout");
  });
});
