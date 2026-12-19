import Link from "next/link";
import Image from "next/image";
import type { ReviewModel } from "@prisma/client";
import { ArrowRight, BookOpen, CalendarDays, Search, ShieldCheck } from "lucide-react";

import { displayIssn } from "@/components/publishing/VenueMasthead";
import { REVIEW_MODEL_LABELS } from "@/lib/publishing/labels";
import { plainText } from "@/lib/schema";
import type { VenueType } from "@/lib/publishing/public";

type DirectoryEntry = {
  slug: string;
  name: string;
  coverImageUrl: string | null;
  publisherName: string;
  publisherLocation: string | null;
  country: string | null;
  language: string | null;
  subjectArea: string | null;
  medium: string | null;
  startYear: number | null;
  aimsAndScope: string | null;
  issn: string | null;
  eissn: string | null;
  frequency: string | null;
  editorName: string | null;
  launchedAt: Date | null;
  reviewModel: ReviewModel;
  _count: { manuscripts: number };
};

/**
 * Responsive directory of published ScholarBase journals and conferences.
 *
 * Surfaces ISSN/e-ISSN, publisher, discipline, peer-review model, format,
 * and open-access guarantees directly above the fold on both mobile and
 * desktop.
 */
export function VenueDirectory({
  type,
  venues,
  nextCursor,
  query,
}: {
  type: VenueType;
  venues: DirectoryEntry[];
  nextCursor: string | null;
  query?: string;
}) {
  const isJournal = type === "JOURNAL";
  const base = isJournal ? "/sbj" : "/sbc";
  const trimmedQuery = query?.trim() ?? "";

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <section className="sb-card relative overflow-hidden p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
          <span>ScholarBase Publishing</span>
          <span aria-hidden="true">·</span>
          <span>Diamond Open Access</span>
        </div>

        <h1 className="mt-2 text-balance text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50 sm:text-4xl">
          {isJournal ? "Peer-reviewed research journals" : "Academic conferences & proceedings"}
        </h1>
        <p className="mt-2.5 max-w-2xl text-pretty text-sm leading-6 text-slate-600 dark:text-slate-300 sm:text-base">
          {isJournal
            ? "Independent open-access serials with transparent editorial boards, verified citations, permanent PDF archiving, and zero author charges."
            : "Scholarly conference series with structured program editions, permanent proceedings volumes, ISBN attribution, and open-access papers."}
        </p>

        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-(--card-border) bg-(--surface) px-3 py-1 font-medium text-slate-700 dark:text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Zero APC / Fee-free publishing
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-(--card-border) bg-(--surface) px-3 py-1 font-medium text-slate-700 dark:text-slate-200">
            {isJournal ? (
              <BookOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            ) : (
              <CalendarDays className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            )}
            {isJournal ? "Highwire & JATS-XML ready" : "Proceedings & CFP tracking"}
          </span>
        </div>

        <form
          action={base}
          method="get"
          className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              name="q"
              defaultValue={trimmedQuery}
              aria-label={`Search ${isJournal ? "journals" : "conferences"}`}
              placeholder={`Search ${isJournal ? "journals" : "conferences"} by title, subject, editor, or ISSN…`}
              className="sb-input w-full pl-10"
            />
          </div>
          <div className="flex items-center gap-2">
            <button type="submit" className="sb-button-primary min-h-10.5 flex-1 sm:flex-initial">
              Search
            </button>
            {trimmedQuery ? (
              <Link href={base} className="sb-button-soft inline-flex min-h-10.5 items-center" prefetch={false}>
                Clear
              </Link>
            ) : null}
          </div>
        </form>
      </section>

      {venues.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-(--card-border) px-5 py-10 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {trimmedQuery
              ? `No ${isJournal ? "journals" : "conferences"} matched “${trimmedQuery}”.`
              : isJournal
                ? "No journal has been published yet."
                : "No conference has been published yet."}
          </p>
          {trimmedQuery ? (
            <Link href={base} className="sb-button-soft mt-4 inline-flex text-xs" prefetch={false}>
              View all {isJournal ? "journals" : "conferences"}
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="mt-8 grid gap-5 md:grid-cols-2">
          {venues.map((venue) => {
            const issn = displayIssn(venue.issn);
            const eissn = displayIssn(venue.eissn);
            const scope = venue.aimsAndScope ? plainText(venue.aimsAndScope) : "";
            const initials = venue.name
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((word) => word[0]?.toUpperCase() ?? "")
              .join("");
            const sinceYear =
              venue.startYear ??
              (venue.launchedAt ? venue.launchedAt.getUTCFullYear() : null);

            return (
              <li
                key={venue.slug}
                className="sb-card sb-card-hover flex h-full flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start gap-3.5">
                    {venue.coverImageUrl ? (
                      <Image
                        src={venue.coverImageUrl}
                        alt=""
                        width={64}
                        height={64}
                        unoptimized
                        className="h-14 w-14 shrink-0 rounded-xl border border-(--card-border) object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-base font-bold tracking-tight text-blue-800 dark:border-blue-500/30 dark:bg-blue-950/40 dark:text-blue-200"
                      >
                        {initials || (isJournal ? "SBJ" : "SBC")}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {venue.subjectArea ? (
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                            {venue.subjectArea}
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {isJournal ? "Research journal" : "Proceedings series"}
                          </span>
                        )}
                        <span className="shrink-0 rounded-full border border-(--card-border) px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {venue._count.manuscripts}{" "}
                          {isJournal ? "article" : "paper"}
                          {venue._count.manuscripts === 1 ? "" : "s"}
                        </span>
                      </div>
                      <h2 className="mt-1 text-lg font-semibold leading-snug tracking-tight text-slate-950 dark:text-slate-50">
                        <Link
                          className="underline-offset-2 hover:text-blue-700 hover:underline dark:hover:text-blue-300"
                          href={`${base}/${venue.slug}`}
                          prefetch={false}
                        >
                          {venue.name}
                        </Link>
                      </h2>
                    </div>
                  </div>

                  {scope ? (
                    <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
                      {scope}
                    </p>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-1.5 text-[11px]">
                    {issn ? (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        ISSN {issn}
                      </span>
                    ) : null}
                    {eissn ? (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        e-ISSN {eissn}
                      </span>
                    ) : null}
                    <span className="rounded-md border border-(--card-border) px-2 py-0.5 text-slate-600 dark:text-slate-300">
                      {REVIEW_MODEL_LABELS[venue.reviewModel]}
                    </span>
                    {venue.medium ? (
                      <span className="rounded-md border border-(--card-border) px-2 py-0.5 text-slate-600 dark:text-slate-300">
                        {venue.medium}
                      </span>
                    ) : null}
                    {venue.frequency ? (
                      <span className="rounded-md border border-(--card-border) px-2 py-0.5 text-slate-600 dark:text-slate-300">
                        {venue.frequency}
                      </span>
                    ) : null}
                    {sinceYear ? (
                      <span className="rounded-md border border-(--card-border) px-2 py-0.5 text-slate-600 dark:text-slate-300">
                        Est. {sinceYear}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-(--card-border) pt-3 text-xs text-slate-500 dark:text-slate-400">
                  <div className="min-w-0">
                    {venue.editorName ? (
                      <p className="truncate">
                        Editor-in-Chief:{" "}
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {venue.editorName}
                        </span>
                      </p>
                    ) : (
                      <p className="truncate">Published by {venue.publisherName}</p>
                    )}
                    {venue.publisherLocation || venue.country ? (
                      <p className="truncate text-[11px]">
                        {[venue.publisherLocation, venue.country]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                  </div>
                  <Link
                    href={`${base}/${venue.slug}`}
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-blue-700 hover:underline dark:text-blue-300"
                    prefetch={false}
                  >
                    Open {isJournal ? "journal" : "conference"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {nextCursor ? (
        <div className="mt-8 flex justify-center">
          <Link
            href={`${base}?cursor=${encodeURIComponent(nextCursor)}${trimmedQuery ? `&q=${encodeURIComponent(trimmedQuery)}` : ""}`}
            className="sb-button-soft text-sm"
            prefetch={false}
          >
            Load more {isJournal ? "journals" : "conferences"}
          </Link>
        </div>
      ) : null}
    </main>
  );
}
