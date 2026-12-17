import { getCurrentUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { z } from "zod";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { countActiveFilters, parseFilterParams } from "@/lib/list-filters/parse";
import {
  checkRateLimit,
  getRequestIpKey,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { searchOpenAlexPapers } from "@/lib/synth/openalex";

export const runtime = "nodejs";

const searchQuerySchema = z.object({
  q: z.string().trim().max(400).default(""),
  yearFrom: z.coerce.number().int().min(1900).max(2100).optional(),
  yearTo: z.coerce.number().int().min(1900).max(2100).optional(),
  oaPdf: z.enum(["true", "false"]).optional(),
  journalId: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
  perPage: z.coerce.number().int().min(10).max(100).default(25),
});

export async function GET(request: Request) {
  const user = await getCurrentUser();

  const rateKey = user?.id ?? getRequestIpKey(request.headers);
  const limit = await checkRateLimit({
    namespace: "synth:search",
    key: rateKey,
    limit: user ? 45 : 20,
    window: "1 m",
    onDegraded: "open",
  });

  if (!limit.allowed) {
    return NextResponse.json(
      { error: limit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR },
      { status: limit.degraded ? 503 : 429 },
    );
  }

  const url = new URL(request.url);
  const parsed = searchQuerySchema.safeParse({
    q: url.searchParams.get("q") ?? "",
    yearFrom: url.searchParams.get("yearFrom") || undefined,
    yearTo: url.searchParams.get("yearTo") || undefined,
    oaPdf: url.searchParams.get("oaPdf") || undefined,
    journalId: url.searchParams.get("journalId") || undefined,
    page: url.searchParams.get("page") || 1,
    perPage: url.searchParams.get("perPage") || 25,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid search parameters." },
      { status: 400 },
    );
  }

  const journalFilters = parseFilterParams(JOURNAL_FILTER_SPEC, url.searchParams);
  const activeFilterCount = countActiveFilters(journalFilters);
  const { q, yearFrom, yearTo, oaPdf, journalId, page, perPage } = parsed.data;

  if (!q && !journalId && activeFilterCount === 0) {
    return NextResponse.json(
      { error: "Enter search keywords or select a journal quality filter." },
      { status: 400 },
    );
  }

  try {
    const data = await searchOpenAlexPapers(q, {
      journalFilters,
      yearFrom,
      yearTo,
      openAccessOnly: oaPdf === "true",
      journalIds: journalId ? [journalId] : undefined,
      page,
      perPage,
    });

    return NextResponse.json(data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "OpenAlex search failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
