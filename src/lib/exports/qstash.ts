import { reportError } from "@/lib/report-error";

import "server-only";

import { Client } from "@upstash/qstash";
import { requireEnv } from "@/lib/env";

export async function queueExportJob(jobId: string): Promise<void> {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) throw new Error("NEXT_PUBLIC_SITE_URL is not configured.");

  let destination: URL;
  try {
    destination = new URL(siteUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SITE_URL must be a valid URL.");
  }

  if (["localhost", "127.0.0.1", "::1"].includes(destination.hostname)) {
    if (process.env.NODE_ENV === "development") {
      // Keep local development asynchronous too. The Node dev server remains
      // alive after the request, so large exports can finish in the background
      // while the client polls the ExportJob status.
      const { processExportJob } = await import("@/lib/exports/processor");
      void processExportJob(jobId).catch((error) => {
        reportError("[survey-export] background export failed", error);
      });
      return;
    }
    throw new Error("QStash destination must be publicly reachable in production.");
  }

  await new Client({ token: requireEnv("QSTASH_TOKEN") }).publishJSON({
    url: `${destination.toString().replace(/\/$/, "")}/api/jobs/export`,
    body: { jobId },
    retries: 3,
  });
}
