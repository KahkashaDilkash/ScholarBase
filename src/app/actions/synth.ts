"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma, ReviewRole, ReviewStage, ScreeningStatus } from "@prisma/client";
import { z } from "zod";
import { getActiveUser } from "@/lib/auth";
import prisma from "@/lib/db";
import {
  checkRateLimit,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";
import { assertProjectRole, createSynthSlug, loadProjectWorkspace } from "@/lib/synth/access";
import {
  EXTRACTION_PRESETS,
  MAX_SYNTH_COLUMN_LABEL,
  MAX_SYNTH_COLUMN_PROMPT,
  MAX_SYNTH_CRITERION,
  MAX_SYNTH_EXCLUSION_REASON,
  MAX_SYNTH_NOTE,
  MAX_SYNTH_PROJECT_TITLE,
  MAX_SYNTH_RESEARCH_QUESTION,
} from "@/lib/synth/constants";
import { deduplicateRecords, normalizeDoi, normalizeTitleKey } from "@/lib/synth/parsers";
import { computePrisma2020Counts } from "@/lib/synth/prisma";
import { matchJournalTiersForBatch } from "@/lib/synth/journal-tiers";
import { normalizeIssn } from "@/lib/journal-identifiers";
import type { PaperCandidate } from "@/lib/synth/types";

type ActionResult<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

async function enforceWriteLimit(userId: string, namespace: string, limit = 40) {
  const res = await checkRateLimit({
    namespace,
    key: userId,
    limit,
    window: "1 m",
    onDegraded: "closed",
  });
  if (!res.allowed) {
    return res.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR;
  }
  return null;
}

async function syncProjectPrismaCounters(
  tx: Prisma.TransactionClient,
  projectId: string,
) {
  const [project, papers, decisions] = await Promise.all([
    tx.reviewProject.findUnique({
      where: { id: projectId },
      select: { recordsIdentified: true, duplicatesRemoved: true },
    }),
    tx.reviewPaper.findMany({
      where: { projectId },
      select: {
        id: true,
        stage: true,
        finalStatus: true,
        exclusionReason: true,
        fullTextSource: true,
      },
    }),
    tx.screeningDecision.findMany({
      where: { projectId },
      select: {
        reviewPaperId: true,
        userId: true,
        stage: true,
        decision: true,
      },
    }),
  ]);

  if (!project) return;
  const counts = computePrisma2020Counts({
    recordsIdentified: project.recordsIdentified,
    duplicatesRemoved: project.duplicatesRemoved,
    papers,
    decisions,
  });

  await tx.reviewProject.update({
    where: { id: projectId },
    data: {
      screenedCount: counts.recordsScreened,
      excludedTitleAbstract: counts.excludedTitleAbstract,
      fullTextAssessed: counts.reportsAssessed,
      excludedFullText: counts.excludedFullText,
      includedCount: counts.studiesIncluded,
    },
  });
}

const createProjectSchema = z.object({
  title: z.string().trim().min(3).max(MAX_SYNTH_PROJECT_TITLE),
  researchQuestion: z.string().trim().max(MAX_SYNTH_RESEARCH_QUESTION).optional(),
  framework: z.enum(["PICO", "SPIDER", "PCC", "CUSTOM"]).default("PICO"),
  presetKey: z.string().trim().default("empirical_quant"),
  isBlindScreening: z.boolean().default(false),
  inclusionCriteria: z.array(z.string().trim().max(MAX_SYNTH_CRITERION)).max(12).default([]),
  exclusionCriteria: z.array(z.string().trim().max(MAX_SYNTH_CRITERION)).max(12).default([]),
});

export async function createReviewProjectAction(
  input: z.infer<typeof createProjectSchema>,
): Promise<ActionResult<{ id: string; slug: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const limitErr = await enforceWriteLimit(active.user.id, "synth:create-project", 15);
  if (limitErr) return { success: false, error: limitErr };

  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid project fields.",
    };
  }

  const preset =
    EXTRACTION_PRESETS[parsed.data.presetKey] ?? EXTRACTION_PRESETS.empirical_quant;
  const slug = createSynthSlug(parsed.data.title);

  const project = await prisma.$transaction(async (tx) => {
    const created = await tx.reviewProject.create({
      data: {
        userId: active.user.id,
        title: parsed.data.title,
        slug,
        researchQuestion: parsed.data.researchQuestion || null,
        framework: parsed.data.framework,
        isBlindScreening: parsed.data.isBlindScreening,
        inclusionCriteria: parsed.data.inclusionCriteria.filter(Boolean),
        exclusionCriteria: parsed.data.exclusionCriteria.filter(Boolean),
      },
      select: { id: true, slug: true },
    });

    await tx.extractionColumn.createMany({
      data: preset.columns.map((col, idx) => ({
        projectId: created.id,
        key: col.key,
        label: col.label,
        promptInstruction: col.promptInstruction,
        dataType: col.dataType,
        sortOrder: idx,
      })),
    });

    return created;
  });

  revalidatePath("/synth");
  return { success: true, data: project };
}

