import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ExternalLink,
  Library,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { JsonLd } from "@/components/seo/JsonLd";
import { AnalyzedPaperCardItem } from "@/components/synth/AnalyzedPaperCardItem";
import { JournalTierBadges } from "@/components/synth/JournalTierBadges";
import { PaperCitationTools } from "@/components/synth/PaperCitationTools";
import { SITE_URL } from "@/constants/seo";
import prisma from "@/lib/db";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import {
  formatSummaryFieldLabel,
  parseStructuredSummary,
} from "@/lib/synth/paper-seo";
import { getRelatedAnalyzedPapers } from "@/lib/synth/papers";
import { createCachedValue } from "@/lib/tri-split/cache";

export const dynamic = "force-dynamic";

const loadSynthPaperBySlugCached = createCachedValue(
  "synth-paper-detail",
  async (slug: string) =>
    prisma.literatureWork.findUnique({
      where: { slug },
      include: {
        journal: {
          select: {
            id: true,
            title: true,
            issn: true,
            publisher: true,
            abdcRanking: true,
            scopusQuartile: true,
            scopusIndexStatus: true,
            sjrQuartile: true,
            wosIndex: true,
            jcrImpactFactor: true,
            jcrQuartile: true,
            openAccess: true,
            openAlexDoajListed: true,
          },
        },
      },
    }),
);

