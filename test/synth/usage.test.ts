import { describe, expect, it, vi } from "vitest";

const { upsertMock, updateManyMock, transactionMock } = vi.hoisted(() => {
  const upsertMock = vi.fn();
  const updateManyMock = vi.fn();
  const transactionMock = vi.fn(async (callback: (tx: unknown) => unknown) =>
    callback({
      synthUsage: {
        upsert: upsertMock,
        updateMany: updateManyMock,
      },
    }),
  );
  return { upsertMock, updateManyMock, transactionMock };
});

vi.mock("@/lib/db", () => ({
  default: {
    $transaction: transactionMock,
    synthUsage: { updateMany: updateManyMock },
  },
}));

import {
  releaseSharedExtraction,
  reserveSharedExtraction,
} from "@/lib/synth/usage";

describe("Scholar Synth shared extraction usage", () => {
  it("reserves one slot atomically below the daily limit", async () => {
    updateManyMock.mockResolvedValue({ count: 1 });

    await expect(
      reserveSharedExtraction({ userId: "u1", dateKey: "2026-12-14" }),
    ).resolves.toBe(true);

    expect(upsertMock).toHaveBeenCalledWith({
      where: { userId_dateKey: { userId: "u1", dateKey: "2026-12-14" } },
      create: { userId: "u1", dateKey: "2026-12-14", extractionsCount: 0 },
      update: {},
    });
    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        userId: "u1",
        dateKey: "2026-12-14",
        extractionsCount: { lt: 15 },
      },
      data: { extractionsCount: { increment: 1 } },
    });
  });

  it("reports exhaustion without incrementing", async () => {
    updateManyMock.mockResolvedValue({ count: 0 });

    await expect(
      reserveSharedExtraction({ userId: "u1", dateKey: "2026-12-14" }),
    ).resolves.toBe(false);
  });

  it("releases a failed reservation", async () => {
    updateManyMock.mockResolvedValue({ count: 1 });

    await releaseSharedExtraction({ userId: "u1", dateKey: "2026-12-14" });

    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        userId: "u1",
        dateKey: "2026-12-14",
        extractionsCount: { gt: 0 },
      },
      data: { extractionsCount: { decrement: 1 } },
    });
  });
});
