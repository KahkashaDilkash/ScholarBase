/**
 * True when a Server Action request carried an action id the server build does
 * not know.
 *
 * Action ids are generated per build, so this means the browser is running a
 * bundle from a different deployment than the server that answered: a tab left
 * open across a redeploy, a cached document referencing old chunks, or several
 * app instances on different builds behind one host. Retrying the action can
 * never succeed; only loading the current bundle (a full reload) can.
 */
export function isStaleServerActionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    message.includes("was not found on the server") ||
    message.includes("Failed to find Server Action")
  );
}

/**
 * Wraps a form Server Action invocation on the client so unexpected transport
 * or stale-deploy errors return an inline `{ success: false, message }` object
 * without unmounting the form or losing user input, while letting Next.js
 * navigation/redirect errors propagate normally.
 */
export async function runResilientFormAction<T extends { success: boolean; message: string }>(
  invoke: () => Promise<T>,
  messages: { stale: string; fallback: string },
): Promise<T | { success: false; message: string }> {
  try {
    return await invoke();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      typeof (error as { digest?: unknown }).digest === "string" &&
      (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    return {
      success: false,
      message: isStaleServerActionError(error) ? messages.stale : messages.fallback,
    };
  }
}
