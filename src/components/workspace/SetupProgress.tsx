"use client";

import { Check } from "lucide-react";
import { Fragment } from "react";

export type SetupProgressStep = {
  id: string;
  label: string;
  description: string;
  complete?: boolean;
};

export function SetupProgress({
  steps,
  current,
  onSelect,
}: {
  steps: readonly SetupProgressStep[];
  current: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav aria-label="Setup progress" className="sb-card p-3 sm:p-4">
      <ol className="grid grid-cols-3 items-center gap-1 sm:flex sm:gap-2">
        {steps.map((step, index) => {
          const active = current === step.id;
          return (
            <Fragment key={step.id}>
              <li className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onSelect(step.id)}
                aria-current={active ? "step" : undefined}
                className={`flex min-h-16 w-full min-w-0 flex-col items-start gap-1 rounded-xl px-2 py-2 text-left transition sm:min-h-0 sm:flex-row sm:items-center sm:gap-3 sm:px-3 sm:py-2.5 ${active ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950" : "hover:bg-slate-100 dark:hover:bg-slate-900"}`}
              >
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold sm:h-8 sm:w-8 sm:text-xs ${step.complete ? "bg-emerald-500 text-white" : active ? "bg-slate-900 text-white dark:bg-slate-950" : "border border-(--card-border) bg-(--input-bg) text-slate-700 dark:text-slate-200"}`}>
                  {step.complete ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className={`block text-[11px] font-semibold leading-tight sm:text-sm ${active ? "" : "text-slate-900 dark:text-slate-100"}`}>{step.label}</span>
                  <span className={`hidden truncate text-xs sm:block ${active ? "text-white/70 dark:text-slate-600" : "text-slate-500 dark:text-slate-400"}`}>{step.description}</span>
                </span>
              </button>
              </li>
              {index < steps.length - 1 ? <span className="hidden h-px min-w-4 flex-1 bg-(--card-border) sm:block" aria-hidden="true" /> : null}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