const getSynthPaperBySlug = cache(async (slug: string) => {
  const work = await loadSynthPaperBySlugCached(slug);
  if (!work) return null;
  return {
    ...work,
    createdAt: new Date(work.createdAt),
    enrichedAt: work.enrichedAt ? new Date(work.enrichedAt) : null,
  };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const work = await getSynthPaperBySlug(slug);

  if (!work) {
    return buildNoindexMetadata("Paper Not Found | ScholarBase");
  }

  if (!work.isIndexable) {
    return buildNoindexMetadata(`${work.title} | Scholar Synth`);
  }

  const summary = parseStructuredSummary(work.structuredSummary);
  const methodSnippet = summary.methodology?.value;
  const toolsSnippet = summary.tools_software?.value;
  const datasetSnippet = summary.dataset_sample?.value;
  const findingsSnippet = summary.key_findings?.value;

  const richDescription = [
    methodSnippet ? `Method: ${methodSnippet}` : null,
    toolsSnippet ? `Tools: ${toolsSnippet}` : null,
    datasetSnippet ? `Sample: ${datasetSnippet}` : null,
    findingsSnippet ? `Findings: ${findingsSnippet}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const journalTitle = work.journal?.title ?? work.journalName ?? "";
  const desc = (
    richDescription ||
    work.abstract ||
    `Methodology, dataset, software tools, and verified findings for ${work.title}${
      journalTitle ? ` (${journalTitle})` : ""
    }.`
  ).slice(0, 160);

  const keywords = [
    work.title,
    journalTitle,
    toolsSnippet,
    methodSnippet,
    work.journal?.abdcRanking && work.journal.abdcRanking !== "NONE"
      ? `ABDC ${work.journal.abdcRanking.replace("_STAR", "*")}`
      : null,
    work.journal?.sjrQuartile && work.journal.sjrQuartile !== "NONE"
      ? `SJR ${work.journal.sjrQuartile}`
      : null,
    work.journal?.jcrQuartile && work.journal.jcrQuartile !== "NONE"
      ? `JCR ${work.journal.jcrQuartile}`
      : null,
    "methodology breakdown",
    "research gap",
    "bibtex",
  ].filter((v): v is string => Boolean(v));

  return buildMetadata({
    title: `${work.title} — Methodology, Dataset & Findings`,
    description: desc,
    path: `/synth/papers/${slug}`,
    type: "article",
    section: "Scholar Synth Literature",
    keywords,
  });
}

export default async function SynthPaperDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const work = await getSynthPaperBySlug(slug);

  if (!work) {
    notFound();
  }

  const authors = Array.isArray(work.authorsJson)
    ? (work.authorsJson as string[])
    : [];
  const summary = parseStructuredSummary(work.structuredSummary);
  const entries = Object.entries(summary);

  const relatedPapers = work.isIndexable
    ? await getRelatedAnalyzedPapers({
        workId: work.id,
        journalId: work.journalId,
        publicationYear: work.publicationYear,
        take: 4,
      })
    : [];

  const journalTitle = work.journal?.title ?? work.journalName ?? null;
  const doiUrl = work.doi
    ? `https://doi.org/${work.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim()}`
    : null;

  const scholarlyJsonLd = work.isIndexable
    ? buildContentJsonLd({
        type: CONTENT_SCHEMA.publication,
        path: `/synth/papers/${slug}`,
        name: work.title,
        description:
          entries
            .slice(0, 3)
            .map(([k, v]) => `${formatSummaryFieldLabel(k)}: ${v.value}`)
            .join(" | ") ||
          work.abstract ||
          work.title,
        datePublished: work.publicationYear
          ? `${work.publicationYear}-01-01`
          : work.createdAt,
        dateModified: work.enrichedAt ?? work.createdAt,
        keywords: [
          summary.tools_software?.value,
          summary.methodology?.value,
          journalTitle,
        ].filter((v): v is string => Boolean(v)),
        extra: {
          ...(authors.length > 0
            ? {
                author: authors.slice(0, 10).map((name) => ({
                  "@type": "Person",
                  name,
                })),
              }
            : {}),
          ...(journalTitle
            ? {
                isPartOf: {
                  "@type": "Periodical",
                  name: journalTitle,
                  ...(work.journal?.issn || work.journalIssn
                    ? { issn: work.journal?.issn ?? work.journalIssn }
                    : {}),
                },
              }
            : {}),
          ...(doiUrl ? { sameAs: doiUrl } : {}),
        },
      })
    : null;

  const breadcrumbJsonLd = buildBreadcrumbList([
    { name: "Home", path: "/" },
    { name: "Scholar Synth", path: "/synth" },
    { name: "Analyzed Papers", path: "/synth/papers" },
    { name: work.title, path: `/synth/papers/${slug}` },
  ]);

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-3 py-6 sm:px-6 sm:py-10">
      <JsonLd
        data={scholarlyJsonLd ? [scholarlyJsonLd, breadcrumbJsonLd] : [breadcrumbJsonLd]}
      />

      <div>
        <Link
          prefetch={false}
          href="/synth/papers"
          className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to Analyzed Papers
        </Link>
      </div>

      <article className="space-y-5 rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900/85">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 sm:text-sm"
        >
          <Link href="/synth" className="font-medium hover:text-sky-700 dark:hover:text-sky-400" prefetch={false}>
            Scholar Synth
          </Link>
          <span>/</span>
          <Link
            href="/synth/papers"
            className="font-medium hover:text-sky-700 dark:hover:text-sky-400"
            prefetch={false}
          >
            Analyzed Papers
          </Link>
          {work.journal && (
            <>
              <span>/</span>
              <Link
                href={`/journal-finder/${work.journal.id}`}
                className="max-w-65 truncate font-medium hover:text-sky-700 dark:hover:text-sky-400"
                prefetch={false}
              >
                {work.journal.title}
              </Link>
            </>
          )}
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <JournalTierBadges
            abdcRanking={work.journal?.abdcRanking ?? work.abdcSnapshot}
            scopusQuartile={work.journal?.scopusQuartile ?? work.scopusSnapshot}
            scopusIndexStatus={work.journal?.scopusIndexStatus}
            sjrQuartile={work.journal?.sjrQuartile}
            jcrQuartile={work.journal?.jcrQuartile}
            wosIndex={work.journal?.wosIndex ?? work.wosSnapshot}
            jcrImpactFactor={work.journal?.jcrImpactFactor ?? work.jcrIfSnapshot}
            openAccess={work.journal?.openAccess}
            openAlexDoajListed={work.journal?.openAlexDoajListed}
          />
          {work.publicationYear && (
            <span className="text-xs font-semibold text-slate-500 sm:text-sm">
              Published {work.publicationYear}
              {work.citationCount > 0
                ? ` · ${work.citationCount.toLocaleString()} Citations`
                : ""}
            </span>
          )}
        </div>

        <h1 className="text-2xl font-extrabold leading-tight text-slate-950 wrap-anywhere sm:text-3xl dark:text-white">
          {work.title}
        </h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <span>{authors.slice(0, 8).join(", ") || "Authors indexed via OpenAlex"}</span>
          {journalTitle && (
            <>
              <span>·</span>
              {work.journal ? (
                <Link
                  href={`/journal-finder/${work.journal.id}`}
                  className="font-semibold text-sky-700 hover:underline dark:text-sky-400"
                  prefetch={false}
                >
                  {work.journal.title}
                </Link>
              ) : (
                <span className="font-semibold">{journalTitle}</span>
              )}
            </>
          )}
          {work.doi && (
            <>
              <span>·</span>
              <span>DOI: {work.doi}</span>
            </>
          )}
        </div>

        {/* Primary CTAs */}
        <div className="flex flex-wrap gap-2.5 pt-1">
          <Link
            href="/synth"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            prefetch={false}
          >
            <Sparkles className="h-4 w-4" />
            Extract &amp; Add to Scholar Synth Matrix
            <ArrowRight className="h-4 w-4" />
          </Link>
          {work.oaPdfUrl && (
            <a
              href={work.oaPdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-600/20 dark:text-emerald-300"
            >
              Read Legal Open Access PDF <ExternalLink className="h-4 w-4" />
            </a>
          )}
          {work.landingUrl && (
            <a
              href={work.landingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Publisher Record <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>

        <PaperCitationTools
          title={work.title}
          authors={authors}
          publicationYear={work.publicationYear}
          journalName={journalTitle}
          journalIssn={work.journal?.issn ?? work.journalIssn}
          doi={work.doi}
          abstract={work.abstract}
          landingUrl={work.landingUrl ?? `${SITE_URL}/synth/papers/${slug}`}
          slug={slug}
          abdcRanking={work.journal?.abdcRanking ?? work.abdcSnapshot}
          scopusQuartile={work.journal?.scopusQuartile ?? work.scopusSnapshot}
          wosIndex={work.journal?.wosIndex ?? work.wosSnapshot}
          jcrImpactFactor={work.journal?.jcrImpactFactor ?? work.jcrIfSnapshot}
        />

        {/* Quick Methodology At-a-Glance Snapshot Table */}
        {entries.length > 0 && (
          <section className="space-y-4 border-t border-slate-200 pt-6 dark:border-slate-800">
            <h2 className="flex items-start gap-2.5 text-lg font-bold leading-snug text-slate-950 sm:text-xl dark:text-white">
              <BookOpen
                className="mt-1 h-5 w-5 shrink-0 text-sky-600 sm:mt-1"
                aria-hidden="true"
              />
              <span>Structured Methodology &amp; Evidence Breakdown</span>
            </h2>

            {/* Mobile: stacked key/value pointer list so long evidence text gets full width */}
            <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white sm:hidden dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
              {entries.map(([key, item]) => (
                <div key={`mobile-row-${key}`} className="space-y-1.5 px-4 py-3.5">
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 sm:text-sm">
                    {formatSummaryFieldLabel(key)}:
                  </dt>
                  <dd className="text-base leading-relaxed text-slate-900 dark:text-slate-100">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>

            {/* Tablet / Laptop: 2-column comparison table */}
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 sm:block dark:border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100/80 text-xs font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800/80 dark:text-slate-300 sm:text-sm">
                  <tr>
                    <th className="w-44 sm:w-56 px-4 py-3">Review Dimension</th>
                    <th className="px-4 py-3">Extracted Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-950/60">
                  {entries.map(([key, item]) => (
                    <tr key={`row-${key}`}>
                      <th className="px-4 py-3 align-top text-sm font-semibold text-slate-700 dark:text-slate-300">
                        {formatSummaryFieldLabel(key)}
                      </th>
                      <td className="px-4 py-3 text-sm leading-relaxed text-slate-900 sm:text-base dark:text-slate-100">
                        {item.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3.5 pt-1 sm:grid-cols-2">
              {entries.map(([key, item]) => (
                <div
                  key={key}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400 sm:text-sm">
                      {formatSummaryFieldLabel(key)}
                    </h3>
                    {item.isQuoteVerified ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 sm:text-sm">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verified Quote
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 sm:text-sm">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Summary
                      </span>
                    )}
                  </div>
                  <p className="text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                    {item.value || "Not reported"}
                  </p>
                  {item.verbatimQuote && (
                    <blockquote className="mt-2.5 border-l-2 border-sky-500/40 pl-3 text-sm italic leading-relaxed text-slate-600 dark:text-slate-400">
                      &ldquo;{item.verbatimQuote}&rdquo;
                    </blockquote>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {work.abstract && (
          <section className="space-y-2 border-t border-slate-200 pt-5 dark:border-slate-800">
            <h2 className="text-base font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Abstract
            </h2>
            <p className="text-base leading-relaxed text-slate-700 dark:text-slate-300">
              {work.abstract}
            </p>
          </section>
        )}

        {/* Journal Authority Bridge */}
        {work.journal && (
          <section className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:flex-row sm:items-center sm:p-5 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 sm:text-sm">
                <Library className="h-4 w-4 text-sky-600" />
                Journal Profile
              </div>
              <p className="text-base font-bold text-slate-950 dark:text-white">
                {work.journal.title}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {[work.journal.publisher, work.journal.issn ? `ISSN ${work.journal.issn}` : null]
                  .filter(Boolean)
                  .join(" · ") || "Indexed in ScholarBase Journal Directory"}
              </p>
            </div>
            <Link
              href={`/journal-finder/${work.journal.id}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              prefetch={false}
            >
              View Journal Rankings &amp; Reviews
              <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        )}
      </article>

      {/* Lateral Related Papers Graph */}
      {relatedPapers.length > 0 && (
        <section aria-labelledby="related-papers-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="related-papers-heading"
              className="text-lg font-bold text-slate-950 dark:text-white"
            >
              More Analyzed Top-Tier Papers
            </h2>
            <Link
              href="/synth/papers"
              className="text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400 sm:text-sm"
              prefetch={false}
            >
              Browse all &rarr;
            </Link>
          </div>
          <div className="grid gap-3">
            {relatedPapers.map((rel) => (
              <AnalyzedPaperCardItem key={rel.id} paper={rel} compact />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
