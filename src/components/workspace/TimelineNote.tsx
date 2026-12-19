const COLLAPSE_THRESHOLD = 300;
const PREVIEW_LENGTH = 260;

/**
 * Displays a manuscript timeline note cleanly: short messages render inline,
 * while long decision letters and author rebuttals collapse behind a native
 * `<details>` disclosure so timelines stay scannable on mobile and desktop.
 */
export function TimelineNote({ note }: { note: string }) {
  if (note.length <= COLLAPSE_THRESHOLD) {
    return (
      <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">
        {note}
      </p>
    );
  }

  return (
    <details className="group mt-1">
      <summary className="cursor-pointer list-none">
        <span className="block text-sm text-slate-600 group-open:hidden dark:text-slate-300">
          {note.slice(0, PREVIEW_LENGTH).trimEnd()}…
          <span className="ml-1.5 text-xs font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300">
            Read full note ({note.length.toLocaleString()} characters)
          </span>
        </span>
        <span className="hidden text-xs font-medium text-blue-700 underline-offset-2 hover:underline group-open:inline dark:text-blue-300">
          Hide full note ({note.length.toLocaleString()} characters)
        </span>
      </summary>
      <p className="mt-2 whitespace-pre-line rounded-xl border border-(--card-border) bg-slate-50/60 p-3 text-sm leading-6 text-slate-700 dark:bg-slate-900/40 dark:text-slate-200">
        {note}
      </p>
    </details>
  );
}
