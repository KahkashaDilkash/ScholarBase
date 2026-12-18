/**
 * Number and unit formatting shared by the publishing surfaces.
 *
 * One implementation so a file advertised as "24.1 MB" in the submission form,
 * the archive list, and a manuscript timeline is the same number everywhere.
 */

/** Human-readable byte size, capped at MB so a 25 MB PDF reads as "24.1 MB". */
export function formatFileSize(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Exam paper chip label: session plus year, falling back to whichever exists.
 *
 * `session` is human text like "9 July" and `year` is stored separately, so
 * showing only the session hides the year ("9 July" instead of "9 July 2022").
 * If the session already contains the year, it is not repeated.
 */
export function formatPaperSessionLabel(paper: {
  title: string;
  year?: number | null;
  session?: string | null;
}): string {
  const session = paper.session?.trim();
  const year = paper.year ? String(paper.year) : null;
  if (session && year && !session.includes(year)) return `${session} ${year}`;
  return session ?? year ?? paper.title;
}
