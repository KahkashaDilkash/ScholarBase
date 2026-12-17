import Link from "next/link";

import { LightboxImage } from "@/components/ui/LightboxImage";
import { ArticleList } from "@/components/publishing/ArticleList";
import { RichContent } from "@/components/content/RichContent";
import { VenueImprint, VenueMasthead } from "@/components/publishing/VenueMasthead";
import type { ArticleSummary, PublicJournalIssue, PublicVenue } from "@/lib/publishing/public";

export function JournalIssuePage({ venue, issue, articles, preview }: { venue: PublicVenue; issue: PublicJournalIssue; articles: ArticleSummary[]; preview: boolean }) {
  return <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
    <VenueMasthead venue={venue} preview={preview} activeTab="archive" trail={`Volume ${issue.volume}, Issue ${issue.number}`} />
    <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-8">
      <div className="min-w-0 space-y-6">
        <section className="sb-card">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">Journal issue</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50 sm:text-3xl">Volume {issue.volume}, Issue {issue.number}</h1>
          {issue.coverImageUrl ? <LightboxImage src={issue.coverImageUrl} alt={`Volume ${issue.volume}, Issue ${issue.number} cover`} width={960} height={320} label={`Open cover image for Volume ${issue.volume}, Issue ${issue.number}`} className="mt-4 h-40 w-full rounded-xl object-cover transition hover:opacity-95 sm:h-52" /> : null}
          {issue.title ? <p className="mt-2 text-base text-slate-600 dark:text-slate-300 sm:text-lg">{issue.title}</p> : null}
          {issue.guestEditors ? <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Guest editors: {issue.guestEditors}</p> : null}
          {issue.description ? <div className="mt-4"><RichContent content={issue.description} /></div> : null}
        </section>
        {issue.editorialHtml ? <section className="sb-card"><h2 className="text-xl font-semibold">Editorial</h2><div className="mt-4"><RichContent content={issue.editorialHtml} /></div></section> : null}
        <section className="sb-card"><h2 className="text-xl font-semibold">Table of contents</h2><div className="mt-4">{articles.length ? <ArticleList venue={venue} articles={articles} /> : <p className="text-sm text-slate-600 dark:text-slate-400">No articles have been published in this issue yet.</p>}</div></section>
      </div>
      <aside className="lg:sticky lg:top-6 lg:self-start"><section className="sb-card"><h2 className="text-base font-semibold">Issue details</h2><dl className="mt-3 space-y-3 text-sm"><div className="flex justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Status</dt><dd className="font-medium">{issue.status}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Articles</dt><dd className="font-medium">{articles.length}</dd></div>{issue.doi ? <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-500 dark:text-slate-400">DOI</dt><dd className="min-w-0 break-all text-right font-medium">{issue.doi}</dd></div> : null}</dl><Link className="mt-4 block border-t border-(--card-border) pt-4 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" href={`/sbj/${venue.slug}/archive`} prefetch={false}>All issues</Link></section></aside>
    </div>
    <VenueImprint venue={venue} />
  </main>;
}
