import { reportError } from "@/lib/report-error";

import { NextRequest, NextResponse } from "next/server";

import { currentHeavyJob, tryAcquireHeavyJob } from "@/lib/background-jobs";
import { verifyCronSecret } from "@/lib/cron";
import { runEmbeddingWorker } from "@/lib/semantic/worker";

// The ONNX runtime is native Node code, and the model download must happen at
// runtime, never during `next build` or a prerender.
export const runtime = "nodejs";
export const revalidate = 0;

function parseLimit(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export async function GET(request: NextRequest) {
  if (!(await verifyCronSecret())) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  // ONNX inference occupies every core while it runs. Sharing the process with
  // a PDF walk (or another embedding batch) is what turns page requests into
  // Cloudflare 524s, so a busy guard defers this run to the next tick.
  const release = tryAcquireHeavyJob("embed-content");
  if (!release) {
    // Deferred, not failed: another heavy job owns the process this tick.
    return NextResponse.json(
      {
        success: true,
        skipped: "busy",
        running: currentHeavyJob() ?? "unknown",
      },
      { status: 202 },
    );
  }

  try {
    const startedAt = performance.now();
    const result = await runEmbeddingWorker({
      limit: parseLimit(request.nextUrl.searchParams.get("limit")),
    });

    // One greppable line per run. Without it, "the site stalled at 10:45" has
    // no way to say whether this job was running then or for how long: the
    // container is replaced on deploy, and `docker logs` dies with it.
    console.info("[cron/embed-content] run finished", {
      durationMs: Math.round(performance.now() - startedAt),
      ...result,
    });

    if (result.modelUnavailable) {
      reportError(
        "[cron/embed-content] embedding model unavailable:",
        result.modelUnavailable,
      );

      return NextResponse.json(
        {
          success: false,
          error: "Embedding model unavailable; jobs left queued",
          ...result,
        },
        { status: 503 },
      );
    }

    return NextResponse.json({ success: result.failed === 0, ...result });
  } catch (error) {
    reportError("[cron/embed-content]", error);
    return NextResponse.json(
      { success: false, error: "Embedding batch failed" },
      { status: 500 },
    );
  } finally {
    release();
  }
}
