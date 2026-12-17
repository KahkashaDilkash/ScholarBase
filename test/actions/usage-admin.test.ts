/**
 * Admin → Scholar Synth and NetnoKit usage read surfaces.
 *
 * Synth summary reads only the trailing 7-day dateKey window and ignores
 * released (zero) quota rows. NetnoKit summary counts each kind independently
 * with a trailing-7-day window, and each list is filtered by kind, newest first.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, resetFakeDb } from "../fake-prisma";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

const ADMIN = "u-admin";
let session: { id: string } | null = null;
let isAdmin = false;

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: vi.fn(async () => {
    if (!session) throw new Error("Log in to access admin.");
    return session;
  }),
  requireActiveUser: vi.fn(async () => {
    if (!session) throw new Error("Log in to access admin.");
    return session;
  }),
  isUserAdmin: vi.fn(async () => isAdmin),
}));
vi.mock("@/lib/tri-split/modules/registry", () => ({
  revalidateContent: vi.fn(),
  loadContentPage: vi.fn(async () => []),
}));
vi.mock("@/lib/qstash", () => ({ queueNotification: vi.fn(async () => {}) }));
vi.mock("@/lib/notifications", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    notifyUserById: vi.fn(async () => {}),
  };
});

import {
  getAdminNetnoKitSummary,
  getAdminNetnoKitUsage,
  getAdminSynthSummary,
  getAdminSynthUsage,
} from "@/app/actions/admin";
import { getUtcDateKey } from "@/lib/synth/extractor";

const SCHOLAR_A = "u-a";
const SCHOLAR_B = "u-b";
const USER_A = {
  id: SCHOLAR_A,
  name: "Ada Lovelace",
  handle: "ada",
  email: "ada@example.com",
};
const USER_B = {
  id: SCHOLAR_B,
  name: "Alan Turing",
  handle: "alan",
  email: "alan@example.com",
};

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000);

let rowCounter = 0;
function synthRow(overrides: Record<string, unknown> = {}) {
  rowCounter += 1;
  return {
    id: `su_${rowCounter}`,
    userId: SCHOLAR_A,
    dateKey: getUtcDateKey(daysAgo(1)),
    extractionsCount: 1,
    synthesesCount: 0,
    updatedAt: daysAgo(1),
    user: USER_A,
    ...overrides,
  };
}

function netnoRow(overrides: Record<string, unknown> = {}) {
  rowCounter += 1;
  return {
    id: `nk_${rowCounter}`,
    userId: SCHOLAR_A,
    kind: "COLLECT",
    platform: "youtube",
    provider: "youtube-shared",
    commentCount: 250,
    createdAt: daysAgo(1),
    user: USER_A,
    ...overrides,
  };
}

beforeEach(() => {
  resetFakeDb();
  rowCounter = 0;
  session = { id: ADMIN };
  isAdmin = true;
});

describe("getAdminSynthSummary", () => {
  it("sums today and the trailing 7-day window, ignoring zero rows and older days", async () => {
    const today = getUtcDateKey();
    fakeDb.seed("synthUsage", [
      synthRow({
        dateKey: today,
        extractionsCount: 3,
        synthesesCount: 2,
        updatedAt: new Date(),
        user: USER_A,
      }),
      synthRow({
        userId: SCHOLAR_B,
        dateKey: daysAgo(3).toISOString().slice(0, 10),
        extractionsCount: 4,
        synthesesCount: 1,
        updatedAt: daysAgo(3),
        user: USER_B,
      }),
      // Leftover quota row after a released reservation — not usage.
      synthRow({
        userId: SCHOLAR_B,
        dateKey: today,
        extractionsCount: 0,
        synthesesCount: 0,
        updatedAt: new Date(),
        user: USER_B,
      }),
      // Outside the 7-day window.
      synthRow({
        dateKey: getUtcDateKey(daysAgo(10)),
        extractionsCount: 9,
        synthesesCount: 9,
        updatedAt: daysAgo(10),
      }),
    ]);

    const summary = await getAdminSynthSummary();

    expect(summary.today).toEqual({
      extractions: 3,
      syntheses: 2,
      scholars: 1,
    });
    expect(summary.last7Days).toEqual({
      extractions: 7,
      syntheses: 3,
      scholars: 2,
    });
  });

  it("returns zeros for an empty log", async () => {
    const summary = await getAdminSynthSummary();

    expect(summary).toEqual({
      today: { extractions: 0, syntheses: 0, scholars: 0 },
      last7Days: { extractions: 0, syntheses: 0, scholars: 0 },
    });
  });
});

describe("getAdminSynthUsage", () => {
  it("returns active rows newest day first and paginates", async () => {
    fakeDb.seed("synthUsage", [
      synthRow({ dateKey: getUtcDateKey(daysAgo(2)) }),
      synthRow({ dateKey: getUtcDateKey(daysAgo(1)) }),
      synthRow({
        userId: SCHOLAR_B,
        dateKey: getUtcDateKey(daysAgo(1)),
        extractionsCount: 0,
        synthesesCount: 2,
        user: USER_B,
      }),
      synthRow({ extractionsCount: 0, synthesesCount: 0 }),
    ]);

    const firstPage = await getAdminSynthUsage(1, 2);

    expect(firstPage.total).toBe(3);
    expect(firstPage.totalPages).toBe(2);
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.items[0].dateKey >= firstPage.items[1].dateKey).toBe(true);
    expect(firstPage.items[0].user?.handle).toBeTruthy();

    const secondPage = await getAdminSynthUsage(2, 2);
    expect(secondPage.items).toHaveLength(1);
  });

  it("clamps an invalid page to the first page", async () => {
    fakeDb.seed("synthUsage", synthRow());

    const page = await getAdminSynthUsage(Number.NaN);

    expect(page.page).toBe(1);
    expect(page.items).toHaveLength(1);
  });
});

describe("getAdminNetnoKitSummary", () => {
  it("counts collections and exports independently with a 7-day window", async () => {
    fakeDb.seed("netnoKitUsage", [
      netnoRow({ kind: "COLLECT", createdAt: daysAgo(1) }),
      netnoRow({ kind: "COLLECT", createdAt: daysAgo(30) }),
      netnoRow({ kind: "EXPORT", createdAt: daysAgo(2), commentCount: 10 }),
      netnoRow({ kind: "EXPORT", createdAt: daysAgo(10), commentCount: 10 }),
    ]);

    const summary = await getAdminNetnoKitSummary();

    expect(summary.collect).toEqual({ total: 2, last7Days: 1 });
    expect(summary.export).toEqual({ total: 2, last7Days: 1 });
    expect(summary.total).toBe(4);
  });

  it("returns zeros for an empty log", async () => {
    const summary = await getAdminNetnoKitSummary();

    expect(summary).toEqual({
      collect: { total: 0, last7Days: 0 },
      export: { total: 0, last7Days: 0 },
      total: 0,
    });
  });
});

describe("getAdminNetnoKitUsage", () => {
  it("filters by kind, newest first, and paginates", async () => {
    fakeDb.seed("netnoKitUsage", [
      netnoRow({ kind: "COLLECT", createdAt: daysAgo(3) }),
      netnoRow({ kind: "COLLECT", createdAt: daysAgo(2) }),
      netnoRow({ kind: "COLLECT", createdAt: daysAgo(1) }),
      netnoRow({ kind: "EXPORT", provider: "youtube-shared", createdAt: daysAgo(1) }),
    ]);

    const firstPage = await getAdminNetnoKitUsage("COLLECT", 1, 2);

    expect(firstPage.page).toBe(1);
    expect(firstPage.pageSize).toBe(2);
    expect(firstPage.total).toBe(3);
    expect(firstPage.totalPages).toBe(2);
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.items.every((item) => item.kind === "COLLECT")).toBe(true);
    expect(firstPage.items[0].createdAt.getTime()).toBeGreaterThan(
      firstPage.items[1].createdAt.getTime(),
    );

    const secondPage = await getAdminNetnoKitUsage("COLLECT", 2, 2);
    expect(secondPage.items).toHaveLength(1);

    const exports = await getAdminNetnoKitUsage("EXPORT");
    expect(exports.total).toBe(1);
    expect(exports.items[0].kind).toBe("EXPORT");
  });

  it("falls back to Collect for an unknown kind", async () => {
    fakeDb.seed("netnoKitUsage", netnoRow({ kind: "COLLECT" }));

    const page = await getAdminNetnoKitUsage("OTHER" as never);

    expect(page.total).toBe(1);
    expect(page.items[0].kind).toBe("COLLECT");
  });

  it("clamps an invalid page to the first page", async () => {
    fakeDb.seed("netnoKitUsage", netnoRow());

    const page = await getAdminNetnoKitUsage("COLLECT", Number.NaN);

    expect(page.page).toBe(1);
    expect(page.items).toHaveLength(1);
  });

  it("refuses a non-admin before touching the database", async () => {
    isAdmin = false;

    await expect(getAdminSynthSummary()).rejects.toThrow(/Not authorized/i);
    await expect(getAdminSynthUsage()).rejects.toThrow(/Not authorized/i);
    await expect(getAdminNetnoKitSummary()).rejects.toThrow(/Not authorized/i);
    await expect(getAdminNetnoKitUsage()).rejects.toThrow(/Not authorized/i);
  });
});
