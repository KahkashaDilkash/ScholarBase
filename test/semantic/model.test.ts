import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {
    cacheDir: "",
    allowLocalModels: true,
    allowRemoteModels: true,
  },
  pipeline: vi.fn(),
}));

vi.mock("@huggingface/transformers", () => mocks);

describe("semantic embedding model cache", () => {
  let cacheDir: string;
  const previousCacheDir = process.env.EMBEDDING_CACHE_DIR;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.resetModules();
    cacheDir = await mkdtemp(path.join(tmpdir(), "scholarbase-model-test-"));
    process.env.EMBEDDING_CACHE_DIR = cacheDir;
  });

  afterEach(async () => {
    await rm(cacheDir, { recursive: true, force: true });
    if (previousCacheDir === undefined) {
      delete process.env.EMBEDDING_CACHE_DIR;
    } else {
      process.env.EMBEDDING_CACHE_DIR = previousCacheDir;
    }
  });

  it("clears a corrupt cache and retries model initialization once", async () => {
    const corruptAsset = path.join(cacheDir, "corrupt-model-asset");
    await mkdir(cacheDir, { recursive: true });
    await writeFile(corruptAsset, "invalid cached data");

    const vector = Array.from({ length: 384 }, () => 1);
    const extractor = vi.fn().mockResolvedValue({ tolist: () => [vector] });
    mocks.pipeline
      .mockRejectedValueOnce(new SyntaxError("Invalid cached config"))
      .mockResolvedValueOnce(extractor);

    const { embedTexts } = await import("@/lib/semantic/model");
    await expect(embedTexts(["abstract"])).resolves.toEqual([vector]);

    expect(mocks.pipeline).toHaveBeenCalledTimes(2);
    expect(mocks.pipeline).toHaveBeenLastCalledWith(
      "feature-extraction",
      "Xenova/all-MiniLM-L6-v2",
      {
        dtype: "q8",
        device: "cpu",
        session_options: { enableCpuMemArena: false },
      },
    );
    await expect(readFile(corruptAsset)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("splits large batches into bounded inference calls and disposes tensors", async () => {
    const calls: string[][] = [];
    const disposedBatchSizes: number[] = [];
    const extractor = vi.fn(async (batch: string[]) => {
      calls.push(batch);
      return {
        tolist: () =>
          batch.map((text) => [
            Number(text.slice("text-".length)),
            ...Array.from({ length: 383 }, () => 0),
          ]),
        dispose: () => {
          disposedBatchSizes.push(batch.length);
        },
      };
    });
    mocks.pipeline.mockResolvedValueOnce(extractor);

    const { embedTexts, EMBEDDING_INFERENCE_BATCH_SIZE } = await import(
      "@/lib/semantic/model"
    );
    expect(EMBEDDING_INFERENCE_BATCH_SIZE).toBe(16);

    const texts = Array.from({ length: 35 }, (_, index) => `text-${index}`);
    const rows = await embedTexts(texts);

    expect(calls.map((batch) => batch.length)).toEqual([16, 16, 3]);
    expect(calls.flat()).toEqual(texts);
    expect(disposedBatchSizes).toEqual([16, 16, 3]);
    expect(rows).toHaveLength(texts.length);
    expect(rows.every((row) => row.length === 384)).toBe(true);
    expect(rows.map((row) => row[0])).toEqual(
      Array.from({ length: 35 }, (_, index) => index),
    );
  });
});
