import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/db";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { assertProjectRole, createSynthSlug } from "@/lib/synth/access";
import {
  MAX_SYNTH_GEMINI_KEY,
  MAX_SYNTH_PAPER_TEXT,
} from "@/lib/synth/constants";
import {
  extractGroundedMatrixCells,
  getUtcDateKey,
  resolveGeminiApiKey,
} from "@/lib/synth/extractor";
import {
  hasRankedJournalQuality,
  mergeStructuredSummaries,
} from "@/lib/synth/paper-seo";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";

const extractRequestSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperId: z.string().trim().min(1),
  sourceText: z.string().trim().min(20).max(MAX_SYNTH_PAPER_TEXT + 15_000),
  sourceBasis: z.enum(["OA_URL", "LOCAL_BROWSER_PDF", "ABSTRACT_ONLY"]),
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
    namespace: "synth:extract",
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
  const parsed = extractRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid extraction payload." },
      { status: 400 },
    );
  }

  const { projectId, reviewPaperId, sourceText, sourceBasis, byokKey } =
    parsed.data;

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
  const existingUsage = await prisma.synthUsage.findUnique({
    where: { userId_dateKey: { userId: user.id, dateKey } },
    select: { extractionsCount: true },
  });

  const [reviewPaper, columns] = await Promise.all([
    prisma.reviewPaper.findFirst({
      where: { id: reviewPaperId, projectId },
      include: {
        work: {
          include: {
            journal: {
              select: {
                abdcRanking: true,
                sjrQuartile: true,
                jcrQuartile: true,
                scopusQuartile: true,
                scopusIndexStatus: true,
                wosIndex: true,
              },
            },
          },
        },
      },
    }),
    prisma.extractionColumn.findMany({
      where: { projectId },
      orderBy: { sortOrder: "asc" },
    }),
  ]);

  if (!reviewPaper) {
    return NextResponse.json({ error: "Paper not found in project." }, { status: 404 });
  }
  if (columns.length === 0) {
    return NextResponse.json(
      { error: "Add at least one extraction column first." },
      { status: 400 },
    );
  }

  try {
    const extracted = await extractGroundedMatrixCells({
      title: reviewPaper.work.title,
      sourceText,
      sourceBasis,
      columns: columns.map((c) => ({
        key: c.key,
        label: c.label,
        promptInstruction: c.promptInstruction,
        dataType: c.dataType,
      })),
      apiKey: apiKeyInfo.apiKey,
    });

    const columnByKey = new Map(columns.map((c) => [c.key, c.id]));
    const summarySnapshot = extracted.reduce<
      Record<string, { value: string; verbatimQuote: string | null; isQuoteVerified: boolean }>
    >((acc, cell) => {
      acc[cell.columnKey] = {
        value: cell.value,
        verbatimQuote: cell.verbatimQuote,
        isQuoteVerified: cell.isQuoteVerified,
      };
      return acc;
    }, {});

    const updatedUsage = await prisma.$transaction(async (tx) => {
      for (const cell of extracted) {
        const columnId = columnByKey.get(cell.columnKey);
        if (!columnId) continue;
        await tx.extractionCell.upsert({
          where: {
            reviewPaperId_columnId: {
              reviewPaperId,
              columnId,
            },
          },
          create: {
            reviewPaperId,
            columnId,
            value: cell.value,
            verbatimQuote: cell.verbatimQuote,
            sectionHint: cell.sectionHint,
            sourceBasis,
            isQuoteVerified: cell.isQuoteVerified,
            editedByUser: false,
          },
          update: {
            value: cell.value,
            verbatimQuote: cell.verbatimQuote,
            sectionHint: cell.sectionHint,
            sourceBasis,
            isQuoteVerified: cell.isQuoteVerified,
            editedByUser: false,
          },
        });
      }

      await tx.reviewPaper.update({
        where: { id: reviewPaperId },
        data: { fullTextSource: sourceBasis },
      });

      // Update canonical LiteratureWork summary only when enriched from full text
      // or if not yet enriched; keep `isIndexable` strictly conservative until
      // full-text verified and journal-tier badged.
      const hasVerifiedQuote = extracted.some((c) => c.isQuoteVerified);
      const hasQualityBadge =
        hasRankedJournalQuality(reviewPaper.work.journal) ||
        hasRankedJournalQuality({
          abdcRanking: reviewPaper.work.abdcSnapshot,
          scopusQuartile: reviewPaper.work.scopusSnapshot,
          wosIndex: reviewPaper.work.wosSnapshot,
        });
      const canPromoteIndexable =
        sourceBasis !== "ABSTRACT_ONLY" && hasVerifiedQuote && hasQualityBadge;
      const mergedSummary = mergeStructuredSummaries(
        reviewPaper.work.structuredSummary,
        summarySnapshot,
      );

      await tx.literatureWork.update({
        where: { id: reviewPaper.workId },
        data: {
          isEnriched: true,
          enrichedAt: new Date(),
          slug: reviewPaper.work.slug ?? createSynthSlug(reviewPaper.work.title),
          structuredSummary: mergedSummary,
          ...(canPromoteIndexable ? { isIndexable: true } : {}),
        },
      });

      if (!apiKeyInfo.isByok) {
        return tx.synthUsage.upsert({
          where: { userId_dateKey: { userId: user.id, dateKey } },
          create: { userId: user.id, dateKey, extractionsCount: 1 },
          update: { extractionsCount: { increment: 1 } },
          select: { extractionsCount: true, synthesesCount: true },
        });
      }
      return existingUsage ?? { extractionsCount: 0, synthesesCount: 0 };
    });

    const savedCells = await prisma.extractionCell.findMany({
      where: { reviewPaperId },
    });

    return NextResponse.json(
      {
        cells: savedCells,
        usage: {
          used: updatedUsage?.extractionsCount ?? 0,
          isByok: apiKeyInfo.isByok,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Extraction failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
