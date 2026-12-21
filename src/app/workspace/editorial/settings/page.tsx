import { redirect } from "next/navigation";

import { VenueSettingsPanel, type VenueSettingsValues } from "@/components/workspace/VenueSettingsForm";
import { getCurrentUser, isUserAdmin } from "@/lib/auth";
import prisma from "@/lib/db";

export default async function EditorialSettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ venue?: string; section?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const admin = await isUserAdmin(user.id);
  const venues = await prisma.venue.findMany({
    where: admin
      ? undefined
      : { team: { some: { userId: user.id, roleTitle: "EDITOR_IN_CHIEF" } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      type: true,
      coverImageUrl: true,
      editorName: true,
      editorAffiliation: true,
      frequency: true,
      contactEmail: true,
      publisherLocation: true,
      country: true,
      language: true,
      subjectArea: true,
      medium: true,
      startYear: true,
      emailSignature: true,
      reviewModel: true,
      aimsAndScope: true,
      authorGuidelines: true,
      peerReviewPolicy: true,
      ethicsPolicy: true,
      _count: { select: { manuscripts: { where: { status: "PUBLISHED" } } } },
      board: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { name: true, roleTitle: true, affiliation: true, country: true, orcid: true },
      },
      editions: { orderBy: [{ year: "desc" }, { slug: "desc" }], select: { id: true, slug: true, label: true, year: true, term: true, status: true, volume: true, isbn: true, isPublished: true, coverImageUrl: true, startsAt: true, endsAt: true, location: true, timezone: true, websiteUrl: true, proceedingsDoi: true, cfpOpenAt: true, submissionDeadline: true, notificationAt: true, cameraReadyAt: true, maxSubmissionsPerAuthor: true, programItems: { orderBy: [{ startsAt: "asc" }, { sortOrder: "asc" }], select: { id: true, title: true, type: true, startsAt: true, room: true, speakers: true } } } },
      journalIssues: { orderBy: [{ volume: "desc" }, { number: "desc" }], select: { id: true, volume: true, number: true, title: true, description: true, publicationDate: true, guestEditors: true, cfpOpenAt: true, submissionDeadline: true, coverImageUrl: true, doi: true, status: true, isPublished: true } },
    },
  });

  const values: VenueSettingsValues[] = venues.map((venue) => ({
    id: venue.id,
    name: venue.name,
    type: venue.type,
    coverImageUrl: venue.coverImageUrl,
    editorName: venue.editorName ?? "",
    editorAffiliation: venue.editorAffiliation ?? "",
    frequency: venue.frequency ?? "",
    contactEmail: venue.contactEmail ?? "",
    publisherLocation: venue.publisherLocation ?? "",
    country: venue.country ?? "India",
    language: venue.language ?? "English",
    subjectArea: venue.subjectArea ?? "",
    medium: venue.medium ?? "Online",
    startYear: venue.startYear,
    emailSignature: venue.emailSignature ?? "",
    publishedArticleCount: venue._count.manuscripts,
    reviewModel: venue.reviewModel,
    aimsAndScope: venue.aimsAndScope ?? "",
    authorGuidelines: venue.authorGuidelines ?? "",
    peerReviewPolicy: venue.peerReviewPolicy ?? "",
    ethicsPolicy: venue.ethicsPolicy ?? "",
    board: venue.board.map((member) => ({
      name: member.name,
      roleTitle: member.roleTitle,
      affiliation: member.affiliation ?? "",
      country: member.country ?? "",
      orcid: member.orcid ?? "",
    })),
    editions: venue.editions,
    journalIssues: venue.journalIssues,
  }));

  const params = await searchParams;

  return (
    <main>
      <header className="mb-6">
        <h1 className="sb-heading text-2xl">Editorial venue settings</h1>
        <p className="mt-2 text-base text-slate-600 dark:text-slate-300">
          Edit the public profile, policies, and structured editorial board for your venue.
        </p>
      </header>
      {values.length === 0 ? (
        <p className="sb-card text-sm text-slate-600 dark:text-slate-300">
          No venue is assigned to you as editor-in-chief yet. A platform administrator can grant that role from Publishing administration.
        </p>
      ) : (
        <>
          <VenueSettingsPanel
            venues={values}
            initialVenueId={params?.venue}
            initialSection={params?.section}
          />
        </>
      )}
    </main>
  );
}
