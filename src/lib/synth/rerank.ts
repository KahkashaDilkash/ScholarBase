import { Redis } from "@upstash/redis";
import prisma from "@/lib/db";
import { embedTexts } from "@/lib/semantic/model";
import { assertProjectRole } from "./access";

const VECTOR_CACHE_TTL_SEC = 60 * 60 * 24 * 7; // 7 days
const MAX_LOCAL_VECTORS = 3000;
const MAX_UNCACHED_PER_REQUEST = 60;

const localVectorCache = new Map<string, number[]>();

function getRedis(): Redis | null {
  try {
    return Redis.fromEnv();
  } catch {
    return null;
  }
}

function setLocalVector(key: string, vec: number[]): void {
  if (localVectorCache.size >= MAX_LOCAL_VECTORS) {
    const oldest = localVectorCache.keys().next().value;
    if (oldest) localVectorCache.delete(oldest);
  }
  localVectorCache.set(key, vec);
}

/**
 * Cosine similarity for unit-normalized (or general) dense vectors.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function averageVectors(vectors: readonly (readonly number[])[]): number[] | null {
  if (vectors.length === 0) return null;
  const dims = vectors[0].length;
  if (dims === 0) return null;
  const sum = new Array<number>(dims).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dims; i++) {
      sum[i] += vec[i];
    }
  }
  let norm = 0;
  for (let i = 0; i < dims; i++) {
    sum[i] /= vectors.length;
    norm += sum[i] * sum[i];
  }
  const mag = Math.sqrt(norm);
  if (mag > 0) {
    for (let i = 0; i < dims; i++) sum[i] /= mag;
  }
  return sum;
}

/**
 * Compute active-learning relevance scores (0-100) for pending papers using
 * included centroid minus 0.35 * excluded centroid (ASReview-style contrast).
 */
export function scoreQueueVectors(params: {
  positiveVectors: readonly (readonly number[])[];
  negativeVectors: readonly (readonly number[])[];
  candidates: Array<{ id: string; vector: readonly number[] }>;
}): Record<string, number> {
  const posCentroid = averageVectors(params.positiveVectors);
  if (!posCentroid) return {};
  const negCentroid = averageVectors(params.negativeVectors);

  const scores: Record<string, number> = {};
  for (const item of params.candidates) {
    const posSim = cosineSimilarity(item.vector, posCentroid);
    const negSim = negCentroid ? cosineSimilarity(item.vector, negCentroid) : 0;
    const raw = posSim - 0.35 * negSim;
    // Map typical semantic similarity range [-0.15, 0.85] smoothly to 1..99%
    const pct = Math.max(1, Math.min(99, Math.round(((raw + 0.1) / 0.9) * 100)));
    scores[item.id] = pct;
  }
  return scores;
}

