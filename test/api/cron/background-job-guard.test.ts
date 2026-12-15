import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  runSynthSeoEnrichment: vi.fn(),
  runEmbeddingWorker: vi.fn(),
}));

vi.mock("@/lib/cron", () => ({
  verifyCronSecret: async () => true,
}));

vi.mock("@/lib/synth/seo-enrichment", () => ({
  runSynthSeoEnrichment: mocks.runSynthSeoEnrichment,
}));

vi.mock("@/lib/semantic/worker", () => ({
  runEmbeddingWorker: mocks.runEmbeddingWorker,
}));

import { GET as enrichGet } from "@/app/api/cron/enrich-synth-papers/route";
import { GET as embedGet } from "@/app/api/cron/embed-content/route";
import { currentHeavyJob, tryAcquireHeavyJob } from "@/lib/background-jobs";

const ENRICH_URL = "https://scholarbase.app/api/cron/enrich-synth-papers";
const EMBED_URL = "https://scholarbase.app/api/cron/embed-content";

describe("heavy-job guard on the background cron routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runSynthSeoEnrichment.mockResolvedValue({
      success: true,
      processed: 1,
      promotedIndexable: 1,
      enrichedNoindex: 0,
    });
    mocks.runEmbeddingWorker.mockResolvedValue({
      claimed: 1,
      processed: 1,
      failed: 0,
      skipped: 0,
    });
  });

  it("refuses PDF parsing and embedding while another heavy job holds the queue", async () => {
    const release = tryAcquireHeavyJob("import-openalex-journals");

    const enrichRes = await enrichGet(new NextRequest(ENRICH_URL));
    const embedRes = await embedGet(new NextRequest(EMBED_URL));

    // 202, not 409: a deferred tick is the designed behaviour, and Coolify
    // paints every non-2xx run as "Failed".
    expect(enrichRes.status).toBe(202);
    expect(embedRes.status).toBe(202);
    expect(await enrichRes.json()).toMatchObject({
      success: true,
      skipped: "busy",
      running: "import-openalex-journals",
    });
    expect(mocks.runSynthSeoEnrichment).not.toHaveBeenCalled();
    expect(mocks.runEmbeddingWorker).not.toHaveBeenCalled();

    release?.();
  });

  it("runs and releases the queue afterwards", async () => {
    const enrichRes = await enrichGet(new NextRequest(ENRICH_URL));

    expect(enrichRes.status).toBe(200);
    expect(mocks.runSynthSeoEnrichment).toHaveBeenCalledWith({ limit: undefined });
    expect(currentHeavyJob()).toBeNull();

    const embedRes = await embedGet(new NextRequest(`${EMBED_URL}?limit=5`));

    expect(embedRes.status).toBe(200);
    expect(mocks.runEmbeddingWorker).toHaveBeenCalledWith({ limit: 5 });
    expect(currentHeavyJob()).toBeNull();
  });

  it("releases the queue when a run fails, so the next tick is not blocked", async () => {
    mocks.runEmbeddingWorker.mockRejectedValue(new Error("ONNX crashed"));

    const embedRes = await embedGet(new NextRequest(EMBED_URL));

    expect(embedRes.status).toBe(500);
    expect(currentHeavyJob()).toBeNull();
  });
});
