import { getApiActiveUser } from "@/lib/auth";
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
import { releaseSharedExtraction, reserveSharedExtraction } from "@/lib/synth/usage";
import {
  extractGroundedMatrixCells,
  getUtcDateKey,
  resolveGeminiApiKey,
} from "@/lib/synth/extractor";
import { isRetryableAiError, pickAiApiKey } from "@/lib/ai-keys";
import {
  hasRankedJournalQuality,
  mergeStructuredSummaries,
} from "@/lib/synth/paper-seo";

export const runtime = "nodejs";
export const maxDuration = 60;

const extractRequestSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperId: z.string().trim().min(1),
  sourceText: z.string().trim().min(20).max(MAX_SYNTH_PAPER_TEXT + 15_000),
  sourceBasis: z.enum(["OA_URL", "LOCAL_BROWSER_PDF", "ABSTRACT_ONLY"]),
  byokKey: z.string().trim().max(MAX_SYNTH_GEMINI_KEY).optional(),
});

export async function POST(request: Request) {
  const auth = await getApiActiveUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { user } = auth;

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

  const hasSharedReservation = !apiKeyInfo.isByok;
  if (hasSharedReservation) {
    const reserved = await reserveSharedExtraction({
      userId: user.id,
      dateKey,
    });
    if (!reserved) {
      return NextResponse.json(
        { error: "Daily shared AI extraction limit reached. Use BYOK or try again tomorrow." },
        { status: 429 },
      );
    }
  }

  try {
    const extractionInput = {
      title: reviewPaper.work.title,
      sourceText,
      sourceBasis,
      columns: columns.map((c) => ({
        key: c.key,
        label: c.label,
        promptInstruction: c.promptInstruction,
        dataType: c.dataType,
      })),
    } as const;

    let provider: "gemini" | "groq" = "gemini";
    let extracted;
    try {
      extracted = await extractGroundedMatrixCells({
        ...extractionInput,
        apiKey: apiKeyInfo.apiKey,
        provider,
      });
    } catch (geminiError) {
      // A BYOK key must never fall through to ScholarBase's provider pool.
      // Shared-key requests may use Groq when Gemini is temporarily unavailable.
      const groqKey =
        !apiKeyInfo.isByok && isRetryableAiError(geminiError)
          ? pickAiApiKey("groq")
          : null;
      if (!groqKey) throw geminiError;
      provider = "groq";
      extracted = await extractGroundedMatrixCells({
        ...extractionInput,
        apiKey: groqKey,
        provider,
      });
    }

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

    const existingCells = await prisma.extractionCell.findMany({
      where: { reviewPaperId },
      select: { columnId: true, value: true },
    });
    const existingByColId = new Map(
      existingCells.map((cell) => [cell.columnId, cell.value]),
    );
    const hasUsableExtraction = extracted.some(
      (cell) =>
        cell.value.trim().length > 0 &&
        cell.value !== "Not reported in provided text",
    );

    await prisma.$transaction(async (tx) => {
      for (const cell of extracted) {
        const columnId = columnByKey.get(cell.columnKey);
        if (!columnId) continue;
        const prevValue = existingByColId.get(columnId)?.trim();
        const isIncomingEmpty =
          !cell.value.trim() || cell.value === "Not reported in provided text";
        if (
          isIncomingEmpty &&
          prevValue &&
          prevValue !== "Not reported in provided text"
        ) {
          // Preserve an earlier real extraction instead of overwriting it with
          // "Not reported in provided text" when a fallback source comes up empty.
          continue;
        }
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

      if (hasUsableExtraction || reviewPaper.fullTextSource === "NONE") {
        await tx.reviewPaper.update({
          where: { id: reviewPaperId },
          data: { fullTextSource: sourceBasis },
        });
      }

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

    });

    const [savedCells, usage] = await Promise.all([
      prisma.extractionCell.findMany({ where: { reviewPaperId } }),
      prisma.synthUsage.findUnique({
        where: { userId_dateKey: { userId: user.id, dateKey } },
        select: { extractionsCount: true },
      }),
    ]);

    return NextResponse.json(
      {
        cells: savedCells,
        usage: {
          used: usage?.extractionsCount ?? 0,
          isByok: apiKeyInfo.isByok,
          provider,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (hasSharedReservation) {
      await releaseSharedExtraction({ userId: user.id, dateKey }).catch(() => {});
    }
    const message =
      err instanceof Error ? err.message : "Extraction failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
