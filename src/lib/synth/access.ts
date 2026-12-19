import { randomBytes } from "node:crypto";
import { cache } from "react";
import type { ReviewRole } from "@prisma/client";
import prisma from "@/lib/db";

const ROLE_WEIGHT: Record<ReviewRole, number> = {
  VIEWER: 1,
  REVIEWER: 2,
  OWNER: 3,
};

const WORKSPACE_WORK_SELECT = {
  id: true,
  openAlexId: true,
  doi: true,
  slug: true,
  title: true,
  authorsJson: true,
  publicationYear: true,
  abstract: true,
  journalName: true,
  journalIssn: true,
  journalId: true,
  abdcSnapshot: true,
  scopusSnapshot: true,
  wosSnapshot: true,
  jcrIfSnapshot: true,
  oaPdfUrl: true,
  landingUrl: true,
  citationCount: true,
  referencedCount: true,
  isEnriched: true,
  isIndexable: true,
} as const;

export function createSynthSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const suffix = randomBytes(4).toString("hex");
  return `${base || "review"}-${suffix}`;
}

export async function getProjectRole(
  projectId: string,
  userId: string,
): Promise<ReviewRole | null> {
  const project = await prisma.reviewProject.findUnique({
    where: { id: projectId },
    select: {
      userId: true,
      collaborators: {
        where: { userId },
        select: { role: true },
        take: 1,
      },
    },
  });

  if (!project) return null;
  if (project.userId === userId) return "OWNER";
  return project.collaborators[0]?.role ?? null;
}

export async function assertProjectRole(
  projectId: string,
  userId: string,
  minimumRole: ReviewRole = "VIEWER",
): Promise<ReviewRole> {
  const role = await getProjectRole(projectId, userId);
  if (!role || ROLE_WEIGHT[role] < ROLE_WEIGHT[minimumRole]) {
    throw new Error("You do not have permission for this Scholar Synth project.");
  }
  return role;
}

export async function loadProjectWorkspace(projectId: string, userId: string) {
  const role = await getProjectRole(projectId, userId);
  if (!role) return null;

  const project = await prisma.reviewProject.findUnique({
    where: { id: projectId },
    include: {
      collaborators: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              handle: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      searchLogs: {
        orderBy: { executedAt: "desc" },
        take: 30,
      },
      columns: {
        orderBy: { sortOrder: "asc" },
      },
      papers: {
        include: {
          work: { select: WORKSPACE_WORK_SELECT },
          decisions: {
            include: {
              user: {
                select: { id: true, name: true, handle: true },
              },
            },
          },
          cells: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!project) return null;

  const sanitizedPapers = project.papers.map((paper) => {
    const userVotedAtStage = paper.decisions.some(
      (d) => d.userId === userId && d.stage === paper.stage,
    );
    const shouldHideOthers =
      project.isBlindScreening &&
      !userVotedAtStage &&
      paper.finalStatus === "PENDING";

    const visibleDecisions = shouldHideOthers
      ? paper.decisions.filter((d) => d.userId === userId)
      : paper.decisions;

    return {
      ...paper,
      decisions: visibleDecisions,
    };
  });

  return {
    role,
    project: {
      ...project,
      papers: sanitizedPapers,
    },
  };
}

export const loadPublicProtocolBySlug = cache(async (slug: string) =>
  prisma.reviewProject.findFirst({
    where: { slug, isPublicProtocol: true },
    include: {
      owner: {
        select: { id: true, name: true, handle: true },
      },
      searchLogs: {
        orderBy: { executedAt: "desc" },
        take: 30,
      },
      papers: {
        select: {
          id: true,
          stage: true,
          finalStatus: true,
          exclusionReason: true,
          fullTextSource: true,
          work: {
            select: {
              id: true,
              slug: true,
              title: true,
              authorsJson: true,
              publicationYear: true,
              journalName: true,
              doi: true,
              abdcSnapshot: true,
              scopusSnapshot: true,
              wosSnapshot: true,
              jcrIfSnapshot: true,
              isIndexable: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
      decisions: {
        select: {
          reviewPaperId: true,
          userId: true,
          stage: true,
          decision: true,
        },
      },
    },
  }),
);