export async function rerankProjectQueue(params: {
  projectId: string;
  userId: string;
}): Promise<{
  scores: Record<string, number>;
  positiveSeeds: number;
  negativeSeeds: number;
  newlyEmbedded: number;
}> {
  await assertProjectRole(params.projectId, params.userId, "REVIEWER");

  const project = await prisma.reviewProject.findUnique({
    where: { id: params.projectId },
    select: {
      title: true,
      researchQuestion: true,
      papers: {
        select: {
          id: true,
          stage: true,
          finalStatus: true,
          work: {
            select: { id: true, title: true, abstract: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 400,
      },
    },
  });

  if (!project || project.papers.length === 0) {
    return { scores: {}, positiveSeeds: 0, negativeSeeds: 0, newlyEmbedded: 0 };
  }

  // Only resolved included studies are positive labels. A paper entering the
  // full-text queue has passed title/abstract screening, but it is not yet an
  // included study and must not train the relevance model as one.
  const includedPapers = project.papers.filter(
    (p) => p.finalStatus === "INCLUDED" && p.stage === "INCLUDED",
  );
  const excludedPapers = project.papers.filter((p) => p.finalStatus === "EXCLUDED");
  const pendingPapers = project.papers.filter(
    (p) => p.finalStatus === "PENDING" || p.finalStatus === "MAYBE",
  );

  if (pendingPapers.length === 0) {
    return {
      scores: {},
      positiveSeeds: includedPapers.length,
      negativeSeeds: excludedPapers.length,
      newlyEmbedded: 0,
    };
  }

  // Gather unique items to embed (prioritize included seeds + excluded seeds + pending)
  const targetWorks = new Map<string, { cacheKey: string; text: string }>();
  const addWork = (workId: string, title: string, abstract: string | null) => {
    if (!targetWorks.has(workId)) {
      targetWorks.set(workId, {
        cacheKey: `synth:vec:v1:${workId}`,
        text: `${title}. ${abstract ?? ""}`.trim(),
      });
    }
  };

  for (const p of includedPapers.slice(0, 40)) {
    addWork(p.work.id, p.work.title, p.work.abstract);
  }
  for (const p of excludedPapers.slice(0, 40)) {
    addWork(p.work.id, p.work.title, p.work.abstract);
  }
  for (const p of pendingPapers) {
    addWork(p.work.id, p.work.title, p.work.abstract);
  }

  const vectorsByWorkId = new Map<string, number[]>();
  const missingForRedis: Array<{ workId: string; cacheKey: string; text: string }> = [];

  for (const [workId, entry] of targetWorks.entries()) {
    const local = localVectorCache.get(workId);
    if (local) {
      vectorsByWorkId.set(workId, local);
    } else {
      missingForRedis.push({ workId, ...entry });
    }
  }

  const redis = getRedis();
  let stillMissing = missingForRedis;
  if (redis && missingForRedis.length > 0) {
    try {
      const keys = missingForRedis.map((m) => m.cacheKey);
      const cached = await redis.mget<Array<number[] | null>>(...keys);
      const nextMissing: typeof missingForRedis = [];
      for (let i = 0; i < missingForRedis.length; i++) {
        const vec = cached[i];
        if (Array.isArray(vec) && vec.length > 0) {
          vectorsByWorkId.set(missingForRedis[i].workId, vec);
          setLocalVector(missingForRedis[i].workId, vec);
        } else {
          nextMissing.push(missingForRedis[i]);
        }
      }
      stillMissing = nextMissing;
    } catch {
      // Proceed with local ONNX computation
    }
  }

  // Bound per-request ONNX CPU work so Oracle A1 Flex stays responsive
  const toEmbed = stillMissing.slice(0, MAX_UNCACHED_PER_REQUEST);
  if (toEmbed.length > 0) {
    const computed = await embedTexts(toEmbed.map((t) => t.text));
    for (let i = 0; i < toEmbed.length; i++) {
      const vec = computed[i];
      if (!vec) continue;
      vectorsByWorkId.set(toEmbed[i].workId, vec);
      setLocalVector(toEmbed[i].workId, vec);
    }
    if (redis) {
      await Promise.all(
        toEmbed.map((item, i) =>
          computed[i]
            ? redis
                .set(item.cacheKey, computed[i], { ex: VECTOR_CACHE_TTL_SEC })
                .catch(() => {})
            : Promise.resolve(),
        ),
      );
    }
  }

  const positiveVectors: number[][] = [];
  for (const p of includedPapers) {
    const v = vectorsByWorkId.get(p.work.id);
    if (v) positiveVectors.push(v);
  }

  // Cold-start fallback: if user hasn't included any paper yet, embed their
  // Research Question / Review Title as the initial positive query centroid!
  if (positiveVectors.length === 0) {
    const querySeed = (project.researchQuestion || project.title).trim();
    if (querySeed) {
      const [queryVec] = await embedTexts([querySeed]);
      if (queryVec) positiveVectors.push(queryVec);
    }
  }

  const negativeVectors: number[][] = [];
  for (const p of excludedPapers) {
    const v = vectorsByWorkId.get(p.work.id);
    if (v) negativeVectors.push(v);
  }

  const candidatePairs: Array<{ id: string; vector: number[] }> = [];
  for (const p of pendingPapers) {
    const v = vectorsByWorkId.get(p.work.id);
    if (v) candidatePairs.push({ id: p.id, vector: v });
  }

  const scores = scoreQueueVectors({
    positiveVectors,
    negativeVectors,
    candidates: candidatePairs,
  });

  return {
    scores,
    positiveSeeds: includedPapers.length,
    negativeSeeds: excludedPapers.length,
    newlyEmbedded: toEmbed.length,
  };
}
