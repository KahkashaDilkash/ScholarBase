import prisma from "@/lib/db";
import { MAX_SHARED_SYNTH_EXTRACTIONS_PER_DAY } from "./constants";

export async function reserveSharedExtraction(params: {
  userId: string;
  dateKey: string;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.synthUsage.upsert({
      where: { userId_dateKey: params },
      create: { ...params, extractionsCount: 0 },
      update: {},
    });

    const updated = await tx.synthUsage.updateMany({
      where: {
        userId: params.userId,
        dateKey: params.dateKey,
        extractionsCount: { lt: MAX_SHARED_SYNTH_EXTRACTIONS_PER_DAY },
      },
      data: { extractionsCount: { increment: 1 } },
    });

    return updated.count === 1;
  });
}

export async function releaseSharedExtraction(params: {
  userId: string;
  dateKey: string;
}): Promise<void> {
  await prisma.synthUsage.updateMany({
    where: {
      userId: params.userId,
      dateKey: params.dateKey,
      extractionsCount: { gt: 0 },
    },
    data: { extractionsCount: { decrement: 1 } },
  });
}
