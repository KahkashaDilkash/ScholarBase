/**
 * Lazy local ONNX MiniLM loader for the embedding worker.
 *
 * `next build` must not download or initialise a model: the import of
 * `@huggingface/transformers` is dynamic and only happens on the first cron
 * invocation. A failed download clears the cached promise so the next run
 * retries instead of pinning the process to a rejected promise.
 *
 * The model files live under `EMBEDDING_CACHE_DIR` (default: a directory in the
 * OS temp dir). In Docker, point that env var at a writable persistent volume
 * so a redeploy does not re-download the model. See
 * `docs/semantic-embeddings.md`.
 */
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { EMBEDDING_DIMENSIONS } from "./vector";

const MODEL_ID = "Xenova/all-MiniLM-L6-v2";

/**
 * MiniLM truncates at 256 tokens. Capping the character count first keeps CPU
 * and memory predictable for a pathological post/abstract; the tokenizer would
 * discard the tail anyway.
 */
const MAX_TEXT_CHARACTERS = 2_000;

/**
 * Inference sub-batch cap. The worker may claim up to 100 jobs (and a JOURNAL
 * job expands to several chunks), but passing all inputs to one ONNX call makes
 * the attention tensors scale with the largest batch shape the process has
 * ever seen. Bounding each call keeps peak memory predictable on the 2 OCPU /
 * 11 GB host. Order is preserved by concatenating sub-batch results.
 */
export const EMBEDDING_INFERENCE_BATCH_SIZE = 16;

async function loadExtractor() {
  const { env, pipeline } = await import("@huggingface/transformers");

  const cacheDir =
    process.env.EMBEDDING_CACHE_DIR?.trim() ||
    path.join(tmpdir(), "scholarbase-embedding-cache");

  await mkdir(cacheDir, { recursive: true });

  env.cacheDir = cacheDir;
  env.allowLocalModels = false;
  env.allowRemoteModels = true;

  const load = () =>
    pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
      device: "cpu",
      // ONNX Runtime's CPU memory arena retains buffers sized for the largest
      // shape seen. Batches have variable sequence lengths, so arenas grow
      // across cron runs and OOM the single Node process. Returning buffers to
      // malloc after each call keeps RSS flat (measured ~350 MB vs ~800 MB for
      // repeated 100-input batches) without changing inference output.
      session_options: { enableCpuMemArena: false },
    });

  try {
    return await load();
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }

    await rm(cacheDir, { recursive: true, force: true });
    await mkdir(cacheDir, { recursive: true });
    console.warn(
      "[semantic-embeddings] Invalid cached model asset; clearing the embedding cache and retrying the download.",
      { model: MODEL_ID },
    );
    return load();
  }
}

type Extractor = Awaited<ReturnType<typeof loadExtractor>>;

let extractorPromise: Promise<Extractor> | null = null;

async function getExtractor(): Promise<Extractor> {
  if (extractorPromise) {
    return extractorPromise;
  }

  const pending = loadExtractor();
  extractorPromise = pending;

  pending.catch(() => {
    if (extractorPromise === pending) {
      extractorPromise = null;
    }
  });

  return pending;
}

/**
 * Embeds texts in bounded inference sub-batches and returns one 384-float
 * array per input, in input order. Callers may hand over an expanded batch
 * (up to the worker's limit, including JOURNAL chunks); this function owns the
 * per-call cap so no caller can accidentally allocate one huge ONNX batch.
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const extractor = await getExtractor();
  const rows: number[][] = [];

  for (
    let start = 0;
    start < texts.length;
    start += EMBEDDING_INFERENCE_BATCH_SIZE
  ) {
    const batch = texts.slice(start, start + EMBEDDING_INFERENCE_BATCH_SIZE);
    const output = await extractor(
      batch.map((text) => text.slice(0, MAX_TEXT_CHARACTERS)),
      { pooling: "mean", normalize: true },
    );

    let batchRows: number[][];
    try {
      batchRows = output.tolist();
    } finally {
      // Release the native tensor as soon as the JS rows are copied, so the
      // peak covers one sub-batch instead of the whole worker run.
      if (typeof output?.dispose === "function") {
        output.dispose();
      }
    }

    if (batchRows.length !== batch.length) {
      throw new Error(
        `Embedding model returned ${batchRows.length} vectors for ${batch.length} inputs.`,
      );
    }

    for (const row of batchRows) {
      if (!Array.isArray(row) || row.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Embedding model returned a vector with ${Array.isArray(row) ? row.length : "unknown"} dimensions; expected ${EMBEDDING_DIMENSIONS}.`,
        );
      }
    }

    rows.push(...batchRows);
  }

  return rows;
}