const updateProjectSettingsSchema = z.object({
  projectId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(MAX_SYNTH_PROJECT_TITLE),
  researchQuestion: z.string().trim().max(MAX_SYNTH_RESEARCH_QUESTION).optional(),
  isBlindScreening: z.boolean(),
  isPublicProtocol: z.boolean(),
  inclusionCriteria: z.array(z.string().trim().max(MAX_SYNTH_CRITERION)).max(12),
  exclusionCriteria: z.array(z.string().trim().max(MAX_SYNTH_CRITERION)).max(12),
  picoBlocks: z.unknown().optional(),
});

export async function updateReviewProjectSettingsAction(
  input: z.infer<typeof updateProjectSettingsSchema>,
): Promise<ActionResult<{ id: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const limitErr = await enforceWriteLimit(active.user.id, "synth:update-project", 30);
  if (limitErr) return { success: false, error: limitErr };

  const parsed = updateProjectSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid project settings." };
  }

  try {
    await assertProjectRole(parsed.data.projectId, active.user.id, "OWNER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  await prisma.reviewProject.update({
    where: { id: parsed.data.projectId },
    data: {
      title: parsed.data.title,
      researchQuestion: parsed.data.researchQuestion || null,
      isBlindScreening: parsed.data.isBlindScreening,
      isPublicProtocol: parsed.data.isPublicProtocol,
      inclusionCriteria: parsed.data.inclusionCriteria.filter(Boolean),
      exclusionCriteria: parsed.data.exclusionCriteria.filter(Boolean),
      ...(parsed.data.picoBlocks !== undefined
        ? { picoBlocks: parsed.data.picoBlocks as Prisma.InputJsonValue }
        : {}),
    },
  });

  revalidatePath(`/synth/${parsed.data.projectId}`);
  return { success: true, data: { id: parsed.data.projectId } };
}

