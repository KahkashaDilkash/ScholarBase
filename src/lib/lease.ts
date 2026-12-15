import { randomBytes } from "node:crypto";

/**
 * Exclusive, self-expiring guard for the CPU-heavy scheduled jobs.
 *
 * The guard used to be a plain `SET NX PX 600000` released in a `finally`. That
 * has one failure mode with teeth: a deploy SIGKILLs the container (exit 137,
 * observed 2026-12-15), `finally` never runs, and the key then blocks every
 * tick for the rest of its 10-minute TTL — nine `409 locked` rows in the Coolify
 * dashboard for one deploy. This lease renews itself while it is alive and lets
 * the TTL lapse within two minutes when the holder dies, which is the only
 * thing that can free a key whose owner was killed.
 *
 * Renewing rather than lengthening the TTL keeps both properties that matter: a
 * run longer than the TTL is still exclusive, and a dead run cannot wedge the
 * queue.
 */

/**
 * The four Redis commands a lease needs. Declared structurally so both a real
 * `Redis` instance and the injectable doubles used by the unit tier satisfy it.
 */
export interface LeaseRedis {
  get(key: string): Promise<unknown>;
  set(
    key: string,
    value: string,
    options?: { nx?: boolean; px?: number },
  ): Promise<unknown>;
  del(key: string): Promise<unknown>;
  pexpire(key: string, milliseconds: number): Promise<unknown>;
}

/**
 * Lifetime without a renewal, renewed every third of it while the job runs.
 * Two minutes is ~3x the slowest observed run and short enough that a killed
 * container costs one or two ticks, not ten.
 */
export const LEASE_TTL_MS = 120_000;

export interface Lease {
  /** Frees the lease now. Safe to call twice, and after the TTL has lapsed. */
  release(): Promise<void>;
}

/**
 * Claims `key`, or returns `null` when another run holds it.
 *
 * A `null` return means "the work is already being done", which callers treat
 * as a skip, not as an error.
 */
export async function acquireLease(
  redis: LeaseRedis,
  key: string,
  ttlMs: number = LEASE_TTL_MS,
): Promise<Lease | null> {
  const token = randomBytes(16).toString("hex");
  const acquired = await redis.set(key, token, { nx: true, px: ttlMs });
  if (acquired !== "OK") {
    return null;
  }

  let released = false;
  const timer = setInterval(() => {
    void renew();
  }, Math.max(1_000, Math.floor(ttlMs / 3)));

  async function renew(): Promise<void> {
    if (released) return;
    try {
      // Only extend a lease this process still owns. If it lapsed and the next
      // tick took over, extending it would lock out the run making progress.
      if ((await redis.get(key)) !== token) {
        clearInterval(timer);
        return;
      }
      await redis.pexpire(key, ttlMs);
    } catch {
      // A Redis blip must not abandon a half-finished batch. The next renewal
      // is a third of the TTL away, well inside it.
    }
  }

  return {
    async release(): Promise<void> {
      if (released) return;
      released = true;
      clearInterval(timer);
      try {
        if ((await redis.get(key)) === token) {
          await redis.del(key);
        }
      } catch {
        // The TTL frees it; a failed release must not fail the run.
      }
    },
  };
}
