import Link from "next/link";

import { LightboxImage } from "@/components/ui/LightboxImage";
import { formatIssn } from "@/lib/publishing/identifiers";
import { REVIEW_MODEL_LABELS } from "@/lib/publishing/labels";
import type { PublicVenue } from "@/lib/publishing/public";

/**
 * Shared chrome for every public venue page.
 *
 * The masthead is the block ISSN, CSIR-NIScPR, and DOAJ reviewers inspect first:
 * full serial title, publisher name and postal location, ISSN/e-ISSN, format,
 * frequency, language, review model, and named Editor-in-Chief above the fold.
 */

export function venueBasePath(type: PublicVenue["type"]): "/sbj" | "/sbc" {
  return type === "JOURNAL" ? "/sbj" : "/sbc";
}

export function venueLabel(type: PublicVenue["type"]): string {
  return type === "JOURNAL" ? "Research journal" : "Conference proceedings";
}

/** Hyphenated when the stored value validates, otherwise shown verbatim. */
export function displayIssn(value: string | null | undefined): string | null {
  if (!value) return null;
  return formatIssn(value) || value;
}

export function licenceLabel(licenseUrl: string | null | undefined): string {
  if (!licenseUrl) return "Open access";
  if (/creativecommons\.org\/licenses\/by\/4\.0/i.test(licenseUrl)) return "CC BY 4.0";
  if (/creativecommons\.org\/licenses\/by-nc\/4\.0/i.test(licenseUrl)) return "CC BY-NC 4.0";
  if (/creativecommons\.org\/licenses\/by-sa\/4\.0/i.test(licenseUrl)) return "CC BY-SA 4.0";
  if (/creativecommons\.org\/publicdomain\/zero\/1\.0/i.test(licenseUrl)) return "CC0 1.0";
  return "Open access licence";
}

export function venueStartYear(venue: Pick<PublicVenue, "startYear" | "launchedAt">): number | null {
  return venue.startYear ?? (venue.launchedAt ? venue.launchedAt.getUTCFullYear() : null);
}

export type VenueTab = "overview" | "guidelines" | "archive";

function tabLabels(type: PublicVenue["type"]): Record<VenueTab, string> {
  return {
    overview: "Overview",
    guidelines: type === "JOURNAL" ? "Author guidelines & policies" : "Submission guidelines",
    archive: type === "JOURNAL" ? "Archive" : "Papers & editions",
  };
}

export function VenueMasthead({
  venue,
  preview,
  activeTab = "overview",
  trail,
}: {
  venue: PublicVenue;
  preview: boolean;
  activeTab?: VenueTab;
  /** Extra breadcrumb items after the venue name (e.g. the article title). */
  trail?: string;
}) {
  const base = venueBasePath(venue.type);
  const issn = displayIssn(venue.issn);
  const eissn = displayIssn(venue.eissn);
  const sinceYear = venueStartYear(venue);
  const publisherLine = [
    venue.publisherName,
    venue.publisherLocation,
    venue.country,
  ]
    .filter(Boolean)
    .join(", ");

  const identity = [
    `Published by ${publisherLine}`,
    issn ? `ISSN ${issn}` : null,
    eissn ? `e-ISSN ${eissn}` : null,
    venue.medium ? `${venue.medium}` : null,
    venue.language ? venue.language : null,
    venue.frequency ? `Published ${venue.frequency.toLowerCase()}` : null,
    sinceYear ? `Est. ${sinceYear}` : null,
  ].filter(Boolean);

  return (
    <header>
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400"
      >
        <Link className="hover:text-slate-900 dark:hover:text-slate-100" href="/" prefetch={false}>
          ScholarBase
        </Link>
        <span aria-hidden="true">/</span>
        <Link className="hover:text-slate-900 dark:hover:text-slate-100" href={base} prefetch={false}>
          {venue.type === "JOURNAL" ? "Journals" : "Conferences"}
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          className="text-slate-700 hover:underline dark:text-slate-300"
          href={`${base}/${venue.slug}`}
          prefetch={false}
        >
          {venue.name}
        </Link>
        {trail ? (
          <>
            <span aria-hidden="true">/</span>
            <span className="line-clamp-1 wrap-break-word text-slate-700 dark:text-slate-300">
              {trail}
            </span>
          </>
        ) : null}
      </nav>

      <div className="mt-4 border-b border-(--card-border) pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
            {venueLabel(venue.type)}
          </span>
          {venue.subjectArea ? (
            <>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {venue.subjectArea}
              </span>
            </>
          ) : null}
          <span className="rounded-full border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            Diamond Open Access · No APC
          </span>
          <span className="rounded-full border border-(--card-border) px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
            {REVIEW_MODEL_LABELS[venue.reviewModel]}
          </span>
        </div>

        <div className="mt-2.5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <h1 className="min-w-0 wrap-break-word text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50 sm:text-4xl">
            {venue.name}
          </h1>
          {venue.isPublished && !venue.isDemo ? (
            <Link
              href={`/workspace/submissions/new?venue=${venue.slug}`}
              className="sb-button-primary inline-flex min-h-11 w-full shrink-0 items-center justify-center text-sm sm:w-auto"
              prefetch={false}
            >
              {venue.type === "JOURNAL" ? "Submit a manuscript" : "Submit a paper"}
            </Link>
          ) : null}
        </div>

        {venue.coverImageUrl ? (
          <LightboxImage
            src={venue.coverImageUrl}
            alt={`${venue.name} cover image`}
            width={960}
            height={240}
            label={`Open full cover image for ${venue.name}`}
            className="mt-5 h-36 w-full rounded-2xl border border-(--card-border) object-cover transition hover:opacity-95 sm:h-52"
          />
        ) : null}

        <p className="mt-3 text-xs leading-6 text-slate-600 dark:text-slate-300 sm:text-sm">
          {identity.join(" · ")}
        </p>

        {preview ? (
          <p
            role="status"
            className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-900/20 dark:text-amber-200"
          >
            Editor preview — this venue is not published, so it is hidden from
            search engines and the sitemap.
          </p>
        ) : null}
      </div>

      <nav
        aria-label="Venue sections"
        className="mt-4 flex items-center gap-1 overflow-x-auto rounded-2xl border border-(--card-border) bg-(--surface) p-1.5 shadow-sm"
      >
        {(["overview", "guidelines", "archive"] as const).map((tab) => {
          const href =
            tab === "overview" ? `${base}/${venue.slug}` : `${base}/${venue.slug}/${tab}`;
          const active = tab === activeTab;

          return (
            <Link
              key={tab}
              href={href}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "shrink-0 whitespace-nowrap rounded-full bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900 sm:text-sm"
                  : "shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:text-sm"
              }
              prefetch={false}
            >
              {tabLabels(venue.type)[tab]}
            </Link>
          );
        })}
        <Link
          href={`${base}/${venue.slug}#editorial-board`}
          className="shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:text-sm"
          prefetch={false}
        >
          {venue.type === "JOURNAL" ? "Editorial board" : "Committee"}
        </Link>
      </nav>
    </header>
  );
}

