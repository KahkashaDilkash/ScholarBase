import { reportError } from "@/lib/report-error";

import { NextRequest, NextResponse } from "next/server";

import { verifyCronSecret } from "@/lib/cron";
import { runOpenAlexJournalImport } from "@/lib/openalex/import-journals";

export const runtime = "nodejs";
export const revalidate = 0;

function parseLimit(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Imports one bounded, resumable OpenAlex source page. Coolify calls this
 * route on a schedule; the embedding worker remains a separate scheduled job.
 */
export async function GET(request: NextRequest) {
  if (!(await verifyCronSecret())) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  try {
    const result = await runOpenAlexJournalImport({
      limit: parseLimit(request.nextUrl.searchParams.get("limit")),
    });

    if (!result.success) {
      if (result.reason === "locked") {
        // The previous tick is still importing; skipping is the design.
        return NextResponse.json(
          { success: true, skipped: "locked" },
          { status: 202 },
        );
      }
      return NextResponse.json(
        { success: false, error: "Importer lock unavailable" },
        { status: 503 },
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    reportError("[cron/import-openalex-journals]", error);
    return NextResponse.json(
      { success: false, error: "OpenAlex journal import failed" },
      { status: 500 },
    );
  }
}
