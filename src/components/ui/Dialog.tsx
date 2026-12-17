"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The one overlay primitive for Scholar Synth surfaces.
 *
 * Backed by a native `<dialog>` + `showModal()`: the platform supplies the
 * top-layer stacking (above the sticky navbar), the focus trap, Escape
 * dismissal and focus return. The `backdrop:` variants style the scrim, and a
 * click that lands on the dialog itself (the backdrop area) closes it.
 */
export function Dialog({
  open,
  onClose,
  children,
  className = "",
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Extra classes for the `<dialog>` element (size, position, radius). */
  className?: string;
  /** Accessible name when the content has no visible heading of its own. */
  label?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={label}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className={`z-modal bg-transparent p-0 backdrop:bg-slate-950/60 backdrop:backdrop-blur-xs ${className}`.trim()}
    >
      {open ? children : null}
    </dialog>
  );
}
