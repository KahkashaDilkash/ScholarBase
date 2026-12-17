import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Library,
  Sparkles,
  X,
} from "lucide-react";
import { JsonLd } from "@/components/seo/JsonLd";
import { AnalyzedPaperCardItem } from "@/components/synth/AnalyzedPaperCardItem";
import { JournalTierBadges } from "@/components/synth/JournalTierBadges";
import { SynthPapersFilterBar } from "@/components/synth/SynthPapersFilterBar";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { SITE_URL } from "@/constants/seo";
import { JOURNAL_FILTER_SPEC } from "@/lib/list-filters/journal";
import { buildFilterHref, parseFilterParams } from "@/lib/list-filters/parse";
import { buildBreadcrumbList } from "@/lib/schema";
import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import {
  getJournalHubContext,
  getJournalOpenAlexFallbackPapers,
  listIndexablePapers,
} from "@/lib/synth/papers";

export const dynamic = "force-dynamic";

const QUICK_TIER_LINKS = [
  { label: "ABDC A* Papers", href: "/synth/papers?abdc=A_STAR" },
  { label: "ABDC A Papers", href: "/synth/papers?abdc=A" },
  { label: "SJR Q1 Papers", href: "/synth/papers?sjr=Q1" },
  { label: "JCR Q1 Papers", href: "/synth/papers?jcr=Q1" },
  { label: "Web of Science Indexed", href: "/synth/papers?wos=INDEXED" },
  { label: "Diamond OA Journals", href: "/synth/papers?oa=DIAMOND" },
] as const;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const journalId = typeof params.journalId === "string" ? params.journalId.trim() : "";
  if (q || journalId) {
    return buildNoindexMetadata(
      q ? `Search: ${q} — Analyzed Papers | ScholarBase` : "Journal Papers | ScholarBase",
    );
  }

  return buildMetadata({
    title: "Analyzed Top-Tier Research Papers & Methodology Breakdowns",
    description:
      "Browse structured methodology breakdowns, software/tools, sample sizes, findings, and research gaps from ABDC, SJR Q1, JCR Q1, and Web of Science papers with verified verbatim quotes.",
    path: "/synth/papers",
    section: "Scholar Synth Papers",
    keywords: [
      "systematic literature review matrix",
      "ABDC A* papers methodology",
      "SJR Q1 JCR Q1 paper breakdown",
      "research paper dataset sample size",
      "verified verbatim quote paper summary",
    ],
  });
}

