import Link from "next/link";
import { notFound } from "next/navigation";

import { ArticleList, issueLocator } from "@/components/publishing/ArticleList";
import {
  VenueImprint,
  VenueMasthead,
  venueBasePath,
} from "@/components/publishing/VenueMasthead";
import { formatDate } from "@/utils/date";
import {
  getPublishedArticlesPage,
  getConferenceEditionsPage,
  getVenuePage,
  groupIntoIssues,
  issueStats,
  type ArticleSummary,
  type PublicVenue,
  type VenueType,
  type PublicConferenceEdition,
} from "@/lib/publishing/public";

/**
 * The archive is the evidence that a serial exists.
 *
 * ISSN reviewers reject an empty site, and readers arrive at an archive from a
 * citation far more often than at a home page. Every issue is therefore a real
 * table of contents with page ranges, not a list of titles.
 */

function IssueHeading({
  volume,
  issue,
  date,
  href,
}: {
  volume: number | null;
  issue: number | null;
  date: Date | null;
  href?: string;
}) {
  const locator = issueLocator(volume, issue);

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-(--card-border) pb-3">
      <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">
        {href ? <Link className="hover:text-blue-700 dark:hover:text-blue-300" href={href} prefetch={false}>{volume === null && issue === null ? "Online first" : locator ?? "Issue"}</Link> : volume === null && issue === null ? "Online first" : locator ?? "Issue"}
      </h2>
      {date ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{formatDate(date)}</p>
      ) : null}
    </div>
  );
}

