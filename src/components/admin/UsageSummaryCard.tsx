/** One usage summary tile shared by the admin Shield, Synth and NetnoKit panels. */
export function UsageSummaryCard({
  label,
  value,
  caption,
}: {
  label: string;
  value: number | undefined;
  caption: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
        {value ?? "—"}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{caption}</p>
    </div>
  );
}
