import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createLocalStore,
  getEnrichmentStore,
  type LocalStore,
} from "@/lib/synth/local-store";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("createLocalStore", () => {
  let dir: string;
  let path: string;
  let store: LocalStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "synth-local-store-"));
    path = join(dir, "store.json");
    store = createLocalStore({ path, flushDelayMs: 1 });
  });

  afterEach(async () => {
    await store.flush();
    rmSync(dir, { recursive: true, force: true });
  });

  it("round-trips scalars the way Upstash JSON does", async () => {
    await store.set("synth:seo-enrich:cursor", 50);
    expect(await store.get("synth:seo-enrich:cursor")).toBe(50);

    await store.set("synth:seo-enrich:mode", "recent_2020");
    expect(await store.get("synth:seo-enrich:mode")).toBe("recent_2020");

    expect(await store.get("missing")).toBeNull();
  });

  it("honours nx and keeps the first owner", async () => {
    expect(await store.set("lock", "a", { nx: true, px: 60_000 })).toBe("OK");
    expect(await store.set("lock", "b", { nx: true, px: 60_000 })).toBeNull();
    expect(await store.get("lock")).toBe("a");
  });

  it("expires keys and incr keeps the TTL", async () => {
    await store.set("host", 1, { px: 10 });
    expect(await store.incr("host")).toBe(2);
    expect(await store.get("host")).toBe(2);
    await sleep(15);
    expect(await store.get("host")).toBeNull();
  });

  it("matches Redis list ordering and trimming", async () => {
    await store.rpush("pool", "a", "b");
    await store.lpush("pool", "c", "d");
    // LPUSH c d -> [d, c, a, b]
    expect(await store.llen("pool")).toBe(4);
    expect(await store.lpop("pool")).toBe("d");
    expect(await store.lpop("pool")).toBe("c");

    await store.ltrim("pool", -1, -1);
    expect(await store.llen("pool")).toBe(1);
    expect(await store.lpop("pool")).toBe("b");
    expect(await store.lpop("pool")).toBeNull();
  });

  it("persists state across instances", async () => {
    await store.set("synth:seo-enrich:cursor", 120);
    await store.rpush("synth:seo-enrich:pool", "one", "two");
    await store.flush();

    const reopened = createLocalStore({ path, flushDelayMs: 1 });
    expect(await reopened.get("synth:seo-enrich:cursor")).toBe(120);
    expect(await reopened.llen("synth:seo-enrich:pool")).toBe(2);
    expect(await reopened.lpop("synth:seo-enrich:pool")).toBe("one");
    await reopened.flush();
  });

  it("drops expired entries when reloading from disk", async () => {
    await store.set("short", "lived", { px: 5 });
    await store.flush();
    await sleep(10);

    const reopened = createLocalStore({ path, flushDelayMs: 1 });
    expect(await reopened.get("short")).toBeNull();
    await reopened.flush();
  });
});

describe("getEnrichmentStore", () => {
  const original = {
    flag: process.env.SYNTH_LOCAL_STORE,
    path: process.env.SYNTH_LOCAL_STORE_PATH,
  };
  let dir: string | null = null;

  afterEach(() => {
    if (original.flag === undefined) delete process.env.SYNTH_LOCAL_STORE;
    else process.env.SYNTH_LOCAL_STORE = original.flag;
    if (original.path === undefined) delete process.env.SYNTH_LOCAL_STORE_PATH;
    else process.env.SYNTH_LOCAL_STORE_PATH = original.path;
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it("returns the file-backed store when SYNTH_LOCAL_STORE=1", async () => {
    dir = mkdtempSync(join(tmpdir(), "synth-local-store-env-"));
    process.env.SYNTH_LOCAL_STORE = "1";
    process.env.SYNTH_LOCAL_STORE_PATH = join(dir, "store.json");

    const store = getEnrichmentStore();
    expect(store).not.toBeNull();
    await store!.set("k", 7);
    expect(await store!.get("k")).toBe(7);
  });
});
