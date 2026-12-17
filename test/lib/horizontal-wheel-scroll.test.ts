/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachHorizontalWheelScroll,
  handleHorizontalWheel,
} from "@/lib/horizontal-wheel-scroll";

function mockLayout(
  el: HTMLElement,
  props: {
    clientWidth?: number;
    scrollWidth?: number;
    clientHeight?: number;
    scrollHeight?: number;
    scrollLeft?: number;
    scrollTop?: number;
    overflowX?: string;
    overflowY?: string;
    scrollSnapType?: string;
  },
) {
  let scrollLeft = props.scrollLeft ?? 0;
  let scrollTop = props.scrollTop ?? 0;

  Object.defineProperty(el, "clientWidth", {
    configurable: true,
    value: props.clientWidth ?? 200,
  });
  Object.defineProperty(el, "scrollWidth", {
    configurable: true,
    value: props.scrollWidth ?? 200,
  });
  Object.defineProperty(el, "clientHeight", {
    configurable: true,
    value: props.clientHeight ?? 40,
  });
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    value: props.scrollHeight ?? 40,
  });
  Object.defineProperty(el, "scrollLeft", {
    configurable: true,
    get: () => scrollLeft,
    set: (v: number) => {
      scrollLeft = v;
    },
  });
  Object.defineProperty(el, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (v: number) => {
      scrollTop = v;
    },
  });

  el.style.overflowX = props.overflowX ?? "visible";
  el.style.overflowY = props.overflowY ?? "visible";
  if (props.scrollSnapType) {
    el.style.scrollSnapType = props.scrollSnapType;
  }
}

function makeWheelEvent(
  target: EventTarget,
  init: Partial<WheelEventInit> = {},
): WheelEvent {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    deltaY: 60,
    deltaX: 0,
    ...init,
  });
  Object.defineProperty(event, "target", { configurable: true, value: target });
  return event;
}

describe("handleHorizontalWheel", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("scrolls an overflowing horizontal container when using a vertical mouse wheel", () => {
    const scroller = document.createElement("div");
    const chip = document.createElement("button");
    scroller.appendChild(chip);
    document.body.appendChild(scroller);

    mockLayout(scroller, {
      clientWidth: 300,
      scrollWidth: 600,
      scrollLeft: 0,
      overflowX: "auto",
      overflowY: "auto", // browsers compute overflow-y: auto when overflow-x: auto
    });

    const event = makeWheelEvent(chip, { deltaY: 80 });
    const handled = handleHorizontalWheel(event);

    expect(handled).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(scroller.scrollLeft).toBe(80);
  });

  it("normalizes line-based wheel deltas to pixels", () => {
    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    mockLayout(scroller, {
      clientWidth: 300,
      scrollWidth: 600,
      scrollLeft: 0,
      overflowX: "auto",
    });

    const event = makeWheelEvent(scroller, { deltaY: 3, deltaMode: 1 });
    expect(handleHorizontalWheel(event)).toBe(true);
    expect(scroller.scrollLeft).toBe(48);
  });

  it("does not intercept vertical scroll when there is no horizontal overflow", () => {
    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    mockLayout(scroller, {
      clientWidth: 300,
      scrollWidth: 300,
      overflowX: "auto",
    });

    const event = makeWheelEvent(scroller, { deltaY: 60 });
    expect(handleHorizontalWheel(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it("lets vertical page scroll resume once the horizontal edge is reached", () => {
    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    mockLayout(scroller, {
      clientWidth: 300,
      scrollWidth: 600,
      scrollLeft: 300, // already at right edge
      overflowX: "auto",
    });

    const scrollDown = makeWheelEvent(scroller, { deltaY: 60 });
    expect(handleHorizontalWheel(scrollDown)).toBe(false);
    expect(scrollDown.defaultPrevented).toBe(false);

    const scrollUp = makeWheelEvent(scroller, { deltaY: -60 });
    expect(handleHorizontalWheel(scrollUp)).toBe(true);
    expect(scrollUp.defaultPrevented).toBe(true);
    expect(scroller.scrollLeft).toBe(240);
  });

  it("ignores touchpad / 2D wheel events that already include deltaX", () => {
    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    mockLayout(scroller, {
      clientWidth: 300,
      scrollWidth: 600,
      overflowX: "auto",
    });

    const event = makeWheelEvent(scroller, { deltaX: 25, deltaY: 40 });
    expect(handleHorizontalWheel(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(scroller.scrollLeft).toBe(0);
  });

  it("preserves vertical scrolling inside vertically scrollable containers", () => {
    const outer = document.createElement("div");
    const inner = document.createElement("div");
    outer.appendChild(inner);
    document.body.appendChild(outer);

    mockLayout(outer, {
      clientWidth: 300,
      scrollWidth: 600,
      overflowX: "auto",
    });
    mockLayout(inner, {
      clientHeight: 100,
      scrollHeight: 400,
      scrollTop: 0,
      overflowY: "auto",
    });

    const event = makeWheelEvent(inner, { deltaY: 50 });
    expect(handleHorizontalWheel(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(outer.scrollLeft).toBe(0);
  });

  it("ignores mandatory scroll-snap carousels so page vertical scroll stays smooth", () => {
    const carousel = document.createElement("div");
    document.body.appendChild(carousel);
    mockLayout(carousel, {
      clientWidth: 300,
      scrollWidth: 900,
      overflowX: "auto",
      scrollSnapType: "x mandatory",
    });

    const event = makeWheelEvent(carousel, { deltaY: 60 });
    expect(handleHorizontalWheel(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it("does not escape a popover or textarea into an ancestor horizontal bar", () => {
    const scroller = document.createElement("div");
    const popover = document.createElement("div");
    popover.setAttribute("popover", "auto");
    const item = document.createElement("div");
    popover.appendChild(item);
    scroller.appendChild(popover);

    const textarea = document.createElement("textarea");
    scroller.appendChild(textarea);
    document.body.appendChild(scroller);

    mockLayout(scroller, {
      clientWidth: 300,
      scrollWidth: 600,
      overflowX: "auto",
    });

    expect(handleHorizontalWheel(makeWheelEvent(item, { deltaY: 40 }))).toBe(false);
    expect(handleHorizontalWheel(makeWheelEvent(textarea, { deltaY: 40 }))).toBe(
      false,
    );
  });

  it("attaches a non-passive wheel listener and cleans it up", () => {
    const addSpy = vi.spyOn(document, "addEventListener");
    const removeSpy = vi.spyOn(document, "removeEventListener");

    const detach = attachHorizontalWheelScroll(document);
    expect(addSpy).toHaveBeenCalledWith("wheel", expect.any(Function), {
      passive: false,
    });

    detach();
    expect(removeSpy).toHaveBeenCalledWith("wheel", expect.any(Function));
  });
});