export async function deleteReviewProjectAction(
  projectId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  try {
    await assertProjectRole(projectId, active.user.id, "OWNER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  await prisma.reviewProject.delete({ where: { id: projectId } });
  revalidatePath("/synth");
  return { success: true, data: { deletedId: projectId } };
}

const candidateInputSchema = z.object({
  openAlexId: z.string().trim().max(64).nullable().optional(),
  doi: z.string().trim().max(128).nullable().optional(),
  title: z.string().trim().min(2).max(600),
  authors: z.array(z.string().trim().max(120)).max(50).default([]),
  publicationYear: z.number().int().min(1800).max(2100).nullable().optional(),
  abstract: z.string().trim().max(12_000).nullable().optional(),
  journalName: z.string().trim().max(300).nullable().optional(),
  journalIssn: z.string().trim().max(32).nullable().optional(),
  oaPdfUrl: z.string().trim().max(1024).nullable().optional(),
  landingUrl: z.string().trim().max(1024).nullable().optional(),
  citationCount: z.number().int().min(0).default(0),
  referencedCount: z.number().int().min(0).default(0),
  referencedWorks: z.array(z.string().trim().max(64)).max(100).default([]),
  journalTier: z
    .object({
      journalId: z.string(),
      abdcRanking: z.enum(["NONE", "A_STAR", "A", "B", "C"]),
      scopusQuartile: z.enum(["NONE", "Q1", "Q2", "Q3", "Q4"]),
      wosIndex: z.enum(["NONE", "SCIE", "SSCI", "AHCI", "ESCI"]),
      jcrImpactFactor: z.number().nullable(),
    })
    .nullable()
    .optional(),
});

const importPapersSchema = z.object({
  projectId: z.string().trim().min(1),
  sourceDatabase: z.enum([
    "OPENALEX",
    "SCOPUS_IMPORT",
    "WOS_IMPORT",
    "PUBMED_IMPORT",
    "OTHER_IMPORT",
  ]),
  addedVia: z.enum([
    "SEARCH",
    "IMPORT",
    "BACKWARD_SNOWBALL",
    "FORWARD_SNOWBALL",
    "MANUAL",
  ]),
  seedPaperId: z.string().trim().optional(),
  queryString: z.string().trim().min(1).max(2000),
  filtersJson: z.unknown().optional(),
  totalHits: z.number().int().min(0).default(0),
  candidates: z.array(candidateInputSchema).min(1).max(300),
});

export async function importPapersToProjectAction(
  input: z.infer<typeof importPapersSchema>,
): Promise<ActionResult<{ importedCount: number; duplicatesSkipped: number }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const limitErr = await enforceWriteLimit(active.user.id, "synth:import-papers", 25);
  if (limitErr) return { success: false, error: limitErr };

  const parsed = importPapersSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid paper import payload." };
  }

  const {
    projectId,
    sourceDatabase,
    addedVia,
    seedPaperId,
    queryString,
    filtersJson,
    totalHits,
    candidates,
  } = parsed.data;

  try {
    await assertProjectRole(projectId, active.user.id, "REVIEWER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  // Load existing DOI / normalized title keys in this project for accurate PRISMA dedup
  const existing = await prisma.reviewPaper.findMany({
    where: { projectId },
    select: {
      work: {
        select: { doi: true, title: true, publicationYear: true },
      },
    },
  });

  const existingDois = new Set<string>();
  const existingTitles = new Set<string>();
  for (const row of existing) {
    const doi = normalizeDoi(row.work.doi);
    if (doi) existingDois.add(doi);
    const tKey = normalizeTitleKey(row.work.title);
    if (tKey) {
      existingTitles.add(tKey);
      if (row.work.publicationYear) {
        existingTitles.add(`${tKey}::${row.work.publicationYear}`);
      }
    }
  }

  const dedup = deduplicateRecords(
    candidates.map((c) => ({
      ...c,
      doi: normalizeDoi(c.doi),
      publicationYear: c.publicationYear ?? null,
    })),
    { dois: existingDois, titleKeys: existingTitles },
  );

  // Journal-quality badges are reputation-sensitive. Resolve them from the
  // canonical Journal catalog on the server; never persist tier fields sent by
  // an untrusted browser client.
  const journalLookup = await matchJournalTiersForBatch({
    issns: dedup.unique.map((item) => item.journalIssn),
  });

  const importedCount = await prisma.$transaction(async (tx) => {
    const oaIds = dedup.unique
      .map((i) => i.openAlexId)
      .filter((id): id is string => Boolean(id));
    const dois = dedup.unique
      .map((i) => i.doi)
      .filter((d): d is string => Boolean(d));

    const existingWorks =
      oaIds.length > 0 || dois.length > 0
        ? await tx.literatureWork.findMany({
            where: {
              OR: [
                ...(oaIds.length > 0 ? [{ openAlexId: { in: oaIds } }] : []),
                ...(dois.length > 0 ? [{ doi: { in: dois } }] : []),
              ],
            },
            select: { id: true, openAlexId: true, doi: true },
          })
        : [];

    const workIdByOa = new Map<string, string>();
    const workIdByDoi = new Map<string, string>();
    for (const w of existingWorks) {
      if (w.openAlexId) workIdByOa.set(w.openAlexId, w.id);
      if (w.doi) workIdByDoi.set(w.doi, w.id);
    }

    const toCreate: Prisma.LiteratureWorkCreateManyInput[] = [];
    const resolvedWorkIds: string[] = [];

    for (const item of dedup.unique) {
      const existingId =
        (item.openAlexId ? workIdByOa.get(item.openAlexId) : undefined) ??
        (item.doi ? workIdByDoi.get(item.doi) : undefined);

      if (existingId) {
        resolvedWorkIds.push(existingId);
        continue;
      }

      const journalTier = (() => {
        const issn = normalizeIssn(item.journalIssn);
        return issn ? journalLookup.byIssn[issn] ?? null : null;
      })();

      const newId = `lw_${randomBytes(12).toString("hex")}`;
      toCreate.push({
        id: newId,
        openAlexId: item.openAlexId || null,
        doi: item.doi || null,
        title: item.title,
        authorsJson: item.authors,
        publicationYear: item.publicationYear ?? null,
        abstract: item.abstract ?? null,
        journalName: item.journalName ?? null,
        journalIssn: item.journalIssn ?? null,
        journalId: journalTier?.journalId ?? null,
        abdcSnapshot: journalTier?.abdcRanking ?? null,
        scopusSnapshot: journalTier?.scopusQuartile ?? null,
        wosSnapshot: journalTier?.wosIndex ?? null,
        jcrIfSnapshot: journalTier?.jcrImpactFactor ?? null,
        oaPdfUrl: item.oaPdfUrl ?? null,
        landingUrl: item.landingUrl ?? null,
        citationCount: item.citationCount,
        referencedCount: item.referencedCount,
        referencedWorks: item.referencedWorks,
      });
      if (item.openAlexId) workIdByOa.set(item.openAlexId, newId);
      if (item.doi) workIdByDoi.set(item.doi, newId);
      resolvedWorkIds.push(newId);
    }

    if (toCreate.length > 0) {
      await tx.literatureWork.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }

    const uniqueWorkIds = Array.from(new Set(resolvedWorkIds));
    const insertedPapers = await tx.reviewPaper.createMany({
      data: uniqueWorkIds.map((workId) => ({
        projectId,
        workId,
        stage: "TITLE_ABSTRACT",
        finalStatus: "PENDING",
        addedVia,
        seedPaperId: seedPaperId || null,
      })),
      skipDuplicates: true,
    });

    await tx.reviewSearchLog.create({
      data: {
        projectId,
        userId: active.user.id,
        sourceDatabase,
        queryString,
        filtersJson: (filtersJson ?? {}) as Prisma.InputJsonValue,
        totalHits: totalHits || candidates.length,
        importedCount: insertedPapers.count,
        duplicatesSkipped: dedup.duplicatesSkipped,
      },
    });

    await tx.reviewProject.update({
      where: { id: projectId },
      data: {
        recordsIdentified: { increment: candidates.length },
        duplicatesRemoved: { increment: dedup.duplicatesSkipped },
      },
    });

    await syncProjectPrismaCounters(tx, projectId);
    return insertedPapers.count;
  });

  revalidatePath(`/synth/${projectId}`);
  return {
    success: true,
    data: {
      importedCount,
      duplicatesSkipped: dedup.duplicatesSkipped,
    },
  };
}

const screeningVoteSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperId: z.string().trim().min(1),
  stage: z.enum(["TITLE_ABSTRACT", "FULL_TEXT", "INCLUDED"]),
  decision: z.enum(["INCLUDED", "EXCLUDED", "MAYBE", "PENDING"]),
  reasonTag: z.string().trim().max(MAX_SYNTH_EXCLUSION_REASON).optional(),
  notes: z.string().trim().max(MAX_SYNTH_NOTE).optional(),
  resolveConflict: z.boolean().optional(),
});

