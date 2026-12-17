const INTERACTIVE_TEXT_TAGS = new Set(["TEXTAREA", "INPUT", "SELECT"]);

function normalizeWheelDeltaY(event: WheelEvent, container: HTMLElement): number {
  if (event.deltaMode === 1) {
    // DOM_DELTA_LINE: approximate 1 line as 16px.
    return event.deltaY * 16;
  }
  if (event.deltaMode === 2) {
    // DOM_DELTA_PAGE
    return event.deltaY * (container.clientWidth || window.innerWidth || 800);
  }
  return event.deltaY;
}

function isScrollableOverflow(overflow: string): boolean {
  return overflow === "auto" || overflow === "scroll";
}

function canScrollVertically(
  el: HTMLElement,
  style: CSSStyleDeclaration,
  deltaY: number,
): boolean {
  if (!isScrollableOverflow(style.overflowY)) return false;
  if (el.scrollHeight <= el.clientHeight + 2) return false;
  const maxScrollTop = el.scrollHeight - el.clientHeight;
  return deltaY > 0 ? el.scrollTop < maxScrollTop - 1 : el.scrollTop > 1;
}

function canScrollHorizontally(
  el: HTMLElement,
  style: CSSStyleDeclaration,
  deltaPx: number,
): boolean {
  if (!isScrollableOverflow(style.overflowX)) return false;
  if ((style.scrollSnapType ?? "").includes("mandatory")) return false;
  if (el.scrollWidth <= el.clientWidth + 1) return false;
  const maxScrollLeft = el.scrollWidth - el.clientWidth;
  return deltaPx > 0 ? el.scrollLeft < maxScrollLeft - 1 : el.scrollLeft > 1;
}

/**
 * Translates plain vertical mouse-wheel deltas (`deltaY` with `deltaX === 0`)
 * into horizontal scrolling when hovering an `overflow-x: auto|scroll`
 * container that has remaining horizontal scroll room in that direction.
 *
 * Vertical scrolling stays untouched:
 * - Touchpad / 2D gestures (`deltaX !== 0`) are ignored.
 * - Elements that can scroll vertically in the wheel direction take priority.
 * - Once a horizontal container reaches its start/end edge, the event is left
 *   unhandled so the page continues scrolling vertically.
 */
export function handleHorizontalWheel(event: WheelEvent): boolean {
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.deltaY === 0 ||
    event.deltaX !== 0
  ) {
    return false;
  }

  const target = event.target;
  if (!(target instanceof Element)) return false;

  if (target.closest("textarea, input, select")) {
    return false;
  }

  let current: HTMLElement | null =
    target instanceof HTMLElement ? target : target.parentElement;

  while (
    current &&
    current !== document.documentElement &&
    current !== document.body
  ) {
    if (INTERACTIVE_TEXT_TAGS.has(current.tagName)) {
      return false;
    }

    const style = window.getComputedStyle(current);

    if (canScrollVertically(current, style, event.deltaY)) {
      return false;
    }

    const deltaPx = normalizeWheelDeltaY(event, current);
    if (canScrollHorizontally(current, style, deltaPx)) {
      event.preventDefault();
      if (typeof current.scrollBy === "function") {
        current.scrollBy({ left: deltaPx, behavior: "instant" as ScrollBehavior });
      } else {
        current.scrollLeft += deltaPx;
      }
      return true;
    }

    // Never escape out of a modal <dialog> or top-layer [popover] into
    // horizontal containers behind it.
    if (current.tagName === "DIALOG" || current.hasAttribute("popover")) {
      return false;
    }

    current = current.parentElement;
  }

  return false;
}

export function attachHorizontalWheelScroll(target: Document = document): () => void {
  const onWheel = (event: WheelEvent) => {
    handleHorizontalWheel(event);
  };
  target.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    target.removeEventListener("wheel", onWheel);
  };
}
