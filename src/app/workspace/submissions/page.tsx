import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ChevronRight,
  FilePlus2,
  FileText,
  MailOpen,
  TrendingUp,
  CheckCircle2,
} from "lucide-react";

import { getCurrentUser } from "@/lib/auth";
import prisma from "@/lib/db";
import { formatDate } from "@/utils/date";
import { LocalDate } from "@/components/ui/LocalDate";
import { listAuthorInvitations } from "@/lib/publishing/invitations";
import { ManuscriptStatusBadge } from "@/components/workspace/ManuscriptStatusBadge";
import {
  TransferInvitationCard,
  type AuthorInvitationView,
} from "@/components/workspace/TransferInvitationCard";

const VENUE_TYPE_LABELS = {
  JOURNAL: "Journal",
  CONFERENCE: "Conference",
} as const;

const SUBMISSIONS_PAGE_SIZE = 20;
const IN_PROGRESS_STATUSES = ["SUBMITTED", "UNDER_REVIEW", "REVISION_REQUIRED"] as const;

/**
 * The author's own record: every manuscript they own, plus conference
 * invitations to submit an extended version to a journal.
 *
 * Invitation state comes from `listAuthorInvitations`: an invitation is open
 * until the author declines (`TRANSFER_DECLINED`) or a live journal clone
 * exists. A completed transfer is not listed twice — it already appears in the
 * manuscript list below.
 */
