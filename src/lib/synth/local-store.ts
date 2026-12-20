/**
 * File-backed stand-in for the Upstash commands the enrichment pipeline uses.
 *
 * The enrichment cron was written for production, where several processes share
 * one Redis. Run from a laptop there is exactly one dev-server process, so the
 * pool, retry queue, journal cursor, host blocks and shard leases can live in
 * this process and be persisted to one JSON file. That removes the per-cycle
 * Upstash command spend (free tier: 500k commands/month) without changing any
 * of the pipeline's semantics: every operation here is synchronous on an
 * in-memory map, which gives the same atomicity `LPOP` gives on Redis.
 *
 * Opt-in via `SYNTH_LOCAL_STORE=1`. Production keeps using Redis.
 */
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getRedisClient } from "@/lib/redis";

/**
 * The subset of the Upstash client the enrichment path calls. Declared
 * structurally so both a real `Redis` instance and this store satisfy it.
 */
export interface SynthStore {
  get<T = unknown>(key: string): Promise<T | null>;
  set(
    key: string,
    value: unknown,
    options?: { nx?: boolean; px?: number; ex?: number },
  ): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  pexpire(key: string, milliseconds: number): Promise<unknown>;
  lpush(key: string, ...values: string[]): Promise<unknown>;
  rpush(key: string, ...values: string[]): Promise<unknown>;
  lpop(key: string): Promise<string | null>;
  llen(key: string): Promise<number>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
}

/** `v` is the JSON-encoded scalar or the raw list; `e` is an absolute expiry. */
interface Entry {
  v: string | string[];
  e?: number;
}

interface SerializedState {
  version: 1;
  entries: Record<string, Entry>;
}

export interface LocalStore extends SynthStore {
  /** Writes the current state now instead of waiting for the debounce. */
  flush(): Promise<void>;
}

const DEFAULT_FLUSH_DELAY_MS = 1000;

function readState(path: string): Map<string, Entry> {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as SerializedState;
    if (parsed.version !== 1 || !parsed.entries) return new Map();
    const now = Date.now();
    const entries = new Map<string, Entry>();
    for (const [key, entry] of Object.entries(parsed.entries)) {
      if (entry.e !== undefined && entry.e <= now) continue;
      entries.set(key, entry);
    }
    return entries;
  } catch {
    // Missing or corrupt file: start empty. Every value is a cursor, a lease or
    // a retry hint, so losing it costs a repeated fetch, never data.
    return new Map();
  }
}

/**
 * Redis `LTRIM` range: negative indexes count from the end, `stop` is
 * inclusive, and an out-of-range stop clamps to the last element.
 */
function trimRange(length: number, start: number, stop: number): [number, number] {
  const from = start < 0 ? Math.max(length + start, 0) : start;
  const to = stop < 0 ? length + stop : Math.min(stop, length - 1);
  return [from, to];
}

/**
 * Creates a store persisting to `path`. Exported as a factory so the unit tier
 * can point it at a temp file instead of the project root.
 */
