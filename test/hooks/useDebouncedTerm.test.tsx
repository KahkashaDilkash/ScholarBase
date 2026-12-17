/**
 * @vitest-environment jsdom
 *
 * `useDebouncedTerm` is the single debounce behind every search bar. This
 * locks the shared 300 ms window, the minimum-length floor, the explicit
 * submit bypass, and the seeded server-rendered term.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import {
  SEARCH_DEBOUNCE_MS,
  useDebouncedTerm,
} from "@/hooks/useDebouncedTerm";

function Host({
  value,
  enabled = true,
  initial,
  minLength,
}: {
  value: string;
  enabled?: boolean;
  initial?: string;
  minLength?: number;
}) {
  const { appliedQuery, isDebouncing, flush, clear } = useDebouncedTerm(
    value,
    { enabled, initial, minLength },
  );
  return (
    <>
      <button type="button" id="flush" onClick={flush}>
        flush
      </button>
      <button type="button" id="clear" onClick={clear}>
        clear
      </button>
      <span data-testid="state">
        {`${appliedQuery}|${isDebouncing ? "debouncing" : "idle"}`}
      </span>
    </>
  );
}

describe("useDebouncedTerm", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const draw = (props: Parameters<typeof Host>[0]) =>
    act(() => {
      root.render(<Host {...props} />);
    });

  const state = () =>
    container.querySelector('[data-testid="state"]')!.textContent;

  const waitDebounce = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    });

  const click = (selector: string) =>
    act(() => {
      container
        .querySelector(selector)!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
    });

  it("applies the trimmed term only after the shared 300 ms window", async () => {
    draw({ value: "  demo  " });
    expect(state()).toBe("|debouncing");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1);
    });
    expect(state()).toBe("|debouncing");

    await waitDebounce();
    expect(state()).toBe("demo|idle");
  });

  it("never applies a term below the floor", async () => {
    draw({ value: "ab" });
    expect(state()).toBe("|idle");
    await waitDebounce();
    expect(state()).toBe("|idle");
  });

  it("honours a caller-specific minimum length", async () => {
    draw({ value: "ab", minLength: 2 });
    expect(state()).toBe("|debouncing");
    await waitDebounce();
    expect(state()).toBe("ab|idle");
  });

  it("seeds the settled term from the server-rendered initial value", () => {
    draw({ value: "genomics", initial: "genomics" });
    expect(state()).toBe("genomics|idle");
  });

  it("applies immediately on flush, skipping the debounce", () => {
    draw({ value: "demo" });
    click("#flush");
    expect(state()).toBe("demo|idle");
  });

  it("drops the settled term on clear once the caller clears the input", () => {
    draw({ value: "genomics", initial: "genomics" });
    click("#clear");
    draw({ value: "" });
    expect(state()).toBe("|idle");
  });

  it("stays idle while disabled and debounces once enabled", async () => {
    draw({ value: "demo", enabled: false });
    await waitDebounce();
    expect(state()).toBe("|idle");

    draw({ value: "demo", enabled: true });
    expect(state()).toBe("|debouncing");
    await waitDebounce();
    expect(state()).toBe("demo|idle");
  });
});
