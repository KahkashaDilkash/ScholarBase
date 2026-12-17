import Link from "next/link";

import { formatDate } from "@/utils/date";
import { formatFileSize } from "@/lib/format";
import type { ArticleSummary, PublicVenue } from "@/lib/publishing/public";
import { venueBasePath } from "@/components/publishing/VenueMasthead";

/** `12` + `2` -> `"12(2)"`; `12` + null -> `"12"`; neither -> `null`. */
export function issueLocator(
  volume: number | null,
  issue: number | null,
): string | null {
  if (volume === null && issue === null) return null;
  if (volume === null) return `Issue ${issue}`;
  return issue === null ? `Vol. ${volume}` : `${volume}(${issue})`;
}

export function articleHref(venue: PublicVenue, articleId: string): string {
  return `${venueBasePath(venue.type)}/${venue.slug}/article/${articleId}`;
}

export function ArticleList({
  venue,
  articles,
  showIssue = false,
  emptyMessage = "No articles have been published in this venue yet.",
}: {
  venue: PublicVenue;
  articles: readonly ArticleSummary[];
  showIssue?: boolean;
  emptyMessage?: string;
}) {
  if (articles.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-(--card-border) px-4 py-6 text-sm text-slate-500 dark:text-slate-400">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ol className="divide-y divide-(--card-border)">
      {articles.map((article) => {
        const locator = showIssue ? issueLocator(article.volume, article.issue) : null;
        const size = formatFileSize(article.sizeBytes);

        return (
          <li key={article.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 flex-1 text-base font-semibold leading-6 text-slate-950 dark:text-slate-50">
                <Link
                  className="underline-offset-2 hover:underline"
                  href={articleHref(venue, article.id)}
                  prefetch={false}
                >
                  {article.title}
                </Link>
              </h3>
              {article.pageRange ? (
                <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">
                  pp. {article.pageRange}
                </span>
              ) : null}
            </div>

            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {article.authors.map((author) => author.name).join(", ") ||
                "Author not listed"}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              {locator ? (
                <span className="rounded-md border border-(--card-border) px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">
                  {locator}
                </span>
              ) : null}
              {article.publishedAt ? (
                <span>Published {formatDate(article.publishedAt)}</span>
              ) : null}
              {article.doi ? (
                <a
                  className="break-all underline hover:text-slate-900 dark:hover:text-slate-100"
                  href={`https://doi.org/${article.doi}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  doi:{article.doi}
                </a>
              ) : null}
              {article.fileName ? (
                <a
                  className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:bg-blue-950/50"
                  href={`/api/papers/${article.id}/file`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  PDF{size ? ` (${size})` : ""}
                </a>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