/**
 * Footer imprint. Every venue page ends with full publisher accountability,
 * postal location, serial identifiers, licensing, and editorial contact.
 */
export function VenueImprint({ venue }: { venue: PublicVenue }) {
  const issn = displayIssn(venue.issn);
  const eissn = displayIssn(venue.eissn);
  const sinceYear = venueStartYear(venue);
  const addressParts = [venue.publisherLocation, venue.country].filter(Boolean);
  const licenseText = licenceLabel(venue.licenseUrl);

  return (
    <footer className="mt-12 border-t border-(--card-border) pt-6 text-xs leading-6 text-slate-500 dark:text-slate-400">
      <p className="font-semibold text-slate-800 dark:text-slate-200">{venue.name}</p>
      <p className="mt-1">
        Published by <span className="font-medium text-slate-700 dark:text-slate-300">{venue.publisherName}</span>
        {addressParts.length > 0 ? ` — ${addressParts.join(", ")}` : ""}.{" "}
        {issn ? `ISSN ${issn}. ` : ""}
        {eissn ? `e-ISSN ${eissn}. ` : ""}
        {venue.medium ? `Format: ${venue.medium}. ` : ""}
        {venue.language ? `Language: ${venue.language}. ` : ""}
        {sinceYear ? `Commenced: ${sinceYear}. ` : ""}
      </p>
      <p className="mt-0.5">
        Authors retain copyright.{" "}
        {venue.licenseUrl ? (
          <a
            className="underline hover:text-slate-900 dark:hover:text-slate-100"
            href={venue.licenseUrl}
            rel="license noopener noreferrer"
            target="_blank"
          >
            Open access under {licenseText}
          </a>
        ) : (
          "Open access without author charges."
        )}
        {" · "}
        No submission or article processing charges.
      </p>
      {venue.contactEmail ? (
        <p className="mt-0.5">
          Editorial office:{" "}
          <a
            className="break-all underline hover:text-slate-900 dark:hover:text-slate-100"
            href={`mailto:${venue.contactEmail}`}
          >
            {venue.contactEmail}
          </a>
        </p>
      ) : null}
      {venue.isPublished && !venue.isDemo ? (
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <a
            className="underline hover:text-slate-900 dark:hover:text-slate-100"
            href={`${venueBasePath(venue.type)}/${venue.slug}/feed.xml`}
          >
            RSS 2.0 Feed
          </a>
          <a
            className="underline hover:text-slate-900 dark:hover:text-slate-100"
            href={`/api/oai?verb=ListRecords&metadataPrefix=oai_dc&set=${venue.type === "JOURNAL" ? "sbj" : "sbc"}:${venue.slug}`}
          >
            OAI-PMH 2.0 Metadata
          </a>
        </p>
      ) : null}
    </footer>
  );
}

export function VenueSection({
  id,
  title,
  description,
  children,
  className = "",
}: {
  id?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`sb-card scroll-mt-6 ${className}`}>
      <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50 sm:text-xl">
        {title}
      </h2>
      {description ? (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{description}</p>
      ) : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
