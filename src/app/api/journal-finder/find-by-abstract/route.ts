import { reportError } from "@/lib/report-error";

import { getCurrentUser } from "@/lib/auth";
import { NextResponse, type NextRequest } from "next/server";

import {
  JOURNAL_FINDER_MAX_ABSTRACT_CHARACTERS,
  JOURNAL_FINDER_MIN_ABSTRACT_CHARACTERS,
} from "@/constants/journal-finder";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  findJournalsForAbstract,
  JournalFinderEmbeddingError,
} from "@/lib/semantic/journal-finder";
import { stripHtmlTags } from "@/lib/html";

export const runtime = "nodejs";
export const revalidate = 0;

const RATE_LIMIT = 20;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return jsonResponse(
      { success: false, error: "Please sign in to use Journal Finder." },
      401,
    );
  }

  if (!request.headers.get("content-type")?.includes("application/json")) {
    return jsonResponse(
      { success: false, error: "Send the abstract as JSON." },
      415,
    );
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 30_000) {
    return jsonResponse(
      { success: false, error: "The request is too large." },
      413,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { success: false, error: "The request body must be valid JSON." },
      400,
    );
  }

  const abstract =
    typeof body === "object" &&
    body !== null &&
    "abstract" in body &&
    typeof body.abstract === "string"
      ? body.abstract.trim()
      : "";

  // Validated against the journal filter spec inside the matcher; unknown
  // keys and values are dropped there. Never a column name from the client.
  const filters =
    typeof body === "object" && body !== null && "filters" in body
      ? body.filters
      : undefined;

  if (
    abstract.length < JOURNAL_FINDER_MIN_ABSTRACT_CHARACTERS ||
    abstract.length > JOURNAL_FINDER_MAX_ABSTRACT_CHARACTERS
  ) {
    return jsonResponse(
      {
        success: false,
        error: `Enter an abstract between ${JOURNAL_FINDER_MIN_ABSTRACT_CHARACTERS} and ${JOURNAL_FINDER_MAX_ABSTRACT_CHARACTERS.toLocaleString()} characters.`,
      },
      400,
    );
  }

  const rateLimit = await checkRateLimit({
    namespace: "journal-finder",
    key: user.id,
    limit: RATE_LIMIT,
    window: "1 h",
    onDegraded: "closed",
  });
  if (!rateLimit.allowed) {
    return jsonResponse(
      {
        success: false,
        error: rateLimit.degraded
          ? "Journal matching is temporarily unavailable. Please try again shortly."
          : "You’ve reached the hourly search limit. Please try again later.",
      },
      rateLimit.degraded ? 503 : 429,
    );
  }

  try {
    const matches = await findJournalsForAbstract(abstract, filters);
    const results = matches.map((journal) => ({
      ...journal,
      about: journal.about
        ? stripHtmlTags(journal.about).slice(0, 1_000) || null
        : null,
    }));
    return jsonResponse({ success: true, results });
  } catch (error) {
    reportError("[api/journal-finder/find-by-abstract]", error);
    if (error instanceof JournalFinderEmbeddingError) {
      return jsonResponse(
        {
          success: false,
          error:
            "Journal matching is temporarily unavailable while its model loads. Please try again shortly.",
        },
        503,
      );
    }
    return jsonResponse(
      {
        success: false,
        error: "We couldn’t match this abstract right now. Please try again.",
      },
      500,
    );
  }
}