export function createLocalStore(options: {
  path: string;
  flushDelayMs?: number;
}): LocalStore {
  const { path } = options;
  const flushDelayMs = options.flushDelayMs ?? DEFAULT_FLUSH_DELAY_MS;
  const state = readState(path);
  let dirty = false;
  let flushTimer: NodeJS.Timeout | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  function serialize(): string {
    const now = Date.now();
    const entries: Record<string, Entry> = {};
    for (const [key, entry] of state) {
      if (entry.e !== undefined && entry.e <= now) {
        state.delete(key);
        continue;
      }
      entries[key] = entry;
    }
    return JSON.stringify({ version: 1, entries } satisfies SerializedState);
  }

  async function writeNow(): Promise<void> {
    const payload = serialize();
    const tmp = `${path}.tmp`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(tmp, payload, "utf8");
    await rename(tmp, path);
  }

  function persist(): void {
    dirty = true;
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (!dirty) return;
      dirty = false;
      writeChain = writeChain.then(writeNow).catch(() => {
        // Persistence is a restart optimisation, not a correctness requirement.
      });
    }, flushDelayMs);
    flushTimer.unref?.();
  }

  /** Reads a live entry, dropping it first when its TTL has lapsed. */
  function liveEntry(key: string): Entry | null {
    const entry = state.get(key);
    if (!entry) return null;
    if (entry.e !== undefined && entry.e <= Date.now()) {
      state.delete(key);
      persist();
      return null;
    }
    return entry;
  }

  function scalar(entry: Entry | null): string | null {
    return entry && typeof entry.v === "string" ? entry.v : null;
  }

  function list(entry: Entry | null): string[] {
    return entry && Array.isArray(entry.v) ? entry.v : [];
  }

  return {
    async get<T>(key: string): Promise<T | null> {
      const raw = scalar(liveEntry(key));
      return raw === null ? null : (JSON.parse(raw) as T);
    },

    async set(key, value, opts) {
      if (opts?.nx && liveEntry(key)) return null;
      const ttlMs =
        opts?.px ?? (opts?.ex !== undefined ? opts.ex * 1000 : undefined);
      const entry: Entry = { v: JSON.stringify(value) };
      if (ttlMs !== undefined) entry.e = Date.now() + ttlMs;
      state.set(key, entry);
      persist();
      return "OK";
    },

    async del(...keys) {
      let removed = 0;
      for (const key of keys) if (state.delete(key)) removed++;
      if (removed > 0) persist();
      return removed;
    },

    async incr(key) {
      const entry = liveEntry(key);
      const current = Number(scalar(entry) ?? 0);
      const next = (Number.isFinite(current) ? current : 0) + 1;
      // Redis INCR keeps the existing TTL.
      state.set(key, {
        v: JSON.stringify(next),
        ...(entry?.e !== undefined ? { e: entry.e } : {}),
      });
      persist();
      return next;
    },

    async expire(key, seconds) {
      const entry = liveEntry(key);
      if (!entry) return 0;
      entry.e = Date.now() + seconds * 1000;
      persist();
      return 1;
    },

    async pexpire(key, milliseconds) {
      const entry = liveEntry(key);
      if (!entry) return 0;
      entry.e = Date.now() + milliseconds;
      persist();
      return 1;
    },

    async lpush(key, ...values) {
      const entry = liveEntry(key);
      const items = list(entry);
      // LPUSH a b c produces [c, b, a]: each element is prepended in turn.
      items.unshift(...values.toReversed());
      state.set(key, { v: items, ...(entry?.e !== undefined ? { e: entry.e } : {}) });
      persist();
      return items.length;
    },

    async rpush(key, ...values) {
      const entry = liveEntry(key);
      const items = list(entry);
      items.push(...values);
      state.set(key, { v: items, ...(entry?.e !== undefined ? { e: entry.e } : {}) });
      persist();
      return items.length;
    },

    async lpop(key) {
      const entry = liveEntry(key);
      const items = list(entry);
      if (items.length === 0) return null;
      const value = items.shift() ?? null;
      if (items.length === 0) state.delete(key);
      else state.set(key, { v: items, ...(entry?.e !== undefined ? { e: entry.e } : {}) });
      persist();
      return value;
    },

    async llen(key) {
      return list(liveEntry(key)).length;
    },

    async ltrim(key, start, stop) {
      const entry = liveEntry(key);
      const items = list(entry);
      if (items.length === 0) return "OK";
      const [from, to] = trimRange(items.length, start, stop);
      const kept = from > to ? [] : items.slice(from, to + 1);
      if (kept.length === 0) state.delete(key);
      else state.set(key, { v: kept, ...(entry?.e !== undefined ? { e: entry.e } : {}) });
      persist();
      return "OK";
    },

    async flush() {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (dirty) {
        dirty = false;
        writeChain = writeChain.then(writeNow);
      }
      await writeChain;
    },
  };
}

const globalForSynthStore = globalThis as unknown as {
  synthLocalStore?: LocalStore;
};

/**
 * The store the enrichment cron should use: the local file when
 * `SYNTH_LOCAL_STORE=1`, otherwise the shared Upstash client.
 */
export function getEnrichmentStore(): SynthStore | null {
  if (process.env.SYNTH_LOCAL_STORE !== "1") {
    return getRedisClient();
  }
  globalForSynthStore.synthLocalStore ??= createLocalStore({
    path:
      process.env.SYNTH_LOCAL_STORE_PATH?.trim() ||
      join(process.cwd(), ".synth-store.json"),
  });
  return globalForSynthStore.synthLocalStore;
}
