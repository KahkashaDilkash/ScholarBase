import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { captureExceptionMock, captureMessageMock } = vi.hoisted(() => ({
  captureExceptionMock: vi.fn(),
  captureMessageMock: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: captureExceptionMock,
  captureMessage: captureMessageMock,
}));

import { reportError } from "@/lib/report-error";

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  captureExceptionMock.mockClear();
  captureMessageMock.mockClear();
  consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

describe("reportError", () => {
  it("logs with the exact original arguments and captures a thrown Error", () => {
    const error = new Error("boom");
    const context = { action: "vote", entityId: "abc" };

    reportError("[test] failed:", error, context);

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith("[test] failed:", error, context);
    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    expect(captureExceptionMock).toHaveBeenCalledWith(error);
    expect(captureMessageMock).not.toHaveBeenCalled();
  });

  it("finds an Error among later arguments too", () => {
    const error = new Error("provider rejected");

    reportError("Failed to send email:", { status: 500 }, error);

    expect(captureExceptionMock).toHaveBeenCalledWith(error);
    expect(captureMessageMock).not.toHaveBeenCalled();
  });

  it("captures a message with context when no Error instance is present", () => {
    const details = { field: "email", reason: "invalid" };

    reportError("Malformed payload:", details, "retry later");

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "Malformed payload:",
      details,
      "retry later",
    );
    expect(captureExceptionMock).not.toHaveBeenCalled();
    expect(captureMessageMock).toHaveBeenCalledTimes(1);
    const [message, options] = captureMessageMock.mock.calls[0];
    expect(message).toContain("Malformed payload:");
    expect(message).toContain('{"field":"email","reason":"invalid"}');
    expect(message).toContain("retry later");
    expect(options).toEqual({ level: "error" });
  });

  it("does not throw on circular, undefined or unserializable values", () => {
    const circular: Record<string, unknown> = { kind: "loop" };
    circular.self = circular;
    const hostile = {
      toJSON() {
        throw new Error("cannot serialise");
      },
      toString() {
        throw new Error("cannot stringify");
      },
    };

    expect(() =>
      reportError(
        "Unserializable failure:",
        circular,
        undefined,
        Symbol("marker"),
        BigInt(10),
        hostile,
      ),
    ).not.toThrow();

    expect(captureMessageMock).toHaveBeenCalledTimes(1);
    const [message] = captureMessageMock.mock.calls[0];
    expect(typeof message).toBe("string");
    expect(message).toContain("Unserializable failure:");
    expect(message).toContain("[unserializable]");
  });

  it("serialises plain object context into the message", () => {
    reportError("Context:", { message: "plain object detail" });

    expect(captureMessageMock).toHaveBeenCalledWith(
      expect.stringContaining("plain object detail"),
      { level: "error" },
    );
  });
});
