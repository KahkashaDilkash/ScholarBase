import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/db";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { assertProjectRole } from "@/lib/synth/access";
import {
  MAX_SYNTH_GEMINI_KEY,
} from "@/lib/synth/constants";
import {
  getUtcDateKey,
  resolveGeminiApiKey,
  synthesizeAcrossPapers,
} from "@/lib/synth/extractor";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";

const synthesizeSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperIds: z.array(z.string().trim().min(1)).min(2).max(15),
  byokKey: z.string().trim().max(MAX_SYNTH_GEMINI_KEY).optional(),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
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
    namespace: "synth:synthesize",
    key: user.id,
    limit: 10,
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
  const parsed = synthesizeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Select between 2 and 15 papers to run synthesis." },
      { status: 400 },
    );
  }

  const { projectId, reviewPaperIds, byokKey } = parsed.data;
  try {
    await assertProjectRole(projectId, user.id, "REVIEWER");
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Forbidden" },
      { status: 403 },
    );
  }

  let apiKeyInfo: { apiKey: string; isByok: boolean };
  try {
    apiKeyInfo = resolveGeminiApiKey(byokKey);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Missing Gemini key" },
      { status: 400 },
    );
  }

  const dateKey = getUtcDateKey();

  const [project, papers] = await Promise.all([
    prisma.reviewProject.findUnique({
      where: { id: projectId },
      select: { researchQuestion: true },
    }),
    prisma.reviewPaper.findMany({
      where: { projectId, id: { in: reviewPaperIds } },
      include: {
        work: true,
        cells: { include: { column: true } },
      },
    }),
  ]);

  if (papers.length < 2) {
    return NextResponse.json(
      { error: "At least 2 valid papers are required for synthesis." },
      { status: 400 },
    );
  }

  try {
    const report = await synthesizeAcrossPapers({
      researchQuestion: project?.researchQuestion,
      apiKey: apiKeyInfo.apiKey,
      papers: papers.map((p) => {
        const authors = Array.isArray(p.work.authorsJson)
          ? (p.work.authorsJson as string[])
          : [];
        const firstAuthor = (authors[0] || "Author").split(/[\s,]+/).pop() || "Study";
        const citationLabel = `${firstAuthor}, ${p.work.publicationYear ?? "n.d."}`;
        const tierParts = [
          p.work.abdcSnapshot && p.work.abdcSnapshot !== "NONE"
            ? `ABDC ${p.work.abdcSnapshot === "A_STAR" ? "A*" : p.work.abdcSnapshot}`
            : null,
          p.work.scopusSnapshot && p.work.scopusSnapshot !== "NONE"
            ? `Scopus ${p.work.scopusSnapshot}`
            : null,
        ].filter(Boolean);

        return {
          paperId: p.id,
          citationLabel,
          title: p.work.title,
          journalTierLabel: tierParts.join(" · ") || null,
          abstract: p.work.abstract,
          cells: p.cells.map((c) => ({
            label: c.column.label,
            value: c.value,
            verbatimQuote: c.verbatimQuote,
          })),
        };
      }),
    });

    if (!apiKeyInfo.isByok) {
      await prisma.synthUsage.upsert({
        where: { userId_dateKey: { userId: user.id, dateKey } },
        create: { userId: user.id, dateKey, synthesesCount: 1 },
        update: { synthesesCount: { increment: 1 } },
      });
    }

    return NextResponse.json(
      {
        report,
        isByok: apiKeyInfo.isByok,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Synthesis generation failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
