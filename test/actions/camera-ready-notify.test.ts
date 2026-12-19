import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  manuscriptFindUnique: vi.fn(),
  manuscriptUpdate: vi.fn(),
  fileCreate: vi.fn(),
  eventCreate: vi.fn(),
  roleFindMany: vi.fn(),
  transaction: vi.fn(),
  getActiveUser: vi.fn(),
  isUserAdmin: vi.fn(),
  notifyUserById: vi.fn(),
  verifyObject: vi.fn(),
  deleteObject: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  default: {
    manuscript: {
      findUnique: mocks.manuscriptFindUnique,
      update: mocks.manuscriptUpdate,
    },
    editorialRole: { findMany: mocks.roleFindMany },
    manuscriptFile: { create: mocks.fileCreate },
    manuscriptEvent: { create: mocks.eventCreate },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/auth", () => ({
  getActiveUser: mocks.getActiveUser,
  isUserAdmin: mocks.isUserAdmin,
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => ({ allowed: true })),
}));

vi.mock("@/lib/notifications", () => ({
  notifyUserById: mocks.notifyUserById,
}));

vi.mock("@/lib/manuscript-storage", () => ({
  verifyManuscriptObject: mocks.verifyObject,
  deleteManuscriptObject: mocks.deleteObject,
  createManuscriptUploadTicket: vi.fn(),
  isManuscriptObjectPathForUser: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

import { submitCameraReadyAction } from "@/app/actions/manuscripts";

describe("submitCameraReadyAction desk notification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveUser.mockResolvedValue({
      frozen: false,
      user: { id: "u-author", email: "author@example.edu" },
    });
    mocks.manuscriptFindUnique.mockResolvedValue({
      id: "ms-1",
      title: "Optics in Rural Clinics",
      authorId: "u-author",
      venueId: "v-1",
      status: "ACCEPTED_JOURNAL",
      round: 0,
      venue: { name: "Journal of Optics", type: "JOURNAL" },
      edition: null,
    });
    mocks.verifyObject.mockResolvedValue({
      ok: true,
      sizeBytes: 2048,
      sha256: "a".repeat(64),
    });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback({
        manuscriptFile: { create: mocks.fileCreate },
        manuscript: { update: mocks.manuscriptUpdate },
        manuscriptEvent: { create: mocks.eventCreate },
      }),
    );
    mocks.roleFindMany.mockResolvedValue([{ userId: "u-eic" }, { userId: "u-ae" }]);
  });

  it("notifies the venue editorial desk when the author uploads production files", async () => {
    const fd = new FormData();
    fd.set("manuscriptId", "ms-1");
    fd.set("filePath", "users/u-author/manuscripts/final.pdf");
    fd.set("fileName", "final.pdf");
    fd.set("fileSize", "2048");
    fd.set("sha256", "a".repeat(64));
    fd.set("sourceDocxPath", "users/u-author/manuscripts/source.docx");
    fd.set("sourceDocxName", "source.docx");
    fd.set("sourceDocxSize", "2048");
    fd.set("sourceDocxSha256", "a".repeat(64));

    const result = await submitCameraReadyAction({ success: false, message: "" }, fd);

    expect(result.success).toBe(true);
    expect(mocks.notifyUserById).toHaveBeenCalledTimes(2);
    expect(mocks.notifyUserById).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: "u-eic",
        type: "manuscript-status-update",
        targetType: "editorial",
        targetId: "ms-1",
        title: "Production files uploaded: Optics in Rural Clinics",
      }),
    );
  });
});
