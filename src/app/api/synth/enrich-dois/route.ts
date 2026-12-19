import { getApiActiveUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { enrichCandidatesByDoi } from "@/lib/synth/openalex";

export const runtime = "nodejs";

const enrichDoisSchema = z.object({
  dois: z.array(z.string().trim().min(3).max(128)).min(1).max(200),
});

export async function POST(request: Request) {
  const auth = await getApiActiveUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { user } = auth;

  const limit = await checkRateLimit({
    namespace: "synth:enrich-dois",
    key: user.id,
    limit: 20,
    window: "5 m",
    onDegraded: "closed",
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: limit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR },
      { status: limit.degraded ? 503 : 429 },
    );
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = enrichDoisSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid DOI batch." }, { status: 400 });
  }

  const map = await enrichCandidatesByDoi(parsed.data.dois);
  return NextResponse.json({
    enriched: Object.fromEntries(map.entries()),
  });
}
