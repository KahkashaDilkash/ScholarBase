import { describe, expect, it } from "vitest";

import {
  isStaleServerActionError,
  runResilientFormAction,
} from "@/lib/server-action-error";

describe("isStaleServerActionError", () => {
  it("recognises the server's not-found response", () => {
    expect(
      isStaleServerActionError(
        new Error(
          'Server action "70da6a4395dd48faacd91f7068bb573f43fd6593" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action',
        ),
      ),
    ).toBe(true);
  });

  it("recognises the client manifest message", () => {
    expect(isStaleServerActionError(new Error("Failed to find Server Action"))).toBe(true);
  });

  it("ignores unrelated errors", () => {
    expect(isStaleServerActionError(new Error("Too many requests."))).toBe(false);
    expect(isStaleServerActionError(null)).toBe(false);
    expect(isStaleServerActionError(undefined)).toBe(false);
  });
});

describe("runResilientFormAction", () => {
  const messages = {
    stale: "App updated; reload and submit again.",
    fallback: "Temporary connection error.",
  };

  it("returns stale message when Server Action build mismatches", async () => {
    const result = await runResilientFormAction(
      async () => {
        throw new Error("Failed to find Server Action");
      },
      messages,
    );
    expect(result).toEqual({ success: false, message: messages.stale });
  });

  it("returns fallback message for transient errors instead of crashing the form", async () => {
    const result = await runResilientFormAction(
      async () => {
        throw new Error("502 Bad Gateway");
      },
      messages,
    );
    expect(result).toEqual({ success: false, message: messages.fallback });
  });

  it("rethrows Next.js redirect signals cleanly", async () => {
    const redirectErr = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    await expect(
      runResilientFormAction(async () => {
        throw redirectErr;
      }, messages),
    ).rejects.toThrow("NEXT_REDIRECT");
  });
});