export async function submitScreeningDecisionAction(
  input: z.infer<typeof screeningVoteSchema>,
): Promise<ActionResult<{ finalStatus: ScreeningStatus; stage: ReviewStage }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const limitErr = await enforceWriteLimit(active.user.id, "synth:screen", 120);
  if (limitErr) return { success: false, error: limitErr };

  const parsed = screeningVoteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid screening decision." };
  }

  const {
    projectId,
    reviewPaperId,
    stage,
    decision,
    reasonTag,
    notes,
    resolveConflict,
  } = parsed.data;

  let role: ReviewRole;
  try {
    role = await assertProjectRole(projectId, active.user.id, "REVIEWER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const result = await prisma.$transaction(async (tx) => {
    const project = await tx.reviewProject.findUnique({
      where: { id: projectId },
      select: {
        isBlindScreening: true,
        _count: { select: { collaborators: true } },
      },
    });
    const paper = await tx.reviewPaper.findFirst({
      where: { id: reviewPaperId, projectId },
    });
    if (!project || !paper) {
      throw new Error("Paper not found in project.");
    }

    await tx.screeningDecision.upsert({
      where: {
        reviewPaperId_userId_stage: {
          reviewPaperId,
          userId: active.user.id,
          stage,
        },
      },
      create: {
        projectId,
        reviewPaperId,
        userId: active.user.id,
        stage,
        decision,
        reasonTag: reasonTag || null,
        notes: notes || null,
      },
      update: {
        decision,
        reasonTag: reasonTag || null,
        notes: notes || null,
        decidedAt: new Date(),
      },
    });

    const stageDecisions = await tx.screeningDecision.findMany({
      where: { reviewPaperId, stage },
      select: { userId: true, decision: true, reasonTag: true },
    });

    let nextStage: ReviewStage = stage;
    let nextStatus: ScreeningStatus = decision;
    let nextReason: string | null =
      decision === "EXCLUDED"
        ? reasonTag || paper.exclusionReason || "Unspecified reason"
        : null;

    const multiReviewerMode =
      project.isBlindScreening && project._count.collaborators > 0;

    if (multiReviewerMode && !(resolveConflict && role === "OWNER")) {
      if (stageDecisions.length < 2) {
        // Keep waiting for second reviewer in blind mode
        nextStatus = "PENDING";
      } else {
        const distinct = new Set(stageDecisions.map((d) => d.decision));
        if (distinct.size > 1) {
          nextStatus = "CONFLICT";
        } else {
          const consensus = stageDecisions[0].decision;
          nextStatus = consensus;
          nextReason =
            consensus === "EXCLUDED"
              ? stageDecisions.find((d) => d.reasonTag)?.reasonTag ?? "Unspecified reason"
              : null;
        }
      }
    }

    if (nextStatus === "INCLUDED") {
      if (stage === "TITLE_ABSTRACT") {
        nextStage = "FULL_TEXT";
        nextStatus = "PENDING"; // Advances cleanly to Stage 2 Full-Text queue
      } else if (stage === "FULL_TEXT") {
        nextStage = "INCLUDED";
        nextStatus = "INCLUDED";
      }
    }

    await tx.reviewPaper.update({
      where: { id: reviewPaperId },
      data: {
        stage: nextStage,
        finalStatus: nextStatus,
        exclusionReason: nextReason,
        ...(notes !== undefined ? { notes } : {}),
      },
    });

    await syncProjectPrismaCounters(tx, projectId);
    return { finalStatus: nextStatus, stage: nextStage };
  });

  revalidatePath(`/synth/${projectId}`);
  return { success: true, data: result };
}

const revertScreeningSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperId: z.string().trim().min(1),
  previousStage: z.enum(["TITLE_ABSTRACT", "FULL_TEXT", "INCLUDED"]),
  previousStatus: z.enum(["PENDING", "INCLUDED", "EXCLUDED", "MAYBE", "CONFLICT"]),
  previousReason: z.string().trim().max(MAX_SYNTH_EXCLUSION_REASON).nullable().optional(),
  stageVotedAt: z.enum(["TITLE_ABSTRACT", "FULL_TEXT", "INCLUDED"]),
});

export async function revertScreeningDecisionAction(
  input: z.infer<typeof revertScreeningSchema>,
): Promise<ActionResult<{ restored: true }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const limitErr = await enforceWriteLimit(active.user.id, "synth:screen", 120);
  if (limitErr) return { success: false, error: limitErr };

  const parsed = revertScreeningSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid undo payload." };
  }

  const {
    projectId,
    reviewPaperId,
    previousStage,
    previousStatus,
    previousReason,
    stageVotedAt,
  } = parsed.data;

  try {
    await assertProjectRole(projectId, active.user.id, "REVIEWER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  await prisma.$transaction(async (tx) => {
    await tx.screeningDecision.deleteMany({
      where: {
        projectId,
        reviewPaperId,
        userId: active.user.id,
        stage: stageVotedAt,
      },
    });

    await tx.reviewPaper.update({
      where: { id: reviewPaperId, projectId },
      data: {
        stage: previousStage,
        finalStatus: previousStatus,
        exclusionReason: previousReason ?? null,
      },
    });

    await syncProjectPrismaCounters(tx, projectId);
  });

  revalidatePath(`/synth/${projectId}`);
  return { success: true, data: { restored: true } };
}

