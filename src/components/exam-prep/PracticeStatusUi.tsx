"use client";

import { RotateCcw } from "lucide-react";
import type { LocalPracticeStatus } from "@/lib/exam-prep/local-progress";

export function PracticeStatusBadge({
  status,
}: {
  status: LocalPracticeStatus | null;
}) {
  if (status === "solved" || status === "attempted") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        title="Practiced on this browser"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
        {status === "solved" ? "Solved" : "Attempted"}
      </span>
    );
  }
  if (status === "revise") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
        title="Marked for revision on this browser"
      >
        <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
        Revise Again
      </span>
    );
  }
  return null;
}

export function PracticeStatusControls({
  status,
  onChange,
}: {
  status: LocalPracticeStatus | null;
  onChange: (next: LocalPracticeStatus | null) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange(status === "solved" ? "attempted" : "solved")}
        className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
          status === "solved"
            ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200"
            : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        }`}
      >
        {status === "solved" ? "Marked Solved ✓" : "Mark Solved"}
      </button>
      <button
        type="button"
        onClick={() => onChange(status === "revise" ? "attempted" : "revise")}
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
          status === "revise"
            ? "border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
            : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        }`}
      >
        <RotateCcw className="h-3 w-3" />
        Revise Again
      </button>
    </div>
  );
}

