"use client";

import type { ReactNode } from "react";

import { InfoTooltip } from "@/components/ui/InfoTooltip";

/**
 * The one field label used by every form control.
 *
 * Optionality is marked in the visible label, not only in the tooltip: a
 * tooltip needs hover and is invisible on touch, so a field that says nothing
 * would look required. Required fields carry no marker (the default), which
 * keeps the common case quiet.
 */
export function FieldLabel({
  htmlFor,
  children,
  optional = false,
  required = false,
  tip,
  className = "",
}: {
  htmlFor?: string;
  children: ReactNode;
  optional?: boolean;
  /** Shows a visible required marker (only when the control is actually required). */
  required?: boolean;
  tip?: string;
  className?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={["sb-label", className].filter(Boolean).join(" ")}
    >
      {children}
      {required ? (
        <span aria-hidden="true" className="text-rose-500">
          *
        </span>
      ) : null}
      {optional ? (
        <span className="font-normal text-slate-400">(Optional)</span>
      ) : null}
      {tip ? <InfoTooltip message={tip} /> : null}
    </label>
  );
}