export async function promoteAllPendingToIncludedAction(
  projectId: string,
): Promise<ActionResult<{ promotedCount: number }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  try {
    await assertProjectRole(projectId, active.user.id, "OWNER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const promotedCount = await prisma.$transaction(async (tx) => {
    const res = await tx.reviewPaper.updateMany({
      where: { projectId, stage: "FULL_TEXT", finalStatus: "PENDING" },
      data: { stage: "INCLUDED", finalStatus: "INCLUDED" },
    });
    await syncProjectPrismaCounters(tx, projectId);
    return res.count;
  });

  revalidatePath(`/synth/${projectId}`);
  return { success: true, data: { promotedCount } };
}

const inviteCollaboratorSchema = z
  .object({
    projectId: z.string().trim().min(1),
    identifier: z.string().trim().min(2).max(120).optional(),
    userId: z.string().trim().min(1).max(64).optional(),
    role: z.enum(["REVIEWER", "VIEWER"]).default("REVIEWER"),
  })
  .refine((data) => Boolean(data.userId || data.identifier), {
    message: "Select a scholar or enter a handle or email address.",
  });

export async function inviteCollaboratorAction(
  input: z.infer<typeof inviteCollaboratorSchema>,
): Promise<ActionResult<{ userId: string; name: string | null; email: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const parsed = inviteCollaboratorSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Select a scholar or enter a handle or email address." };
  }

  try {
    await assertProjectRole(parsed.data.projectId, active.user.id, "OWNER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  let targetUser: { id: string; name: string | null; email: string } | null = null;
  if (parsed.data.userId) {
    targetUser = await prisma.user.findFirst({
      where: {
        id: parsed.data.userId,
        isDeleted: false,
      },
      select: { id: true, name: true, email: true },
    });
  } else if (parsed.data.identifier) {
    const clean = parsed.data.identifier.replace(/^@/, "").toLowerCase();
    targetUser = await prisma.user.findFirst({
      where: {
        isDeleted: false,
        OR: [{ email: clean }, { handle: clean }],
      },
      select: { id: true, name: true, email: true },
    });
  }

  if (!targetUser) {
    return {
      success: false,
      error: "No active ScholarBase user found with that email or @handle.",
    };
  }
  if (targetUser.id === active.user.id) {
    return { success: false, error: "You are already the project owner." };
  }

  await prisma.reviewCollaborator.upsert({
    where: {
      projectId_userId: {
        projectId: parsed.data.projectId,
        userId: targetUser.id,
      },
    },
    create: {
      projectId: parsed.data.projectId,
      userId: targetUser.id,
      role: parsed.data.role,
      invitedById: active.user.id,
    },
    update: { role: parsed.data.role },
  });

  revalidatePath(`/synth/${parsed.data.projectId}`);
  return {
    success: true,
    data: {
      userId: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
    },
  };
}

export async function removeCollaboratorAction(
  projectId: string,
  collaboratorUserId: string,
): Promise<ActionResult<{ removedUserId: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  try {
    await assertProjectRole(projectId, active.user.id, "OWNER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  await prisma.reviewCollaborator.delete({
    where: {
      projectId_userId: { projectId, userId: collaboratorUserId },
    },
  });
  revalidatePath(`/synth/${projectId}`);
  return { success: true, data: { removedUserId: collaboratorUserId } };
}

const addColumnSchema = z.object({
  projectId: z.string().trim().min(1),
  label: z.string().trim().min(2).max(MAX_SYNTH_COLUMN_LABEL),
  promptInstruction: z.string().trim().min(4).max(MAX_SYNTH_COLUMN_PROMPT),
  dataType: z.enum(["TEXT", "LIST", "NUMBER", "BOOLEAN"]).default("TEXT"),
});

export async function addExtractionColumnAction(
  input: z.infer<typeof addColumnSchema>,
): Promise<ActionResult<{ id: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const parsed = addColumnSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid column definition." };
  }

  try {
    await assertProjectRole(parsed.data.projectId, active.user.id, "REVIEWER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const baseKey = parsed.data.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 36);
  const count = await prisma.extractionColumn.count({
    where: { projectId: parsed.data.projectId },
  });
  if (count >= 16) {
    return { success: false, error: "Maximum 16 extraction columns per project." };
  }

  const key = `${baseKey || "col"}_${count + 1}`;
  const col = await prisma.extractionColumn.create({
    data: {
      projectId: parsed.data.projectId,
      key,
      label: parsed.data.label,
      promptInstruction: parsed.data.promptInstruction,
      dataType: parsed.data.dataType,
      sortOrder: count,
    },
    select: { id: true },
  });

  revalidatePath(`/synth/${parsed.data.projectId}`);
  return { success: true, data: col };
}

export async function deleteExtractionColumnAction(
  projectId: string,
  columnId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  try {
    await assertProjectRole(projectId, active.user.id, "OWNER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  await prisma.extractionColumn.delete({ where: { id: columnId, projectId } });
  revalidatePath(`/synth/${projectId}`);
  return { success: true, data: { deletedId: columnId } };
}

const updateCellSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperId: z.string().trim().min(1),
  columnId: z.string().trim().min(1),
  value: z.string().trim().max(2500),
});

export async function updateExtractionCellManualAction(
  input: z.infer<typeof updateCellSchema>,
): Promise<ActionResult<{ id: string }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const parsed = updateCellSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid cell value." };
  }

  try {
    await assertProjectRole(parsed.data.projectId, active.user.id, "REVIEWER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const [ownedPaper, ownedColumn] = await Promise.all([
    prisma.reviewPaper.findFirst({
      where: { id: parsed.data.reviewPaperId, projectId: parsed.data.projectId },
      select: { id: true },
    }),
    prisma.extractionColumn.findFirst({
      where: { id: parsed.data.columnId, projectId: parsed.data.projectId },
      select: { id: true },
    }),
  ]);
  if (!ownedPaper || !ownedColumn) {
    return { success: false, error: "Paper or column not found in this project." };
  }

  const cell = await prisma.extractionCell.upsert({
    where: {
      reviewPaperId_columnId: {
        reviewPaperId: parsed.data.reviewPaperId,
        columnId: parsed.data.columnId,
      },
    },
    create: {
      reviewPaperId: parsed.data.reviewPaperId,
      columnId: parsed.data.columnId,
      value: parsed.data.value,
      editedByUser: true,
    },
    update: {
      value: parsed.data.value,
      editedByUser: true,
    },
    select: { id: true },
  });

  revalidatePath(`/synth/${parsed.data.projectId}`);
  return { success: true, data: cell };
}

