import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import { checkRateLimit, getRequestIpKey } from "@/lib/rate-limit";

/**
 * Liveness probe for Coolify / Docker healthchecks.
 *
 * The default response is deliberately static: no auth, no database, no
 * cookies, no rendering. A probe runs every 15 s forever, and a probe that
 * depends on Postgres reports "unhealthy" during exactly the slow-database
 * incident it is supposed to help diagnose — which would then also fail the
 * deploy gate. `/api/health` answers "is this Node process scheduling work
 * again?", and nothing else.
 *
 * `?deep=1` opts into a `SELECT 1` for a human (or a one-off script) who does
 * want to know whether the database is reachable from this process. It is not
 * for the healthcheck.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A cached "ok" would answer for a process that is no longer serving.
const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  const deep = new URL(request.url).searchParams.get("deep") === "1";

  if (!deep) {
    return new NextResponse("ok", { status: 200, headers: NO_STORE });
  }

  const rateLimit = await checkRateLimit({
    namespace: "health:deep",
    key: getRequestIpKey(request.headers),
    limit: 10,
    window: "1 m",
    onDegraded: "open",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many health probe requests" },
      { status: 429, headers: NO_STORE },
    );
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, db: "up" }, { headers: NO_STORE });
  } catch {
    // No error detail: this endpoint is unauthenticated.
    return NextResponse.json(
      { ok: false, db: "down" },
      { status: 503, headers: NO_STORE },
    );
  }
}
