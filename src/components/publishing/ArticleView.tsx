import Link from "next/link";

import { ExternalLink, FileDown } from "lucide-react";

import { CopyCitation } from "@/components/publishing/CopyCitation";
import { RichContent } from "@/components/content/RichContent";
import {
  VenueImprint,
  VenueMasthead,
  displayIssn,
  licenceLabel,
  venueBasePath,
} from "@/components/publishing/VenueMasthead";
import { JsonLd } from "@/components/seo/JsonLd";
import { SITE_URL } from "@/constants/seo";
import { formatDate } from "@/utils/date";
import {
  buildPlainCitation,
  formatPageRange,
} from "@/lib/publishing/citations";
import { buildBreadcrumbList } from "@/lib/schema";
import {
  type ArticleSummary,
  type PublicVenue,
} from "@/lib/publishing/public";

/**
 * The article landing page.
 *
 * Three audiences, in order of importance: a reader arriving from a citation,
 * Google Scholar's harvester (served by the Highwire tags in `page.tsx`), and a
 * reference manager following the RIS/BibTeX links. None of them needs the
 * article to be HTML — the PDF is the version of record — so this page is
 * metadata, abstract, and a download, with no PDF-to-HTML conversion.
 */

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-(--card-border) py-2 last:border-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </dt>
      <dd className="text-right text-sm text-slate-900 dark:text-slate-100">{children}</dd>
    </div>
  );
}