const qualityUpdateSchema = z.object({
  projectId: z.string().trim().min(1),
  reviewPaperId: z.string().trim().min(1),
  qualityScore: z.number().int().min(1).max(5).nullable(),
  qualityNotes: z.string().trim().max(MAX_SYNTH_NOTE).optional(),
});

export async function updatePaperQualityAction(
  input: z.infer<typeof qualityUpdateSchema>,
): Promise<ActionResult<{ id: string; qualityScore: number | null }>> {
  const active = await getActiveUser();
  if (active.frozen) return { success: false, error: active.message };

  const parsed = qualityUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid quality appraisal input." };
  }

  try {
    await assertProjectRole(parsed.data.projectId, active.user.id, "REVIEWER");
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  try {
    const updated = await prisma.reviewPaper.update({
      where: { id: parsed.data.reviewPaperId, projectId: parsed.data.projectId },
      data: {
        qualityScore: parsed.data.qualityScore,
        qualityNotes: parsed.data.qualityNotes ?? null,
      },
      select: { id: true, qualityScore: true },
    });

    revalidatePath(`/synth/${parsed.data.projectId}`);
    return { success: true, data: updated };
  } catch {
    return { success: false, error: "Could not save the quality rating. Try again." };
  }
}

export async function refreshWorkspaceAction(projectId: string) {
  const active = await getActiveUser();
  if (active.frozen) return { success: false as const, error: active.message };
  const loaded = await loadProjectWorkspace(projectId, active.user.id);
  if (!loaded) return { success: false as const, error: "Project not found." };
  return { success: true as const, data: loaded };
}

export type CandidateImportPayload = Omit<PaperCandidate, "tempId">;
