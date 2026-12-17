import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, MapPin, ShieldCheck } from "lucide-react";

import { RichContent } from "@/components/content/RichContent";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  ArticleList,
  articleHref,
  issueLocator,
} from "@/components/publishing/ArticleList";
import {
  VenueImprint,
  VenueMasthead,
  VenueSection,
  displayIssn,
  licenceLabel,
  venueBasePath,
  venueStartYear,
} from "@/components/publishing/VenueMasthead";
import { plainText } from "@/lib/schema";
import { SITE_URL } from "@/constants/seo";
import { REVIEW_MODEL_LABELS } from "@/lib/publishing/labels";
import { formatDate } from "@/utils/date";
import {
  getConferenceEditionsPage,
  getOpenSpecialIssues,
  getPublishedArticles,
  getVenueEditorialMetrics,
  getVenuePage,
  groupIntoIssues,
  issueStats,
  type IssueGroup,
  type PublicConferenceEdition,
  type PublicJournalIssue,
  type PublicVenue,
  type VenueType,
} from "@/lib/publishing/public";
import type { VenueEditorialMetrics } from "@/lib/publishing/review-metrics";

/**
 * Public home page for a research journal (`/sbj/[slug]`) or conference (`/sbc/[slug]`).
 *
 * Designed around international scholarly publishing and ISSN/NIScPR review order:
 * identity + bibliographic metadata above the fold on both mobile and desktop,
 * aims & scope, active CFP or current issue TOC, transparent editorial board with
 * affiliations, countries, and ORCID badges, and the publisher imprint.
 */

function groupBoard(venue: PublicVenue) {
  const groups = new Map<string, PublicVenue["board"]>();

  for (const member of venue.board) {
    const list = groups.get(member.roleTitle) ?? [];
    list.push(member);
    groups.set(member.roleTitle, list);
  }

  return [...groups.entries()];
}

