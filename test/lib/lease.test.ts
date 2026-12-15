import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acquireLease, LEASE_TTL_MS, type LeaseRedis } from "@/lib/lease";

/**
 * A stand-in for the Redis subset a lease uses, with the one behaviour that
 * matters for these tests: a key can expire.
 */
function fakeRedis() {
  const now = { value: 0 };
  let entry: { token: string; expiresAt: number } | null = null;

  const live = () => (entry && entry.expiresAt > now.value ? entry : null);

  const redis: LeaseRedis & {
    keys: () => number;
    advance: (ms: number) => void;
    store: () => { token: string; ttl: number } | null;
  } = {
    async set(key, value, opts) {
      void key;
      const current = live();
      if (opts?.nx && current) return null;
      entry = {
        token: value,
        expiresAt: now.value + (opts?.px ?? Number.POSITIVE_INFINITY),
      };
      return "OK";
    },
    async get(key) {
      void key;
      return live()?.token ?? null;
    },
    async del(key) {
      void key;
      const had = live() !== null;
      entry = null;
      return had ? 1 : 0;
    },
    async pexpire(key, ms) {
      void key;
      const current = live();
      if (!current) return 0;
      current.expiresAt = now.value + ms;
      return 1;
    },
    keys: () => (live() ? 1 : 0),
    advance: (ms) => {
      now.value += ms;
    },
    store: () => (entry ? { token: entry.token, ttl: entry.expiresAt - now.value } : null),
  };

  return redis;
}

describe("acquireLease", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("grants the lease to one caller and refuses the next", async () => {
    const redis = fakeRedis();

    const first = await acquireLease(redis, "job:lock");
    const second = await acquireLease(redis, "job:lock");

    expect(first).not.toBeNull();
    expect(second).toBeNull();
    await first?.release();
  });

  it("frees the queue when the holder is killed without releasing", async () => {
    // The 2026-12-15 deploy: SIGKILL means `finally` never runs. The old
    // 10-minute TTL left every tick failing with `409 locked` until it lapsed.
    const redis = fakeRedis();
    await acquireLease(redis, "job:lock");
    const killed = await acquireLease(redis, "job:lock");
    expect(killed).toBeNull();

    // Time passes in Redis but no timer runs: the holder is dead.
    redis.advance(LEASE_TTL_MS + 1);

    expect(await acquireLease(redis, "job:lock")).not.toBeNull();
    expect(LEASE_TTL_MS).toBeLessThanOrEqual(120_000);
  });

  it("keeps the lease exclusive past its TTL while the job is still running", async () => {
    const redis = fakeRedis();
    const lease = await acquireLease(redis, "job:lock");
    expect(lease).not.toBeNull();

    // Three TTLs of work: a single-shot lock would have been stolen long ago.
    for (let elapsed = 0; elapsed < LEASE_TTL_MS * 3; elapsed += 10_000) {
      redis.advance(10_000);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await acquireLease(redis, "job:lock")).toBeNull();
    }

    await lease?.release();
  });

  it("releases the key so the next tick can run immediately", async () => {
    const redis = fakeRedis();
    const lease = await acquireLease(redis, "job:lock");

    await lease?.release();

    expect(redis.keys()).toBe(0);
    expect(await acquireLease(redis, "job:lock")).not.toBeNull();
  });

  it("is safe to release twice and stops renewing afterwards", async () => {
    const redis = fakeRedis();
    const lease = await acquireLease(redis, "job:lock");
    const pexpire = vi.spyOn(redis, "pexpire");

    await lease?.release();
    await lease?.release();
    await vi.advanceTimersByTimeAsync(LEASE_TTL_MS * 2);

    expect(pexpire).not.toHaveBeenCalled();
  });

  it("does not delete a key another run has taken over", async () => {
    const redis = fakeRedis();
    const lease = await acquireLease(redis, "job:lock");
    // The lease lapsed and the next tick claimed it.
    const next = await acquireLease(redis, "job:lock");
    expect(next).toBeNull();

    redis.advance(LEASE_TTL_MS + 1);
    const taken = await acquireLease(redis, "job:lock");
    expect(taken).not.toBeNull();

    await lease?.release();

    // The new owner's key survived the stale release.
    expect(redis.keys()).toBe(1);
    expect(await acquireLease(redis, "job:lock")).toBeNull();
    await taken?.release();
  });

  it("survives a renewal that throws, and still releases", async () => {
    const redis = fakeRedis();
    const lease = await acquireLease(redis, "job:lock");
    vi.spyOn(redis, "pexpire").mockRejectedValue(new Error("redis blip"));

    await vi.advanceTimersByTimeAsync(LEASE_TTL_MS);

    await expect(lease?.release()).resolves.toBeUndefined();
    expect(redis.keys()).toBe(0);
  });
});
