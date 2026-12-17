import { reportError } from "@/lib/report-error";

import type { NetnoKitUsageKind } from "@prisma/client";
import prisma from "@/lib/db";

export type NetnoKitUsageInput = {
  userId: string;
  kind: NetnoKitUsageKind;
  platform?: string | null;
  provider?: string | null;
  commentCount: number;
};

/**
 * Record one successful NetnoKit collect/export for the admin usage panel.
 * Best-effort: analytics must never fail a collection the user already paid
 * provider quota for, so a write error is logged and swallowed.
 */
export async function recordNetnoKitUsage(input: NetnoKitUsageInput): Promise<void> {
  try {
    await prisma.netnoKitUsage.create({
      data: {
        userId: input.userId,
        kind: input.kind,
        platform: input.platform ?? null,
        provider: input.provider ?? null,
        commentCount: Math.max(0, Math.trunc(input.commentCount)),
      },
    });
  } catch (error) {
    reportError("[netnokit] failed to record usage", error);
  }
}
