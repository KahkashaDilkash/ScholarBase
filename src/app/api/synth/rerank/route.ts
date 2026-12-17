import { getCurrentUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/db";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { rerankProjectQueue } from "@/lib/synth/rerank";

export const runtime = "nodejs";

const rerankSchema = z.object({
  projectId: z.string().trim().min(1).max(64),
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
    namespace: "synth:rerank",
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
  const parsed = rerankSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid project ID." }, { status: 400 });
  }

  try {
    const result = await rerankProjectQueue({
      projectId: parsed.data.projectId,
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Semantic re-ranking failed.";
    return NextResponse.json({ error: message }, { status: 403 });
  }
}
