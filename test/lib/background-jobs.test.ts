import { describe, expect, it } from "vitest";

import {
  currentHeavyJob,
  tryAcquireHeavyJob,
} from "@/lib/background-jobs";

/**
 * The guard is the only thing stopping PDF extraction and ONNX embedding from
 * running at the same time inside the single standalone `node server.js`
 * process, which is what starved page requests into Cloudflare 524s.
 */
describe("heavy background job guard", () => {
  it("lets exactly one job hold the queue and reports its name", () => {
    const release = tryAcquireHeavyJob("embed-content");

    expect(release).toBeTypeOf("function");
    expect(currentHeavyJob()).toBe("embed-content");
    expect(tryAcquireHeavyJob("enrich-synth-papers")).toBeNull();

    release?.();
  });

  it("frees the queue on release and ignores a double release", () => {
    const release = tryAcquireHeavyJob("enrich-synth-papers");
    expect(release).not.toBeNull();

    release?.();
    release?.();

    expect(currentHeavyJob()).toBeNull();
    const next = tryAcquireHeavyJob("embed-content");
    expect(next).toBeTypeOf("function");
    next?.();
  });

  it("frees the queue when the job throws, so one failure cannot wedge crons", () => {
    const run = () => {
      const release = tryAcquireHeavyJob("enrich-synth-papers");
      try {
        throw new Error("PDF walk exploded");
      } finally {
        release?.();
      }
    };

    expect(run).toThrow("PDF walk exploded");
    expect(currentHeavyJob()).toBeNull();
  });
});
