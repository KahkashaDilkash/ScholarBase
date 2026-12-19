import { getApiActiveUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { fetchSnowballPapers } from "@/lib/synth/openalex";

export const runtime = "nodejs";

const snowballQuerySchema = z.object({
  openAlexId: z.string().trim().min(2).max(80),
  direction: z.enum(["backward", "forward"]),
  limit: z.coerce.number().int().min(5).max(50).default(30),
});

export async function GET(request: Request) {
  const auth = await getApiActiveUser("Please sign in to snowball citations.");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { user } = auth;

  const limit = await checkRateLimit({
    namespace: "synth:snowball",
    key: user.id,
    limit: 30,
    window: "1 m",
    onDegraded: "closed",
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: limit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR },
      { status: limit.degraded ? 503 : 429 },
    );
  }

  const url = new URL(request.url);
  const parsed = snowballQuerySchema.safeParse({
    openAlexId: url.searchParams.get("openAlexId"),
    direction: url.searchParams.get("direction"),
    limit: url.searchParams.get("limit") || 30,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid snowball parameters." },
      { status: 400 },
    );
  }

  try {
    const results = await fetchSnowballPapers(parsed.data);
    return NextResponse.json({ results });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Citation snowballing failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
