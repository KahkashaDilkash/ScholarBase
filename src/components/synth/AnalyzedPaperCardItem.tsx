import Link from "next/link";
import { ArrowRight, BookOpenCheck, CheckCircle2, FileText } from "lucide-react";
import type { AnalyzedPaperCard } from "@/lib/synth/papers";
import {
  formatSummaryFieldLabel,
  parseStructuredSummary,
} from "@/lib/synth/paper-seo";
import { JournalTierBadges } from "./JournalTierBadges";

const HIGHLIGHT_KEYS = [
  "methodology",
  "tools_software",
  "dataset_sample",
  "theory_framework",
  "key_findings",
] as const;

export function AnalyzedPaperCardItem({
  paper,
  compact = false,
}: {
  paper: AnalyzedPaperCard;
  compact?: boolean;
}) {
  if (!paper.slug) return null;

  const authors = Array.isArray(paper.authorsJson)
    ? (paper.authorsJson as string[])
    : [];
  const summary = parseStructuredSummary(paper.structuredSummary);
  const highlights = HIGHLIGHT_KEYS.map((key) => ({
    key,
    entry: summary[key],
  }))
    .filter((item): item is { key: (typeof HIGHLIGHT_KEYS)[number]; entry: NonNullable<typeof item.entry> } => Boolean(item.entry))
    .slice(0, compact ? 2 : 3);

  const verifiedCount = Object.values(summary).filter((e) => e.isQuoteVerified).length;

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-xs transition hover:border-sky-500/40 sm:p-6 dark:border-slate-800 dark:bg-slate-900/85">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <JournalTierBadges
            abdcRanking={paper.journal?.abdcRanking ?? paper.abdcSnapshot}
            scopusQuartile={paper.journal?.scopusQuartile ?? paper.scopusSnapshot}
            scopusIndexStatus={paper.journal?.scopusIndexStatus}
            sjrQuartile={paper.journal?.sjrQuartile}
            jcrQuartile={paper.journal?.jcrQuartile}
            wosIndex={paper.journal?.wosIndex ?? paper.wosSnapshot}
            jcrImpactFactor={paper.journal?.jcrImpactFactor ?? paper.jcrIfSnapshot}
            openAccess={paper.journal?.openAccess}
            openAlexDoajListed={paper.journal?.openAlexDoajListed}
            compact
          />
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">
            {paper.publicationYear && <span>{paper.publicationYear}</span>}
            <span>Citations: {paper.citationCount.toLocaleString()}</span>
            {paper.oaPdfUrl && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 sm:text-sm">
                <FileText className="h-3 w-3" />
                OA PDF
              </span>
            )}
          </div>
        </div>

        <h3 className="text-lg font-bold leading-snug text-slate-950 sm:text-xl dark:text-white">
          <Link
            href={`/synth/papers/${paper.slug}`}
            className="hover:text-sky-700 dark:hover:text-sky-400"
            prefetch={false}
          >
            {paper.title}
          </Link>
        </h3>

        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          {authors.slice(0, 4).join(", ") || "Authors indexed via OpenAlex"}
          {paper.journal ? (
            <>
              {" · "}
              <Link
                href={`/journal-finder/${paper.journal.id}`}
                className="font-semibold text-sky-700 hover:underline dark:text-sky-400"
                prefetch={false}
              >
                {paper.journal.title}
              </Link>
            </>
          ) : paper.journalName ? (
            ` · ${paper.journalName}`
          ) : null}
        </p>

        {highlights.length > 0 && (
          <dl className="grid gap-2.5 pt-1 sm:grid-cols-3">
            {highlights.map(({ key, entry }) => (
              <div
                key={key}
                className="rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <dt className="flex items-center justify-between gap-1 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 sm:text-sm">
                  <span className="truncate">{formatSummaryFieldLabel(key)}</span>
                  {entry.isQuoteVerified && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  )}
                </dt>
                <dd className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-slate-800 dark:text-slate-200">
                  {entry.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs sm:text-sm dark:border-slate-800">
        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
          <BookOpenCheck className="h-4 w-4" />
          {verifiedCount > 0
            ? `${verifiedCount} quote-verified breakdown fields`
            : "Structured methodology summary"}
        </span>
        <Link
          href={`/synth/papers/${paper.slug}`}
          className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline dark:text-sky-400"
          prefetch={false}
        >
          Read Methodology Breakdown
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </article>
  );
}
