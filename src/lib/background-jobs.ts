/**
 * Process-wide exclusive guard for CPU-heavy background jobs.
 *
 * `output: "standalone"` gives the deployment exactly one `node server.js`
 * process, and every Coolify scheduled task reaches it over HTTP on the same
 * process. PDF extraction (PDF.js inside `unpdf`) and ONNX embedding batches
 * each saturate the box while they run, and a page request that cannot get CPU
 * is killed by Cloudflare at 100 s (error 524). So only one heavy job may be
 * inside the process at a time.
 *
 * A refused run is safe to skip: every caller is a cursor/lock based scheduled
 * task, so the next tick picks up the same work.
 *
 * The state lives on `globalThis` because Next.js bundles server code per
 * route: a module-scoped Set can be instantiated once per bundle and would
 * never see a job started by a different route. `Symbol.for` keeps the key
 * stable across bundles and HMR re-evaluation.
 */
type HeavyJobRegistry = { active: Set<string> };

const REGISTRY_KEY = Symbol.for("scholarbase.heavy-job-guard");

function registry(): HeavyJobRegistry {
  const host = globalThis as typeof globalThis & {
    [REGISTRY_KEY]?: HeavyJobRegistry;
  };
  host[REGISTRY_KEY] ??= { active: new Set<string>() };
  return host[REGISTRY_KEY];
}

/**
 * Claims the queue for one heavy job.
 *
 * `slot` is a worker-shard id. Scheduled production callers pass nothing and
 * keep the strict single-job guard; local sharded runs pass a slot so several
 * workers of the *same* job can run at once, never alongside another job and
 * never twice on the same slot.
 *
 * @returns a release function, or `null` when another heavy job already holds
 * it. Callers must release in a `finally` so a thrown error cannot wedge the
 * guard until the process restarts.
 */
export function tryAcquireHeavyJob(
  name: string,
  slot?: number,
): (() => void) | null {
  const { active } = registry();
  const key = slot === undefined ? name : `${name}#${slot}`;
  if (active.size > 0) {
    const onlySameJobShards =
      slot !== undefined &&
      [...active].every((entry) => entry.startsWith(`${name}#`));
    if (!onlySameJobShards || active.has(key)) {
      return null;
    }
  }
  active.add(key);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    active.delete(key);
  };
}

/** Name of the job currently holding the guard, or `null` when it is free. */
export function currentHeavyJob(): string | null {
  return registry().active.values().next().value ?? null;
}
