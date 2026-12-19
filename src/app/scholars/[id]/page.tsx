import { getCurrentUser } from "@/lib/auth";
import { FollowButton } from "@/components/interactions/FollowButton";
import { ShareButton } from "@/components/interactions/ShareButton";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ProfileAvatar } from "@/components/ui/ProfileAvatar";
import ProfileTabs from "@/components/profile/ProfileTabs";
import { ReviewerCertificateButton } from "@/components/publishing/ReviewerCertificateButton";
import prisma from "@/lib/db";
import { MessageButton } from "@/components/interactions/MessageButton";
import { ReportMenu } from "@/components/cards/ReportMenu";
import { BadgeCheck, Star } from "lucide-react";
import { FollowerCount } from "./FollowerCount";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { getProfile } from "@/app/actions/profile";
import { formatTimeAgo } from "@/utils/time-ago";
import { SEO_PAGES } from "@/constants/seo";
import { stripHtmlTags } from "@/lib/html";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  const profile = await getProfile(id, currentUser?.id).catch(() => null);
  if (!profile) {
    return buildMetadata({
      title: SEO_PAGES.scholars.title,
      description: SEO_PAGES.scholars.description,
      path: SEO_PAGES.scholars.path,
      type: "website",
      section: SEO_PAGES.scholars.section,
    });
  }
  const plainBio = stripHtmlTags(profile.bio || "").replace(/\s+/g, " ").trim();
  return buildMetadata({
    title: `${profile.name || "Scholar"}${profile.handle ? ` (@${profile.handle})` : ""}`,
    description: plainBio || `${profile.name || "Scholar"} on ScholarBase`,
    path: `/scholars/${profile.id}`,
    type: "profile",
  });
}

export default async function ScholarProfile({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const currentUser = await getCurrentUser();

  const profile = await getProfile(id, currentUser?.id);

  if (!profile) notFound();

  const { isFollowing, isOwnProfile } = profile;

  const [related, completedReviews] = await Promise.all([
    profile.isDeleted
      ? Promise.resolve([])
      : getRelatedContent("SCHOLAR", profile.id),
    profile.isDeleted
      ? Promise.resolve([] as Array<{ manuscript: { venueId: string } }>)
      : prisma.reviewTask.findMany({
          where: {
            reviewerId: profile.id,
            isCompleted: true,
            conflictDeclaredAt: null,
          },
          select: { manuscript: { select: { venueId: true } } },
        }),
  ]);
  const verifiedReviewCount = completedReviews.length;
  const verifiedVenueCount = new Set(
    completedReviews.map((review) => review.manuscript.venueId),
  ).size;

  return (
    <main className="mx-auto max-w-5xl px-0 py-3 sm:px-4 sm:py-6">
      <JsonLd
        data={[
          buildContentJsonLd({
            type: CONTENT_SCHEMA.user,
            path: `/scholars/${profile.id}`,
            name: profile.name || "Scholar",
            description: profile.bio,
            image: profile.avatarUrl,
            datePublished: profile.createdAt,
            extra: {
              ...(profile.handle
                ? { alternateName: `@${profile.handle}` }
                : {}),
              // ORCID is the one durable identifier a scholar profile can
              // claim, and `sameAs` is how a search engine connects this page
              // to the same person elsewhere.
              ...(profile.orcidUrl ? { sameAs: [profile.orcidUrl] } : {}),
            },
          }),
          buildBreadcrumbList([
            { name: "Scholars", path: "/scholars" },
            {
              name: profile.name || "Scholar",
              path: `/scholars/${profile.id}`,
            },
          ]),
        ]}
      />
      <div className="mb-8 flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-x-8 lg:gap-y-0">
        <div className="lg:row-span-2 lg:min-w-0">
          <div className="flex items-center gap-3 sm:gap-6">
            <div className="flex h-22 w-22 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-slate-200 shadow-md dark:border-slate-950 dark:bg-slate-800 sm:h-24 sm:w-24">
              <ProfileAvatar
                src={profile.avatarUrl}
                name={profile.name}
                containerClassName="h-22 w-22 sm:h-24 sm:w-24"
                fallbackClassName="text-2xl font-bold text-slate-400 dark:text-slate-500 sm:text-3xl"
              />
            </div>

            <div className="min-w-0">
              <h1 className="min-w-0 max-w-full wrap-break-word text-2xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-3xl dark:text-slate-50">
                <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <span className="truncate" title={profile.name ?? undefined}>
                    {profile.name}
                  </span>
                  {profile.institutionVerifiedAt && (
                    <BadgeCheck
                      className="h-5 w-5 shrink-0 sm:h-6 sm:w-6 text-emerald-600 dark:text-emerald-400"
                      aria-label="Institutional email verified"
                    />
                  )}
                </span>
              </h1>
              <p className="font-medium text-blue-700 dark:text-blue-300">
                {profile.handle ? `@${profile.handle}` : "No handle set"}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
                <FollowerCount
                  followerCount={profile.followersCount}
                  followingCount={profile.followingCount}
                  profileId={profile.id}
                  currentUserId={currentUser?.id}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm text-slate-500 dark:text-slate-400 lg:justify-start">
          <span className="inline-flex items-center gap-1">
            <Star className="h-3.5 w-3.5 text-amber-500" />
            {profile.reputation} reputation
          </span>
          {verifiedReviewCount > 0 ? (
            <ReviewerCertificateButton
              scholarName={profile.name || "Scholar"}
              handle={profile.handle}
              orcidUrl={profile.orcidUrl}
              reviewCount={verifiedReviewCount}
              venueCount={verifiedVenueCount}
            />
          ) : null}
          <span suppressHydrationWarning>
            Joined {formatTimeAgo(profile.createdAt)}
          </span>

          <div className="flex shrink-0 items-center gap-1">
            <ReportMenu
              entityId={profile.id}
              entityType="POST"
              module="SCHOLAR_PROFILE"
              direction="down"
              ownerId={profile.id}
              currentUserId={currentUser?.id}
              isFrozen={profile.isFrozen}
              isDeleted={profile.isDeleted}
              hasActiveAppeal={profile.hasActiveAppeal}
              reportLabel="Report User"
            />
            <ShareButton
              label="Share profile"
              href={`/scholars/${profile.id}`}
            />
          </div>
        </div>

        <div className="flex w-full justify-end lg:w-auto lg:justify-self-end">
          {isOwnProfile ? (
            <div className="flex w-full justify-end sm:w-auto">
              <Link
                prefetch={false}
                href={`/scholars/${profile.id}/settings`}
                className="sb-button-soft w-full justify-center sm:w-auto"
              >
                Edit Profile
              </Link>
            </div>
          ) : (
            <div className="flex w-full gap-2 sm:w-auto">
              <MessageButton
                recipientId={profile.id}
                recipientName={profile.name}
              />
              <FollowButton
                targetId={profile.id}
                isFollowing={isFollowing}
                currentUserId={currentUser?.id}
              />
            </div>
          )}
        </div>
      </div>

      <ProfileTabs
        profile={{
          id: profile.id,
          name: profile.name,
          handle: profile.handle,
          avatarUrl: profile.avatarUrl,
          bio: profile.bio,
          interests: profile.interests,
          githubUrl: profile.githubUrl,
          orcidUrl: profile.orcidUrl,
          linkedinUrl: profile.linkedinUrl,
          googleScholarUrl: profile.googleScholarUrl,
        }}
        profileId={profile.id}
        currentUserId={currentUser?.id}
        relatedContent={
          <RelatedContent
            key="similar-scholars"
            title="Similar scholars"
            items={related}
          />
        }
      />
    </main>
  );
}
