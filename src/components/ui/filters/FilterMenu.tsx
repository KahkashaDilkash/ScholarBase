"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { FilterField } from "@/lib/list-filters/types";

/**
 * One filter chip that opens a multi-select panel.
 *
 * A popover on desktop, a bottom sheet on mobile (same markup, responsive
 * classes). Native checkboxes carry the selection semantics and keyboard
 * behaviour; Escape closes and returns focus to the trigger.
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
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const count = selected.length;

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  // The panel is a full-width bottom sheet on phones: lock the page behind it
  // so a swipe inside the list scrolls the options, not the document.
  useEffect(() => {
    if (!open) return;
    const narrow =
      window.matchMedia?.("(max-width: 639px)").matches ??
      window.innerWidth < 640;
    if (!narrow) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="true"
        onClick={() => setOpen((current) => !current)}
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
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="hidden max-sm:fixed max-sm:inset-0 max-sm:z-30 max-sm:block max-sm:bg-slate-900/40"
          />
          <div
            id={panelId}
            role="group"
            aria-label={field.label}
            className="z-40 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[75vh] max-sm:overflow-y-auto max-sm:overscroll-contain max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:pb-4 sm:absolute sm:left-0 sm:top-full sm:mt-2 sm:max-h-80 sm:w-72 sm:overflow-y-auto"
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
        </>
      )}
    </div>
  );
}