export function ArticleView({
  venue,
  article,
  preview,
}: {
  venue: PublicVenue;
  article: ArticleSummary;
  preview: boolean;
}) {
  const base = venueBasePath(venue.type);
  const canonical = `${base}/${venue.slug}/article/${article.id}`;
  const articleUrl = `${SITE_URL}${canonical}`;
  const citation = buildPlainCitation(article, venue);
  const issn = displayIssn(venue.eissn ?? venue.issn);
  const licenseName = licenceLabel(venue.licenseUrl);
  const pages = formatPageRange(article.firstPage, article.lastPage);
  const keywords = article.keywords
    ?.split(",")
    .map((keyword) => keyword.trim())
    .filter(Boolean);
  const jelCodes = article.jelCodes
    ?.split(",")
    .map((code) => code.trim())
    .filter(Boolean);

  const structuredData = [
    {
      "@type": "ScholarlyArticle",
      "@id": articleUrl,
      headline: article.title,
      name: article.title,
      ...(article.abstract ? { abstract: article.abstract } : {}),
      url: articleUrl,
      mainEntityOfPage: articleUrl,
      author: article.authors.map((author) => ({
        "@type": "Person",
        name: author.name,
        ...(author.affiliation
          ? {
              affiliation: {
                "@type": "Organization",
                name: author.affiliation,
                ...(author.rorId ? { identifier: author.rorId } : {}),
              },
            }
          : {}),
        ...(author.creditRoles?.length ? { knowsAbout: author.creditRoles } : {}),
      })),
      publisher: { "@type": "Organization", name: venue.publisherName },
      ...(article.publishedAt
        ? { datePublished: new Date(article.publishedAt).toISOString() }
        : {}),
      isPartOf: {
        "@type": "Periodical",
        name: venue.name,
        ...(issn ? { issn } : {}),
      },
      ...(article.doi
        ? { identifier: `https://doi.org/${article.doi}` }
        : { identifier: articleUrl }),
      ...(venue.licenseUrl ? { license: venue.licenseUrl } : {}),
      ...(keywords?.length || jelCodes?.length
        ? { keywords: [...(keywords ?? []), ...(jelCodes ?? []).map((code) => `JEL: ${code}`)] }
        : {}),
      ...(pages ? { pagination: pages } : {}),
      ...(article.isbn ? { isbn: article.isbn } : {}),
      inLanguage: "en",
      ...(article.fileName ? { encodingFormat: "application/pdf" } : {}),
    },
    buildBreadcrumbList([
      { name: "ScholarBase", path: "/" },
      {
        name: venue.type === "JOURNAL" ? "Journals" : "Conferences",
        path: base,
      },
      { name: venue.name, path: `${base}/${venue.slug}` },
      { name: article.title, path: canonical },
    ]),
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <JsonLd data={structuredData} />
      <VenueMasthead
        venue={venue}
        preview={preview}
        activeTab="overview"
        trail={article.title}
      />

      <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8">
        <article className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
              {venue.type === "JOURNAL" ? "Research article" : "Conference paper"}
            </span>
            {article.volume !== null ? (
              <span className="rounded-full border border-(--card-border) px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Vol. {article.volume}
                {article.issue !== null ? ` (${article.issue})` : ""}
                {pages ? `, pp. ${pages}` : ""}
              </span>
            ) : null}
          </div>
          <h1 className="mt-2 wrap-break-word text-2xl font-bold leading-tight tracking-tight text-slate-950 dark:text-slate-50 sm:text-3xl">
            {article.title}
          </h1>

          {article.publicationNotices.length > 0 ? (
            <section className="mt-5 space-y-3" aria-label="Publication notices">
              {article.publicationNotices.map((notice) => (
                <div key={notice.id} className={notice.type === "RETRACTION" ? "rounded-xl border border-red-300 bg-red-50 p-4 dark:border-red-500/30 dark:bg-red-950/30" : "rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-950/20"}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">{notice.type.replace(/_/g, " ")}</p>
                  <h2 className="mt-1 font-semibold text-slate-950 dark:text-slate-50">{notice.title}</h2>
                  <div className="mt-2 text-sm text-slate-700 dark:text-slate-200"><RichContent content={notice.body} /></div>
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Effective {formatDate(notice.effectiveAt)}</p>
                </div>
              ))}
            </section>
          ) : null}

          <ul className="mt-4 grid gap-2.5 text-sm sm:grid-cols-2">
            {article.authors.map((author, index) => (
              <li
                key={`${author.name}-${index}`}
                className="min-w-0 rounded-xl border border-(--card-border) bg-(--surface) px-3.5 py-2.5 text-slate-800 dark:text-slate-200"
              >
                <p className="font-semibold text-slate-950 dark:text-slate-50">
                  {author.name}
                  {index === 0 ? (
                    <span className="ml-2 rounded-full border border-(--card-border) px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Corresponding
                    </span>
                  ) : null}
                </p>
                {author.affiliation ? (
                  <p className="mt-0.5 wrap-break-word text-xs text-slate-600 dark:text-slate-400">
                    {author.affiliation}
                  </p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                  {author.orcid ? (
                    <a
                      className="rounded-md border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 hover:underline dark:bg-emerald-950/40 dark:text-emerald-300"
                      href={`https://orcid.org/${author.orcid}`}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      ORCID {author.orcid}
                    </a>
                  ) : null}
                  {author.rorId ? (
                    <a
                      className="rounded-md border border-(--card-border) px-2 py-0.5 font-medium text-blue-700 hover:underline dark:text-blue-300"
                      href={author.rorId.startsWith("http") ? author.rorId : `https://ror.org/${author.rorId}`}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      ROR
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {article.fileName ? (
              <a
                className="sb-button-primary inline-flex min-h-10.5 w-full items-center justify-center gap-2 sm:w-auto"
                href={`/api/papers/${article.id}/file`}
                rel="noopener noreferrer"
                target="_blank"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Open PDF (version of record)
              </a>
            ) : (
              <span className="text-sm text-slate-500 dark:text-slate-400">
                The PDF for this article is being prepared.
              </span>
            )}
            <a
              className="sb-button-soft inline-flex min-h-10.5 items-center gap-1.5 text-xs sm:text-sm"
              href={`/api/papers/${article.id}/cite?format=ris`}
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              RIS
            </a>
            <a
              className="sb-button-soft inline-flex min-h-10.5 items-center gap-1.5 text-xs sm:text-sm"
              href={`/api/papers/${article.id}/cite?format=bibtex`}
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              BibTeX
            </a>
            <a
              className="sb-button-soft inline-flex min-h-10.5 items-center gap-1.5 text-xs sm:text-sm"
              href={`/api/papers/${article.id}/jats`}
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              JATS/XML
            </a>
          </div>

          {article.abstract ? (
            <section className="mt-8">
              <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                Abstract
              </h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-7 text-slate-700 dark:text-slate-300">
                {article.abstract}
              </p>
            </section>
          ) : null}

          {keywords?.length ? (
            <section className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Keywords
              </h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {keywords.map((keyword) => (
                  <li
                    key={keyword}
                    className="rounded-full border border-(--card-border) px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300"
                  >
                    {keyword}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {jelCodes?.length ? (
            <section className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                JEL classifications
              </h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {jelCodes.map((code) => (
                  <li key={code} className="rounded-full border border-(--card-border) px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300">
                    {code}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {article.authors.some((author) => author.creditRoles?.length) ? (
            <section className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Contributor roles
              </h2>
              <dl className="mt-2 space-y-2 text-sm">
                {article.authors.map((author) => author.creditRoles?.length ? (
                  <div key={author.name}>
                    <dt className="font-medium text-slate-900 dark:text-slate-100">{author.name}</dt>
                    <dd className="text-slate-700 dark:text-slate-300">{author.creditRoles.join(", ")}</dd>
                  </div>
                ) : null)}
              </dl>
            </section>
          ) : null}

          {[
            ["Funding", article.fundingStatement],
            ["Data and code availability", article.dataAvailabilityStatement],
            ["Ethics approval and consent", article.ethicsStatement],
            ["Competing interests", article.competingInterests],
            ["AI use", article.aiUseStatement],
          ].some(([, value]) => Boolean(value)) ? (
            <section className="mt-8" aria-label="Research integrity declarations">
              <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                Research integrity
              </h2>
              <dl className="mt-3 divide-y divide-(--card-border) rounded-xl border border-(--card-border) px-4">
                {[
                  ["Funding", article.fundingStatement],
                  ["Data and code availability", article.dataAvailabilityStatement],
                  ["Ethics approval and consent", article.ethicsStatement],
                  ["Competing interests", article.competingInterests],
                  ["AI use", article.aiUseStatement],
                ].map(([label, value]) => value ? (
                  <div className="py-3" key={label}>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-700 dark:text-slate-300">{value}</dd>
                  </div>
                ) : null)}
              </dl>
            </section>
          ) : null}

          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Cite this {venue.type === "JOURNAL" ? "article" : "paper"}
              </h2>
              <CopyCitation text={citation} />
            </div>
            <p className="mt-2 wrap-break-word rounded-xl border border-(--card-border) px-3 py-3 text-sm leading-6 text-slate-700 dark:text-slate-300">
              {citation}
            </p>
          </section>
        </article>

        <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <section className="sb-card">
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              Article details
            </h2>
            <dl className="mt-3">
              <MetaRow label="Submitted">
                {formatDate(article.submittedAt)}
              </MetaRow>
              {article.publishedAt ? (
                <MetaRow label="Published">
                  {formatDate(article.publishedAt)}
                </MetaRow>
              ) : null}
              {article.volume !== null ? (
                <MetaRow label="Volume">{article.volume}</MetaRow>
              ) : null}
              {article.issue !== null ? (
                <MetaRow label="Issue">{article.issue}</MetaRow>
              ) : null}
              {pages ? <MetaRow label="Pages">{pages}</MetaRow> : null}
              {article.isbn ? <MetaRow label="ISBN">{article.isbn}</MetaRow> : null}
              {article.doi ? (
                <MetaRow label="DOI">
                  <a
                    className="break-all text-blue-700 underline dark:text-blue-300"
                    href={`https://doi.org/${article.doi}`}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {article.doi}
                  </a>
                </MetaRow>
              ) : null}
              <MetaRow label="Licence">
                {venue.licenseUrl ? (
                  <a
                    className="text-blue-700 underline dark:text-blue-300"
                    href={venue.licenseUrl}
                    rel="license noopener noreferrer"
                    target="_blank"
                  >
                    {licenseName}
                  </a>
                ) : (
                  "Open access"
                )}
              </MetaRow>
              <MetaRow label="Views">
                {(article.viewCount ?? 0).toLocaleString()}
              </MetaRow>
              <MetaRow label="PDF downloads">
                {(article.downloadCount ?? 0).toLocaleString()}
              </MetaRow>
            </dl>
          </section>

          <section className="sb-card">
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              {venue.type === "JOURNAL" ? "Published in" : "Presented at"}
            </h2>
            <Link
              className="mt-2 block text-sm font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
              href={`${base}/${venue.slug}`}
              prefetch={false}
            >
              {venue.name}
            </Link>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {venue.publisherName}
              {issn ? ` · ISSN ${issn}` : ""}
            </p>
            <div className="mt-4 space-y-2 border-t border-(--card-border) pt-4 text-sm">
              <Link
                className="block font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                href={`${base}/${venue.slug}/archive`}
                prefetch={false}
              >
                {venue.type === "JOURNAL" ? "All issues" : "All papers"}
              </Link>
              <Link
                className="block font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                href={`${base}/${venue.slug}/guidelines`}
                prefetch={false}
              >
                Author guidelines
              </Link>
            </div>
          </section>
        </aside>
      </div>

      <VenueImprint venue={venue} />
    </main>
  );
}