export default async function SubmissionsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string | string[]; filter?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : undefined;
  const requestedFilter = typeof params.filter === "string" ? params.filter : "all";
  const filter = ["in-progress", "published", "invitations"].includes(requestedFilter)
    ? requestedFilter
    : "all";
  const manuscriptWhere = {
    authorId: user.id,
    ...(filter === "in-progress"
      ? { status: { in: [...IN_PROGRESS_STATUSES] } }
      : filter === "published"
        ? { status: "PUBLISHED" as const }
        : {}),
  };

  const [manuscriptPage, manuscriptTotal, filteredManuscriptTotal, manuscriptGroups, invitations] = await Promise.all([
    filter === "invitations"
      ? Promise.resolve([])
      : prisma.manuscript.findMany({
          where: manuscriptWhere,
          orderBy: { createdAt: "desc" },
          take: SUBMISSIONS_PAGE_SIZE + 1,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            title: true,
            status: true,
            createdAt: true,
            venue: { select: { name: true, type: true } },
          },
        }),
    prisma.manuscript.count({ where: { authorId: user.id } }),
    filter === "invitations"
      ? Promise.resolve(0)
      : prisma.manuscript.count({ where: manuscriptWhere }),
    prisma.manuscript.groupBy({
      by: ["status"],
      where: { authorId: user.id },
      _count: { _all: true },
    }),
    listAuthorInvitations(user.id),
  ]);

  const hasMoreManuscripts = manuscriptPage.length > SUBMISSIONS_PAGE_SIZE;
  const manuscripts = manuscriptPage.slice(0, SUBMISSIONS_PAGE_SIZE);
  const nextManuscriptCursor = hasMoreManuscripts
    ? manuscripts[manuscripts.length - 1]?.id
    : undefined;
  const manuscriptCounts = new Map(
    manuscriptGroups.map((group) => [group.status, group._count._all]),
  );

  const visibleInvitations: AuthorInvitationView[] = invitations
    .filter((invitation) => invitation.state !== "SUBMITTED")
    .map((invitation) => ({
      eventId: invitation.eventId,
      manuscriptTitle: invitation.manuscriptTitle,
      sourceVenueName: invitation.sourceVenueName,
      targetVenueName: invitation.targetVenueName,
      invitedByName: invitation.invitedByName,
      invitedOn: formatDate(invitation.invitedOn),
      state: invitation.state === "DECLINED" ? "DECLINED" : "OPEN",
    }));

  const openCount = visibleInvitations.filter(
    (invitation) => invitation.state === "OPEN",
  ).length;
  const inProgressCount = (["SUBMITTED", "UNDER_REVIEW", "REVISION_REQUIRED"] as const)
    .reduce((total, status) => total + (manuscriptCounts.get(status) ?? 0), 0);
  const published = manuscriptCounts.get("PUBLISHED") ?? 0;

  return (
    <main>
      <header className="mb-8">
        <h1 className="sb-heading text-2xl">Your submissions</h1>
        <p className="sb-subtitle mt-2 max-w-2xl text-sm">
          Every paper you have submitted, its status, and any invitation to
          extend a conference paper into a journal.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label="Manuscripts"
          value={manuscriptTotal}
          icon={<FileText className="h-4 w-4" aria-hidden="true" />}
          href="/workspace/submissions#manuscripts-heading"
        />
        <StatCard
          label="In progress"
          value={inProgressCount}
          icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
          href="/workspace/submissions?filter=in-progress#manuscripts-heading"
        />
        <StatCard
          label="Published"
          value={published}
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          href="/workspace/submissions?filter=published#manuscripts-heading"
        />
        <StatCard
          label="Open invitations"
          value={openCount}
          icon={<MailOpen className="h-4 w-4" aria-hidden="true" />}
          href="/workspace/submissions?filter=invitations#invitations-heading"
        />
      </div>

      {(filter === "invitations" || (visibleInvitations.length > 0 && filter !== "in-progress" && filter !== "published")) && (
        <section aria-labelledby="invitations-heading" className="mt-8">
          <h2 id="invitations-heading" className="sb-heading text-lg">
            Journal invitations
            {openCount > 0 ? (
              <span className="ml-2 text-sm font-normal text-slate-500 dark:text-slate-400">
                {openCount} open
              </span>
            ) : null}
          </h2>
          {visibleInvitations.length > 0 ? (
            <div className="mt-3 space-y-3">
              {visibleInvitations.map((invitation) => (
                <TransferInvitationCard
                  key={invitation.eventId}
                  invitation={invitation}
                />
              ))}
            </div>
          ) : (
            <p className="sb-card mt-3 text-sm text-slate-500 dark:text-slate-400">
              No invitations are currently open.
            </p>
          )}
        </section>
      )}

      {filter !== "invitations" ? <section aria-labelledby="manuscripts-heading" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="manuscripts-heading" className="sb-heading text-lg">
            {filter === "in-progress" ? "In progress" : filter === "published" ? "Published manuscripts" : "Manuscripts"}
          </h2>
          {manuscriptTotal > 0 ? (
            <Link
              href="/workspace/submissions/new"
              className="sb-button-soft inline-flex items-center gap-1.5 text-sm"
              prefetch={false}
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              New submission
            </Link>
          ) : null}
        </div>

        {filteredManuscriptTotal === 0 ? (
          <div className="sb-card mt-3 text-center">
            <FilePlus2
              className="mx-auto h-8 w-8 text-slate-400"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
              {filter === "all" ? "No manuscript yet" : filter === "published" ? "No published manuscripts yet" : "No manuscripts in progress"}
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">
              Start a submission and the editor is notified. Your status timeline
              stays here from submission to publication.
            </p>
            <Link
              href="/workspace/submissions/new"
              className="sb-button-primary mt-4 inline-flex items-center gap-1.5"
              prefetch={false}
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              Start a submission
            </Link>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {manuscripts.map((manuscript) => (
              <li key={manuscript.id}>
                <Link
                  href={`/workspace/submissions/${manuscript.id}`}
                  className="sb-card sb-card-hover flex flex-wrap items-start justify-between gap-3"
                  prefetch={false}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-950 dark:text-slate-50">
                      {manuscript.title}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      {manuscript.venue.name}
                      {` · ${VENUE_TYPE_LABELS[manuscript.venue.type]}`}
                      {" · submitted "}
                      <LocalDate date={manuscript.createdAt} />
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ManuscriptStatusBadge status={manuscript.status} />
                    <ChevronRight
                      className="h-4 w-4 text-slate-400"
                      aria-hidden="true"
                    />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {hasMoreManuscripts && nextManuscriptCursor ? (
          <div className="mt-4 flex justify-center">
            <Link
              href={`/workspace/submissions?cursor=${encodeURIComponent(nextManuscriptCursor)}`}
              className="sb-button-soft text-sm"
              prefetch={false}
            >
              Older manuscripts
            </Link>
          </div>
        ) : null}
      </section> : null}
    </main>
  );
}

function StatCard({
  label,
  value,
  icon,
  href,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  href: string;
}) {
  return (
    <Link href={href} aria-label={`${label}: ${value}`} prefetch={false} className="sb-card block py-3 transition hover:border-slate-400 dark:hover:border-slate-600">
      <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <span className="text-slate-400 dark:text-slate-500">{icon}</span>
        {label}
      </span>
      <span className="mt-1 block text-2xl font-semibold tabular-nums text-slate-950 dark:text-slate-50">
        {value}
      </span>
    </Link>
  );
}
