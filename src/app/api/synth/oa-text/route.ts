import { getCurrentUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/db";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { extractOaPdfInMemory } from "@/lib/synth/oa-resolver";

export const runtime = "nodejs";

const oaSchema = z.object({
  url: z.string().trim().url().max(1024),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { isFrozen: true, isDeleted: true },
  });
  if (dbUser?.isDeleted || dbUser?.isFrozen) {
    return NextResponse.json({ error: "Account restricted." }, { status: 403 });
  }

  const limit = await checkRateLimit({
    namespace: "synth:oa-text",
    key: user.id,
    limit: 15,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: limit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR },
      { status: limit.degraded ? 503 : 429 },
    );
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = oaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid Open Access URL." }, { status: 400 });
  }

  try {
    const result = await extractOaPdfInMemory(parsed.data.url);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse Open Access PDF.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