export default async function SynthPapersHubPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const rawJournalId = typeof params.journalId === "string" ? params.journalId.trim() : "";
  const sort = params.sort === "cited" ? "cited" : "recent";
  const pageRaw = typeof params.page === "string" ? Number(params.page) : 1;
  const currentPage = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const initialFilters = parseFilterParams(JOURNAL_FILTER_SPEC, params);

  const [scopedJournal, data] = await Promise.all([
    rawJournalId ? getJournalHubContext(rawJournalId) : Promise.resolve(null),
    listIndexablePapers({
      query,
      filters: initialFilters,
      journalId: rawJournalId || undefined,
      sort,
      page: currentPage,
      pageSize: 20,
    }),
  ]);

  const openAlexFallback =
    scopedJournal && currentPage === 1 && data.totalCount < 5
      ? await getJournalOpenAlexFallbackPapers({
          journal: scopedJournal,
          query,
          filters: initialFilters,
          excludeOpenAlexIds: data.papers.map((p) => p.openAlexId),
          perPage: 10,
        })
      : [];

  const breadcrumbSchema = buildBreadcrumbList([
    { name: "Home", path: "/" },
    { name: "Scholar Synth", path: "/synth" },
    { name: "Analyzed Papers", path: "/synth/papers" },
  ]);

  const collectionSchema = {
    "@type": "CollectionPage",
    name: "Scholar Synth Analyzed Top-Tier Research Papers",
    url: `${SITE_URL}/synth/papers`,
    description:
      "Public archive of full-text verified methodology breakdowns, datasets, tools, and research gaps from top-ranked academic journals.",
  };

  const pageHref = (targetPage: number) => {
    const nextParams = new URLSearchParams();
    if (query) nextParams.set("q", query);
    if (scopedJournal) nextParams.set("journalId", scopedJournal.id);
    if (targetPage > 1) nextParams.set("page", String(targetPage));
    return buildFilterHref(
      "/synth/papers",
      nextParams.toString(),
      JOURNAL_FILTER_SPEC,
      initialFilters,
      sort === "cited" ? "cited" : "",
    );
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-3 py-6 sm:px-6 sm:py-8">
      <JsonLd data={[collectionSchema, breadcrumbSchema]} />

      <div>
        <Link
          prefetch={false}
          href="/synth"
          className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to Scholar Synth
        </Link>
      </div>

      <header className="space-y-4 rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-xs sm:p-7 dark:border-slate-800 dark:bg-slate-900/85">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 sm:text-sm">
              <BookOpenCheck className="h-3.5 w-3.5" />
              Verified Methodology &amp; Evidence Directory
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight text-balance text-slate-950 sm:text-3xl dark:text-white">
              Top-Tier Research Paper Breakdowns
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
              Explore quote-verified methods, software tools, sample sizes, key findings, and
              research gaps extracted from ABDC, SJR, JCR, Scopus, and Web of Science journals.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 xl:shrink-0">
            <Link
              href="/synth"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              prefetch={false}
            >
              <Sparkles className="h-4 w-4" />
              Open Scholar Synth
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/journal-finder"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
              prefetch={false}
            >
              Journal Directory
            </Link>
          </div>
        </div>

        {/* Crawlable quick category links for search engines & fast 1-click browsing */}
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {QUICK_TIER_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 transition hover:bg-sky-500/10 hover:text-sky-700 sm:text-sm dark:bg-slate-800 dark:text-slate-300 dark:hover:text-sky-300"
              prefetch={false}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </header>

      {scopedJournal && (
        <section
          aria-label="Selected journal summary"
          className="space-y-3 rounded-3xl border border-sky-500/25 bg-sky-500/5 p-5 dark:border-sky-500/20 dark:bg-sky-950/20"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300 sm:text-sm">
                <Library className="h-3.5 w-3.5" />
                Papers Filtered by Journal
              </div>
              <h2 className="text-lg font-bold text-slate-950 sm:text-xl dark:text-white">
                <Link
                  href={`/journal-finder/${scopedJournal.id}`}
                  className="hover:underline"
                  prefetch={false}
                >
                  {scopedJournal.title}
                </Link>
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {[
                  scopedJournal.publisher,
                  scopedJournal.issn ? `ISSN ${scopedJournal.issn}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Indexed in ScholarBase Journal Directory"}
              </p>
              <div className="pt-1">
                <JournalTierBadges
                  abdcRanking={scopedJournal.abdcRanking}
                  scopusQuartile={scopedJournal.scopusQuartile}
                  scopusIndexStatus={scopedJournal.scopusIndexStatus}
                  sjrQuartile={scopedJournal.sjrQuartile}
                  jcrQuartile={scopedJournal.jcrQuartile}
                  wosIndex={scopedJournal.wosIndex}
                  jcrImpactFactor={scopedJournal.jcrImpactFactor}
                  openAccess={scopedJournal.openAccess}
                  openAlexDoajListed={scopedJournal.openAlexDoajListed}
                  compact
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <Link
                href={`/synth?journalId=${encodeURIComponent(scopedJournal.id)}#free-tools`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 sm:text-sm dark:bg-sky-600 dark:hover:bg-sky-500"
                prefetch={false}
              >
                <Sparkles className="h-4 w-4" />
                Screen in Scholar Synth
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/synth/papers"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                prefetch={false}
              >
                <X className="h-3.5 w-3.5" />
                Show all journals
              </Link>
            </div>
          </div>
        </section>
      )}

      <SynthPapersFilterBar
        initialQuery={query}
        initialFilters={initialFilters}
        initialSort={sort}
        journalId={scopedJournal?.id}
      />

      <section aria-label="Analyzed papers list" className="space-y-4">
        <div className="flex items-center justify-between text-sm font-semibold text-slate-600 dark:text-slate-400">
          <span>
            {data.totalCount.toLocaleString()} indexed breakdown
            {data.totalCount === 1 ? "" : "s"}
          </span>
          {data.totalPages > 1 && (
            <span>
              Page {data.page} of {data.totalPages}
            </span>
          )}
        </div>

        {data.papers.length === 0 ? (
          openAlexFallback.length > 0 ? (
            <p className="rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
              No saved Scholar Synth methodology breakdowns for this journal yet — showing recent live papers from OpenAlex below. Extract any paper in Scholar Synth to publish its full-text breakdown here.
            </p>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white/75 p-10 text-center dark:border-slate-700 dark:bg-slate-900/60">
              <BookOpenCheck className="mx-auto h-8 w-8 text-slate-400" />
              <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
                No analyzed papers match these filters yet
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">
                Try clearing a filter, or extract a paper inside Scholar Synth to generate a verified
                methodology breakdown automatically.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Link
                  href="/synth/papers"
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  prefetch={false}
                >
                  Reset Filters
                </Link>
                <Link
                  href="/synth"
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white sm:text-sm dark:bg-sky-600"
                  prefetch={false}
                >
                  Launch Scholar Synth
                </Link>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-3">
            {data.papers.map((paper) => (
              <AnalyzedPaperCardItem key={paper.id} paper={paper} />
            ))}
          </div>
        )}

        {data.totalPages > 1 && (
          <nav
            aria-label="Pagination"
            className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white/85 px-4 py-3 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900/80 sm:text-sm"
          >
            {data.page > 1 ? (
              <Link
                href={pageHref(data.page - 1)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                prefetch={false}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-slate-400">
                <ChevronLeft className="h-4 w-4" />
                Previous
              </span>
            )}

            <span className="text-slate-600 dark:text-slate-400">
              Page {data.page} / {data.totalPages}
            </span>

            {data.page < data.totalPages ? (
              <Link
                href={pageHref(data.page + 1)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                prefetch={false}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-slate-400">
                Next
                <ChevronRight className="h-4 w-4" />
              </span>
            )}
          </nav>
        )}
      </section>

      {scopedJournal && openAlexFallback.length > 0 && (
        <section
          aria-labelledby="openalex-fallback-heading"
          className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-slate-800"
        >
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h2
                id="openalex-fallback-heading"
                className="text-lg font-bold text-slate-950 sm:text-xl dark:text-white"
              >
                Recent Papers in {scopedJournal.title}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Live catalog from OpenAlex — open any paper or screen it in Scholar Synth to generate a verified methodology breakdown.
              </p>
            </div>
            <span className="inline-flex w-fit shrink-0 items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:text-sm">
              OpenAlex Live Catalog
            </span>
          </div>

          <div className="space-y-3">
            {openAlexFallback.map((candidate) => (
              <article
                key={candidate.tempId}
                className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900/85"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <JournalTierBadges
                      abdcRanking={candidate.journalTier?.abdcRanking ?? scopedJournal.abdcRanking}
                      scopusQuartile={candidate.journalTier?.scopusQuartile ?? scopedJournal.scopusQuartile}
                      scopusIndexStatus={candidate.journalTier?.scopusIndexStatus ?? scopedJournal.scopusIndexStatus}
                      sjrQuartile={candidate.journalTier?.sjrQuartile ?? scopedJournal.sjrQuartile}
                      jcrQuartile={candidate.journalTier?.jcrQuartile ?? scopedJournal.jcrQuartile}
                      wosIndex={candidate.journalTier?.wosIndex ?? scopedJournal.wosIndex}
                      jcrImpactFactor={candidate.journalTier?.jcrImpactFactor ?? scopedJournal.jcrImpactFactor}
                      openAccess={candidate.journalTier?.openAccess ?? scopedJournal.openAccess}
                      openAlexDoajListed={candidate.journalTier?.openAlexDoajListed ?? scopedJournal.openAlexDoajListed}
                      compact
                    />
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">
                      {candidate.publicationYear && <span>{candidate.publicationYear}</span>}
                      <span>Citations: {candidate.citationCount.toLocaleString()}</span>
                      {candidate.oaPdfUrl && (
                        <SafeExternalLink
                          url={candidate.oaPdfUrl}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 sm:text-sm"
                        >
                          <FileText className="h-3 w-3" />
                          Legal OA PDF
                        </SafeExternalLink>
                      )}
                    </div>
                  </div>

                  <h3 className="text-lg font-bold leading-snug text-slate-950 sm:text-xl dark:text-white">
                    {candidate.landingUrl ? (
                      <SafeExternalLink
                        url={candidate.landingUrl}
                        className="hover:text-sky-700 dark:hover:text-sky-400"
                      >
                        {candidate.title}
                      </SafeExternalLink>
                    ) : (
                      candidate.title
                    )}
                  </h3>

                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {candidate.authors.slice(0, 4).join(", ") || "Authors indexed via OpenAlex"}
                    {candidate.doi ? ` · DOI: ${candidate.doi}` : ""}
                  </p>

                  {candidate.abstract && (
                    <p className="line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      {candidate.abstract}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs sm:text-sm dark:border-slate-800">
                    {candidate.landingUrl ? (
                      <SafeExternalLink
                        url={candidate.landingUrl}
                        className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        Publisher Record
                        <ExternalLink className="h-3.5 w-3.5" />
                      </SafeExternalLink>
                    ) : (
                      <span className="text-slate-500">Metadata via OpenAlex</span>
                    )}
                    <Link
                      href={`/synth?journalId=${encodeURIComponent(scopedJournal.id)}#free-tools`}
                      className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline dark:text-sky-400"
                      prefetch={false}
                    >
                      Screen / Analyze in Scholar Synth
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