function JournalArchive({
  venue,
  articles,
  nextArticleCursor,
  archivePath,
}: {
  venue: PublicVenue;
  articles: ArticleSummary[];
  nextArticleCursor: string | null;
  archivePath: string;
}) {
  const issues = groupIntoIssues(articles);
  const stats = issueStats(issues);

  if (issues.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-(--card-border) px-4 py-8 text-sm text-slate-500 dark:text-slate-400">
        The archive is empty. The first issue is in preparation — accepted
        manuscripts will appear here once published.
      </p>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
      <nav aria-label="Volumes" className="h-fit min-w-0 lg:sticky lg:top-6">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {stats.articleCount} article{stats.articleCount === 1 ? "" : "s"} ·{" "}
          {stats.volumeCount} volume{stats.volumeCount === 1 ? "" : "s"}
        </h2>
        <ul className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:block lg:space-y-1 lg:overflow-visible lg:pb-0">
          {issues.map((group) => (
            <li key={`${group.volume}-${group.issue}`} className="shrink-0">
              <a
                className="block whitespace-nowrap rounded-lg border border-(--card-border) px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50 lg:border-0 lg:px-2 lg:py-1.5 lg:text-sm"
                href={`#issue-${group.volume ?? "online"}-${group.issue ?? "online"}`}
              >
                {group.volume === null
                  ? "Online first"
                  : (issueLocator(group.volume, group.issue) ?? "Issue")}
                <span className="ml-1 text-xs text-slate-400">
                  ({group.articles.length})
                </span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-8">
        {issues.map((group) => (
          <section
            key={`${group.volume}-${group.issue}`}
            id={`issue-${group.volume ?? "online"}-${group.issue ?? "online"}`}
            className="scroll-mt-6"
          >
            <IssueHeading
              volume={group.volume}
              issue={group.issue}
              date={group.latest}
              href={group.volume !== null ? `/sbj/${venue.slug}/issues/${group.volume}/${group.issue ?? 1}` : undefined}
            />
            <div className="mt-4">
              <ArticleList venue={venue} articles={group.articles} />
            </div>
          </section>
        ))}
      </div>
      {nextArticleCursor ? (
        <ArchiveMoreLink
          href={`${archivePath}?articlesCursor=${encodeURIComponent(nextArticleCursor)}`}
          label="Older archive entries"
        />
      ) : null}
    </div>
  );
}

function ConferenceArchive({
  venue,
  articles,
  editions,
  nextArticleCursor,
  nextEditionCursor,
  archivePath,
  articleCursor,
  editionCursor,
}: {
  venue: PublicVenue;
  articles: ArticleSummary[];
  editions: PublicConferenceEdition[];
  nextArticleCursor: string | null;
  nextEditionCursor: string | null;
  archivePath: string;
  articleCursor?: string;
  editionCursor?: string;
}) {
  const issues = groupIntoIssues(articles);
  const volumes = issues.filter((group) => group.volume !== null);
  const online = issues.find((group) => group.volume === null) ?? null;
  const base = venueBasePath(venue.type);

  if (articles.length === 0 && editions.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-(--card-border) px-4 py-8 text-sm text-slate-500 dark:text-slate-400">
        No papers have been published for this conference yet.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {editions.length > 0 ? (
        <section>
          <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">Conference editions</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {editions.map((edition) => (
              <li key={edition.id} className="sb-card min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link className="text-sm font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300" href={`${base}/${venue.slug}/${edition.slug}`} prefetch={false}>{edition.label}</Link>
                  <span className="rounded-full border border-(--card-border) px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {edition.status.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {[
                    edition.startsAt ? formatDate(edition.startsAt) : String(edition.year),
                    edition.location,
                    edition.volume ? `Proceedings Vol. ${edition.volume}` : null,
                  ].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {nextEditionCursor ? (
        <ArchiveMoreLink
          href={archiveCursorHref(archivePath, {
            articlesCursor: articleCursor,
            editionsCursor: nextEditionCursor,
          })}
          label="Older conference editions"
        />
      ) : null}
      {volumes.length > 0 ? (
        <section>
          <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">
            Proceedings volumes
          </h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {volumes.map((group) => {
              const isbn = group.articles.find((article) => article.isbn)?.isbn;
              return (
                <li key={`${group.volume}-${group.issue ?? ""}`} className="sb-card">
                  <Link
                    className="text-sm font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                    href={`${base}/${venue.slug}/proceedings/${group.volume}`}
                    prefetch={false}
                  >
                    {issueLocator(group.volume, group.issue) ?? "Volume"}
                  </Link>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {group.articles.length} paper
                    {group.articles.length === 1 ? "" : "s"}
                    {isbn ? ` · ISBN ${isbn}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {online ? (
        <section>
          <IssueHeading volume={null} issue={null} date={online.latest} />
          <div className="mt-4">
            <ArticleList venue={venue} articles={online.articles} />
          </div>
        </section>
      ) : null}

      {volumes.map((group) => (
        <section
          key={`body-${group.volume}-${group.issue ?? ""}`}
          id={`volume-${group.volume}`}
          className="scroll-mt-6"
        >
          <IssueHeading
            volume={group.volume}
            issue={group.issue}
            date={group.latest}
          />
          <div className="mt-4">
            <ArticleList venue={venue} articles={group.articles} />
          </div>
        </section>
      ))}
      {nextArticleCursor ? (
        <ArchiveMoreLink
          href={archiveCursorHref(archivePath, {
            articlesCursor: nextArticleCursor,
            editionsCursor: editionCursor,
          })}
          label="Older published papers"
        />
      ) : null}
    </div>
  );
}

function archiveCursorHref(
  path: string,
  cursors: { articlesCursor?: string | null; editionsCursor?: string | null },
): string {
  const params = new URLSearchParams();
  if (cursors.articlesCursor) params.set("articlesCursor", cursors.articlesCursor);
  if (cursors.editionsCursor) params.set("editionsCursor", cursors.editionsCursor);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function ArchiveMoreLink({ href, label }: { href: string; label: string }) {
  return (
    <div className="flex justify-center border-t border-(--card-border) pt-6">
      <Link href={href} className="sb-button-soft text-sm" prefetch={false}>
        {label}
      </Link>
    </div>
  );
}

export async function VenueArchivePage({
  slug,
  type,
  articleCursor,
  editionCursor,
}: {
  slug: string;
  type: VenueType;
  articleCursor?: string;
  editionCursor?: string;
}) {
  const result = await getVenuePage(slug, type);
  if (!result) notFound();

  const [articlePage, editionPage] = await Promise.all([
    getPublishedArticlesPage(result.venue.id, articleCursor),
    result.venue.type === "CONFERENCE"
      ? getConferenceEditionsPage(result.venue.id, result.preview, editionCursor)
      : Promise.resolve({ items: [] as PublicConferenceEdition[], nextCursor: null }),
  ]);
  const articles = articlePage.items;
  const editions = editionPage.items;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <VenueMasthead
        venue={result.venue}
        preview={result.preview}
        activeTab="archive"
        trail="Archive"
      />
      <div className="mt-8">
        {result.venue.type === "JOURNAL" ? (
          <JournalArchive
            venue={result.venue}
            articles={articles}
            nextArticleCursor={articlePage.nextCursor}
            archivePath={`/sbj/${result.venue.slug}/archive`}
          />
        ) : (
          <ConferenceArchive
            venue={result.venue}
            articles={articles}
            editions={editions}
            nextArticleCursor={articlePage.nextCursor}
            nextEditionCursor={editionPage.nextCursor}
            archivePath={`/sbc/${result.venue.slug}/archive`}
            articleCursor={articleCursor}
            editionCursor={editionCursor}
          />
        )}
      </div>
      <VenueImprint venue={result.venue} />
    </main>
  );
}
