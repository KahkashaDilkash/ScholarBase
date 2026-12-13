"use client";

import { ChevronDown } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import type { FilterField } from "@/lib/list-filters/types";

const PANEL_WIDTH = 288;
const VIEWPORT_GUTTER = 8;

/**
 * One filter chip that opens a multi-select panel.
 *
 * The panel is a native `popover`: the browser puts it in the top layer, so it
 * is never clipped by the horizontally scrolling chip strip and never stacks
 * under a neighbouring chip or the Clear all button. Light dismiss, Escape and
 * click-outside come from the platform. On phones the same panel becomes a
 * bottom sheet; on desktop it is anchored under its trigger with fixed
 * coordinates (the popover is viewport-positioned, so scroll/resize re-places
 * it). Native checkboxes carry the selection semantics.
 */
export function FilterMenu({
  field,
  selected,
  onToggle,
}: {
  field: FilterField;
  selected: readonly string[];
  onToggle: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [isSheet, setIsSheet] = useState(false);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const count = selected.length;

  const place = () => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === "undefined") return;
    const narrow =
      window.matchMedia?.("(max-width: 639px)").matches ??
      window.innerWidth < 640;
    setIsSheet(narrow);
    if (narrow) {
      setPanelStyle({});
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(PANEL_WIDTH, window.innerWidth - VIEWPORT_GUTTER * 2);
    const left = Math.max(
      VIEWPORT_GUTTER,
      Math.min(rect.left, window.innerWidth - width - VIEWPORT_GUTTER),
    );
    const top = Math.max(
      VIEWPORT_GUTTER,
      Math.min(rect.bottom + 8, window.innerHeight - 120),
    );
    setPanelStyle({ top, left, width });
  };

  const openPanel = () => {
    place();
    setOpen(true);
  };

  // Open the native popover (top layer) and mirror its light-dismiss close
  // back into React state. Engines without the API (jsdom) render the panel
  // inline and rely on the listeners below.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !open) return;
    if (typeof panel.showPopover === "function") {
      try {
        if (!panel.matches(":popover-open")) panel.showPopover();
      } catch {
        // Already open or unsupported: the panel stays rendered.
      }
    }
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "closed") setOpen(false);
    };
    panel.addEventListener("toggle", onToggle);
    return () => panel.removeEventListener("toggle", onToggle);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  // The sheet covers the page on phones: lock the document behind it so a
  // swipe inside the list scrolls the options, not the page.
  useEffect(() => {
    if (!open || !isSheet) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, isSheet]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="true"
        onClick={() => (open ? setOpen(false) : openPanel())}
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold sm:text-sm transition max-sm:min-h-9 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
          count > 0
            ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-900/60"
            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        }`}
      >
        {field.label}
        {count > 0 && (
          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-xs leading-none text-white">
            {count}
          </span>
        )}
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          popover="auto"
          role="group"
          aria-label={field.label}
          style={isSheet ? undefined : panelStyle}
          className={`border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
            isSheet
              ? "inset-x-0 bottom-0 top-auto m-0 max-h-[75vh] w-full overflow-y-auto overscroll-contain rounded-t-2xl pb-4 backdrop:bg-slate-900/40"
              : "m-0 max-h-80 overflow-y-auto rounded-2xl"
          }`}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-white px-2 py-1.5 dark:bg-slate-900 max-sm:border-b max-sm:border-slate-200 max-sm:dark:border-slate-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 sm:text-sm dark:text-slate-400">
              {field.label}
            </p>
            <button
              type="button"
              onClick={close}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-blue-600 transition hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:text-blue-300 dark:hover:text-blue-200"
            >
              Done
            </button>
          </div>
          <ul>
            {field.options.map((option) => {
              const checked = selected.includes(option.value);
              return (
                <li key={option.value}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 text-sm transition max-sm:py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggle(option.value)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500/40 dark:border-slate-600 dark:bg-slate-800"
                    />
                    <span>
                      <span className="block font-medium text-slate-800 dark:text-slate-100">
                        {option.label}
                      </span>
                      {option.description && (
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
