import { reportError } from "@/lib/report-error";

import { NextRequest, NextResponse } from "next/server";
import { currentHeavyJob, tryAcquireHeavyJob } from "@/lib/background-jobs";
import { verifyCronSecret } from "@/lib/cron";
import { runSynthSeoEnrichment } from "@/lib/synth/seo-enrichment";

export const runtime = "nodejs";
export const revalidate = 0;

function parseNumber(value: string | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(request: NextRequest) {
  if (!(await verifyCronSecret())) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  const limit = parseNumber(request.nextUrl.searchParams.get("limit"));
  // Worker slot, not data: it only partitions the Redis leases and the
  // process-wide heavy-job guard.
  const shardRaw = parseNumber(request.nextUrl.searchParams.get("shard"));
  const shard =
    shardRaw === undefined ? undefined : Math.abs(Math.trunc(shardRaw));

  // PDF download + PDF.js parsing pegs the shared web process; never run it
  // alongside another heavy job. The schedule retries on the next tick.
  const release = tryAcquireHeavyJob("enrich-synth-papers", shard);
  if (!release) {
    // Not a failure: another heavy job is already using the process, and the
    // next tick picks up the same cursor. 202 keeps the Coolify dashboard green
    // instead of reporting every skipped minute as an error.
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
    const result = await runSynthSeoEnrichment({ limit, shard });

    // One greppable line per run: this job does PDF.js parsing inside the web
    // process, so its duration is the first thing to check after a 524.
    console.info("[cron/enrich-synth-papers] run finished", {
      durationMs: Math.round(performance.now() - startedAt),
      ...result,
    });

    if (!result.success) {
      // A held lease means an earlier run is still working through the queue.
      if (result.reason === "locked") {
        return NextResponse.json(
          { success: true, skipped: "locked" },
          { status: 202 },
        );
      }
      return NextResponse.json(
        { success: false, error: result.reason },
        { status: 503 },
      );
    }

    return NextResponse.json(result);
  } catch (err) {
    reportError("[cron/enrich-synth-papers]", err);
    return NextResponse.json({ success: false, error: "Scholar Synth enrichment cron failed" }, { status: 500 });
  } finally {
    release();
  }
}
