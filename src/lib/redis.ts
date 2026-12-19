import { Redis } from "@upstash/redis";

const globalForRedis = globalThis as unknown as {
  upstashRedis?: Redis | null;
};

/**
 * Shared lazy Upstash Redis singleton so modules reuse one client instance
 * instead of each calling `Redis.fromEnv()` independently. Returns `null` when
 * Redis env vars are absent so callers can degrade gracefully.
 */
export function getRedisClient(): Redis | null {
  if (globalForRedis.upstashRedis) {
    return globalForRedis.upstashRedis;
  }

  try {
    const client = Redis.fromEnv();
    globalForRedis.upstashRedis = client;
    return client;
  } catch {
    return null;
  }
}
