import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, resetFakeDb } from "../fake-prisma";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

import { recordNetnoKitUsage } from "@/lib/netnokit/usage";

beforeEach(() => {
  resetFakeDb();
  vi.restoreAllMocks();
});

describe("recordNetnoKitUsage", () => {
  it("stores one usage row with the clamped comment count", async () => {
    await recordNetnoKitUsage({
      userId: "u-1",
      kind: "COLLECT",
      platform: "youtube",
      provider: "youtube-shared",
      commentCount: 42.9,
    });

    const rows = fakeDb.rows("netnoKitUsage");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: "u-1",
      kind: "COLLECT",
      platform: "youtube",
      provider: "youtube-shared",
      commentCount: 42,
    });
  });

  it("defaults missing platform/provider and negative counts to safe values", async () => {
    await recordNetnoKitUsage({
      userId: "u-1",
      kind: "EXPORT",
      commentCount: -5,
    });

    expect(fakeDb.rows("netnoKitUsage")[0]).toMatchObject({
      platform: null,
      provider: null,
      commentCount: 0,
    });
  });

  it("swallows a write failure so analytics never breaks a collection", async () => {
    vi.spyOn(fakeDb.client.netnoKitUsage, "create").mockRejectedValueOnce(
      new Error("db down"),
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      recordNetnoKitUsage({
        userId: "u-1",
        kind: "COLLECT",
        commentCount: 1,
      }),
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalled();
  });
});