function BoardList({ venue }: { venue: PublicVenue }) {
  const groups = groupBoard(venue);

  if (groups.length === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        The editorial board is being constituted.
      </p>
    );
  }

  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {groups.map(([role, members]) => (
        <div key={role} className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {role}
          </h3>
          <ul className="mt-2.5 space-y-3">
            {members.map((member) => (
              <li
                key={`${member.name}-${member.roleTitle}`}
                className="rounded-xl border border-(--card-border) p-3"
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {member.name}
                </p>
                {member.affiliation || member.country ? (
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {[member.affiliation, member.country].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {member.orcid ? (
                  <a
                    className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:underline dark:bg-emerald-950/40 dark:text-emerald-300"
                    href={`https://orcid.org/${member.orcid}`}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    ORCID {member.orcid}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Facts({
  venue,
  issues,
  metrics,
  compact = false,
}: {
  venue: PublicVenue;
  issues: IssueGroup[];
  metrics?: VenueEditorialMetrics;
  compact?: boolean;
}) {
  const stats = issueStats(issues);
  const issn = displayIssn(venue.issn);
  const eissn = displayIssn(venue.eissn);
  const sinceYear = venueStartYear(venue);

  const facts: Array<[string, string | null]> = [
    ["Publisher", venue.publisherName],
    ["Location", [venue.publisherLocation, venue.country].filter(Boolean).join(", ") || null],
    ["ISSN", issn],
    ["e-ISSN", eissn],
    ["Format", venue.medium],
    ["Frequency", venue.frequency],
    ["Starting year", sinceYear ? String(sinceYear) : null],
    ["Language", venue.language],
    ["Peer review", REVIEW_MODEL_LABELS[venue.reviewModel]],
    ...(venue.type === "JOURNAL"
      ? [["Submissions", "Open year-round (rolling)"] as [string, string]]
      : []),
    ["Author charges", "None (Diamond OA)"],
    ["Licence", licenceLabel(venue.licenseUrl)],
    ["Editor-in-chief", venue.editorName],
    ["Published items", String(stats.articleCount)],
    ...(metrics?.medianDecisionDays
      ? [["Median decision", `${metrics.medianDecisionDays} days`] as [string, string]]
      : []),
    ...(metrics?.medianPublishDays
      ? [["Median to publish", `${metrics.medianPublishDays} days`] as [string, string]]
      : []),
    ...(metrics?.acceptanceRatePercent !== null && metrics?.acceptanceRatePercent !== undefined
      ? [["Acceptance rate", `${metrics.acceptanceRatePercent}%`] as [string, string]]
      : []),
  ];

  const rows = facts.filter(([, value]) => Boolean(value));

  if (compact) {
    return (
      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border border-(--card-border) p-2.5">
            <dt className="text-[11px] text-slate-500 dark:text-slate-400">{label}</dt>
            <dd className="mt-0.5 wrap-break-word font-medium text-slate-900 dark:text-slate-100">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <dl className="space-y-3 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3">
          <dt className="shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="min-w-0 wrap-break-word text-right font-medium text-slate-900 dark:text-slate-100">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function IssueBlock({
  venue,
  group,
  title,
  href,
}: {
  venue: PublicVenue;
  group: IssueGroup;
  title: string;
  href?: string;
}) {
  const locator = issueLocator(group.volume, group.issue);
  const latest = group.latest;

  return (
    <section className="sb-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50 sm:text-xl">
          {href ? (
            <Link className="underline-offset-2 hover:text-blue-700 hover:underline dark:hover:text-blue-300" href={href} prefetch={false}>
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {[locator, latest ? formatDate(latest) : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="mt-4">
        <ArticleList venue={venue} articles={group.articles} />
      </div>
    </section>
  );
}

function JournalBody({
  venue,
  issues,
  openSpecialIssues,
}: {
  venue: PublicVenue;
  issues: IssueGroup[];
  openSpecialIssues: PublicJournalIssue[];
}) {
  const currentIssue = issues.find((group) => group.volume !== null) ?? null;
  const onlineFirst = issues.find((group) => group.volume === null) ?? null;

  return (
    <div className="space-y-6">
      {openSpecialIssues.length > 0 ? (
        <section className="sb-card border-blue-200 dark:border-blue-500/30">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
            Open calls &amp; special issues
          </span>
          <ul className="mt-3 space-y-3">
            {openSpecialIssues.map((special) => (
              <li
                key={special.id}
                className="rounded-xl border border-(--card-border) p-3.5"
              >
                <Link
                  href={`/sbj/${venue.slug}/issues/${special.volume}/${special.number}`}
                  className="text-base font-semibold text-slate-950 underline-offset-2 hover:text-blue-700 hover:underline dark:text-slate-50 dark:hover:text-blue-300"
                  prefetch={false}
                >
                  Volume {special.volume}, Issue {special.number}
                  {special.title ? ` — ${special.title}` : ""}
                </Link>
                {special.guestEditors ? (
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Guest editors: {special.guestEditors}
                  </p>
                ) : null}
                {special.cfpOpenAt || special.submissionDeadline ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {special.cfpOpenAt ? `Opens ${formatDate(special.cfpOpenAt)}` : ""}
                    {special.cfpOpenAt && special.submissionDeadline ? " · " : ""}
                    {special.submissionDeadline
                      ? `Deadline ${formatDate(special.submissionDeadline)}`
                      : ""}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {onlineFirst ? (
        <IssueBlock venue={venue} group={onlineFirst} title="Online first" />
      ) : null}

      {currentIssue ? (
        <IssueBlock
          venue={venue}
          group={currentIssue}
          title={`Current issue — ${issueLocator(currentIssue.volume, currentIssue.issue) ?? "Volume"}`}
          href={
            currentIssue.volume !== null
              ? `/sbj/${venue.slug}/issues/${currentIssue.volume}/${currentIssue.issue ?? 1}`
              : undefined
          }
        />
      ) : null}

      {issues.length === 0 ? (
        <VenueSection
          title="Current issue"
          description="The inaugural issue is in preparation."
        >
          <p className="text-sm leading-6 text-slate-600 dark:text-slate-400">
            Accepted manuscripts appear here once the editor publishes the issue.
            Until then, the aims, scope, peer-review policy, and editorial board
            describe the journal in full.
          </p>
        </VenueSection>
      ) : null}

      <VenueSection
        title="Publication, ethics, and archiving"
        description="How the version of record is vetted, licensed, and preserved."
      >
        <ul className="space-y-2.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
          <li className="flex items-start gap-2">
            <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>
              Every accepted article is published as a fixed PDF — the version of
              record — alongside full citation metadata. Published articles are
              never silently overwritten; corrections and retractions are issued as
              separately dated public notices.
            </span>
          </li>
          <li>
            Articles are published under open-access terms without subscription fees,
            embargoes, or article processing charges.
          </li>
          <li>
            Every article exposes Highwire Press tags, JSON-LD, BibTeX, RIS, and
            JATS XML metadata so scholarly indexes and reference managers can harvest
            it accurately.
          </li>
        </ul>
      </VenueSection>
    </div>
  );
}

function ConferenceBody({
  venue,
  issues,
  editions,
}: {
  venue: PublicVenue;
  issues: IssueGroup[];
  editions: PublicConferenceEdition[];
}) {
  const volumes = issues.filter((group) => group.volume !== null);
  const online = issues.find((group) => group.volume === null) ?? null;
  const isbn = volumes.find((group) => group.articles.some((article) => article.isbn))
    ?.articles.find((article) => article.isbn)?.isbn;
  const visibleEditions = editions.filter(
    (edition) => !/(legacy proceedings|imported archive)/i.test(edition.label),
  );
  const activeEdition =
    visibleEditions.find((edition) =>
      ["CFP_OPEN", "REVIEW", "NOTIFICATION", "PROGRAM"].includes(edition.status),
    ) ?? visibleEditions[0] ?? null;

  return (
    <div className="space-y-6">
      {activeEdition ? (
        <section className="sb-card border-blue-200 dark:border-blue-500/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
              {activeEdition.status === "CFP_OPEN"
                ? "Call for papers open"
                : "Featured conference edition"}
            </span>
            <span className="rounded-full border border-(--card-border) px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              {activeEdition.status.replace(/_/g, " ")}
            </span>
          </div>
          <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
            <Link
              href={`/sbc/${venue.slug}/${activeEdition.slug}`}
              className="hover:text-blue-700 hover:underline dark:hover:text-blue-300"
              prefetch={false}
            >
              {activeEdition.label}
            </Link>
          </h2>
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 sm:text-sm">
            {activeEdition.startsAt ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {formatDate(activeEdition.startsAt)}
                {activeEdition.endsAt ? ` – ${formatDate(activeEdition.endsAt)}` : ""}
              </span>
            ) : null}
            {activeEdition.location ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {activeEdition.location}
              </span>
            ) : null}
            {activeEdition.submissionDeadline ? (
              <span className="font-medium text-blue-700 dark:text-blue-300">
                Submission deadline: {formatDate(activeEdition.submissionDeadline)}
              </span>
            ) : null}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {venue.isPublished &&
            !venue.isDemo &&
            ["CFP_OPEN", "REVIEW"].includes(activeEdition.status) ? (
              <Link
                href={`/workspace/submissions/new?venue=${venue.slug}&edition=${activeEdition.id}`}
                className="sb-button-primary inline-flex min-h-10 items-center gap-1.5 text-xs sm:text-sm"
                prefetch={false}
              >
                Submit to this edition
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            <Link
              href={`/sbc/${venue.slug}/${activeEdition.slug}`}
              className="sb-button-soft inline-flex min-h-10 items-center text-xs sm:text-sm"
              prefetch={false}
            >
              View edition &amp; program
            </Link>
          </div>
        </section>
      ) : null}

      {online ? (
        <IssueBlock venue={venue} group={online} title="Published papers" />
      ) : null}

      {volumes.length > 0 ? (
        <section className="sb-card" id="proceedings">
          <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50 sm:text-xl">
            Proceedings
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isbn
              ? `Collected volume, ISBN ${isbn}.`
              : "Collected volume — ISBN assigned on publication."}
          </p>
          <ul className="mt-4 space-y-3">
            {volumes.map((group) => (
              <li
                key={`${group.volume}-${group.issue ?? ""}`}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-(--card-border) p-3"
              >
                <Link
                  className="text-sm font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                  href={`${venueBasePath(venue.type)}/${venue.slug}/proceedings/${group.volume}`}
                  prefetch={false}
                >
                  {issueLocator(group.volume, group.issue) ?? "Volume"} —{" "}
                  {group.articles.length} paper
                  {group.articles.length === 1 ? "" : "s"}
                </Link>
                {group.latest ? (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {formatDate(group.latest)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <VenueSection
          title="Proceedings"
          description="The collected volume is published after the conference."
        >
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Accepted papers appear here, and the collected volume is issued with
            an ISBN once the programme closes.
          </p>
        </VenueSection>
      )}

      <VenueSection
        title="Proceedings and archiving"
        description="How papers in this conference are published."
      >
        <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
          <li>
            Each accepted paper is published as a fixed PDF — the version of
            record — with its page range in the collected volume.
          </li>
          <li>
            The volume carries an ISBN on its copyright page; individual papers
            inherit it for citation purposes and carry their own DOI when one is
            assigned.
          </li>
          <li>
            Papers remain openly readable on ScholarBase after the conference
            closes. Nothing is removed when the event ends.
          </li>
        </ul>
      </VenueSection>
    </div>
  );
}

export async function PublicVenuePage({
  slug,
  type,
}: {
  slug: string;
  type: VenueType;
}) {
  const result = await getVenuePage(slug, type);
  if (!result) notFound();

  const { venue, preview } = result;
  const [articles, editionsPage, metrics, openSpecialIssues] = await Promise.all([
    getPublishedArticles(venue.id),
    venue.type === "CONFERENCE"
      ? getConferenceEditionsPage(venue.id, preview)
      : Promise.resolve({ items: [] as PublicConferenceEdition[], nextCursor: null }),
    getVenueEditorialMetrics(venue.id),
    venue.type === "JOURNAL"
      ? getOpenSpecialIssues(venue.id, preview)
      : Promise.resolve([] as PublicJournalIssue[]),
  ]);
  const issues = groupIntoIssues(articles);
  const isJournal = venue.type === "JOURNAL";
  const base = venueBasePath(venue.type);
  const publisherAddress = [venue.publisherLocation, venue.country]
    .filter(Boolean)
    .join(", ");

  const structuredData = isJournal
    ? {
        "@type": "Periodical",
        "@id": `${SITE_URL}${base}/${venue.slug}#periodical`,
        name: venue.name,
        url: `${SITE_URL}${base}/${venue.slug}`,
        publishingPrinciples: `${SITE_URL}${base}/${venue.slug}/guidelines`,
        ...(displayIssn(venue.issn) ? { issn: displayIssn(venue.issn) } : {}),
        ...(displayIssn(venue.eissn)
          ? {
              identifier: {
                "@type": "PropertyValue",
                propertyID: "eISSN",
                value: displayIssn(venue.eissn),
              },
            }
          : {}),
        publisher: {
          "@type": "Organization",
          name: venue.publisherName,
          ...(publisherAddress ? { address: publisherAddress } : {}),
        },
        ...(venue.editorName
          ? { editor: { "@type": "Person", name: venue.editorName } }
          : {}),
        ...(venue.subjectArea ? { genre: venue.subjectArea } : {}),
        ...(venue.aimsAndScope
          ? { description: plainText(venue.aimsAndScope, 400) }
          : {}),
        ...(venue.licenseUrl ? { license: venue.licenseUrl } : {}),
        inLanguage: venue.language ?? "en",
      }
    : {
        "@type": "CollectionPage",
        "@id": `${SITE_URL}${base}/${venue.slug}#collection`,
        name: venue.name,
        url: `${SITE_URL}${base}/${venue.slug}`,
        about: { "@type": "Event", name: venue.name },
        publisher: {
          "@type": "Organization",
          name: venue.publisherName,
          ...(publisherAddress ? { address: publisherAddress } : {}),
        },
        ...(venue.subjectArea ? { genre: venue.subjectArea } : {}),
        ...(venue.aimsAndScope
          ? { description: plainText(venue.aimsAndScope, 400) }
          : {}),
        ...(venue.licenseUrl ? { license: venue.licenseUrl } : {}),
        inLanguage: venue.language ?? "en",
      };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <JsonLd data={structuredData} />
      <VenueMasthead venue={venue} preview={preview} activeTab="overview" />

      {/* Mobile-first serial identity block so key ISSN & journal metadata is visible immediately */}
      <section className="sb-card mt-6 lg:hidden" aria-label="Serial bibliographic metadata">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-950 dark:text-slate-50">
            {isJournal ? "Journal bibliographic record" : "Conference metadata"}
          </h2>
          <Link
            href={`${base}/${venue.slug}/guidelines`}
            className="text-xs font-medium text-blue-700 underline dark:text-blue-300"
            prefetch={false}
          >
            Policies
          </Link>
        </div>
        <div className="mt-3">
          <Facts venue={venue} issues={issues} metrics={metrics} compact />
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8">
        <div className="min-w-0 space-y-6">
          {venue.aimsAndScope ? (
            <VenueSection
              title={isJournal ? "Aims and scope" : "About the conference"}
            >
              <RichContent content={venue.aimsAndScope} />
            </VenueSection>
          ) : null}

          {isJournal ? (
            <JournalBody
              venue={venue}
              issues={issues}
              openSpecialIssues={openSpecialIssues}
            />
          ) : (
            <ConferenceBody
              venue={venue}
              issues={issues}
              editions={editionsPage.items}
            />
          )}

          <VenueSection
            id="editorial-board"
            title={isJournal ? "Editorial board" : "Committee"}
            description="Names, institutional affiliations, countries, and ORCID identifiers of the scholars overseeing peer review."
          >
            <BoardList venue={venue} />
          </VenueSection>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <section className="sb-card hidden lg:block">
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              {isJournal ? "Journal information" : "Conference information"}
            </h2>
            <div className="mt-4">
              <Facts venue={venue} issues={issues} metrics={metrics} />
            </div>
            <div className="mt-4 space-y-2 border-t border-(--card-border) pt-4 text-sm">
              <Link
                className="block font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                href={`${base}/${venue.slug}/guidelines`}
                prefetch={false}
              >
                Author guidelines and policies
              </Link>
              <Link
                className="block font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                href={`${base}/${venue.slug}/archive`}
                prefetch={false}
              >
                {isJournal ? "Browse the archive" : "Browse published papers"}
              </Link>
            </div>
            {venue.isPublished && !venue.isDemo ? (
              <p className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-900 dark:border-blue-500/30 dark:bg-blue-950/20 dark:text-blue-200">
                Use “{isJournal ? "Submit a manuscript" : "Submit a paper"}” above to start. Drafts save automatically.
              </p>
            ) : (
              <p className="mt-4 rounded-lg border border-dashed border-(--card-border) px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                This venue is not accepting submissions yet.
              </p>
            )}
          </section>

          {venue.editorName ? (
            <section className="sb-card">
              <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
                Editor-in-chief
              </h2>
              <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {venue.editorName}
              </p>
              {venue.editorAffiliation ? (
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  {venue.editorAffiliation}
                </p>
              ) : null}
              {venue.editorOrcid ? (
                <a
                  className="mt-2 inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:underline dark:bg-emerald-950/40 dark:text-emerald-300"
                  href={`https://orcid.org/${venue.editorOrcid}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  ORCID {venue.editorOrcid}
                </a>
              ) : null}
            </section>
          ) : null}

          {venue.contactEmail ? (
            <section className="sb-card">
              <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
                Editorial office contact
              </h2>
              <a
                className="mt-2.5 block break-all text-sm font-medium text-blue-700 underline dark:text-blue-300"
                href={`mailto:${venue.contactEmail}`}
              >
                {venue.contactEmail}
              </a>
              {publisherAddress ? (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {publisherAddress}
                </p>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>

      {articles.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Latest articles
          </h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {articles.slice(0, 6).map((article) => (
              <li key={article.id} className="min-w-0">
                <Link
                  className="text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                  href={articleHref(venue, article.id)}
                  prefetch={false}
                >
                  {article.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <VenueImprint venue={venue} />
    </main>
  );
}
