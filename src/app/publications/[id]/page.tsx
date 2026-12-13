import { notFound } from "next/navigation";
import DetailPageCardShell from "@/components/cards/DetailPageCardShell";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  buildBreadcrumbList,
  buildContentJsonLd,
  CONTENT_SCHEMA,
} from "@/lib/schema";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { createClient } from "@/utils/supabase/server";
import { getPublicationById } from "../../actions/publications";
import { deletePublication } from "@/app/actions/publications";
import { RichContent } from "@/components/content/RichContent";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import Link from "next/link";

const PUBLICATION_TYPE_LABELS: Record<string, string> = {
  RESEARCH_PAPER: "Research Paper",
  CONFERENCE_PROCEEDING: "Conference Proceeding",
  PREPRINT: "Preprint",
  BOOK: "Book",
  BOOK_CHAPTER: "Book Chapter",
  THESIS: "Thesis",
  TECHNICAL_REPORT: "Technical Report",
  OTHER: "Other",
};

import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import RelatedContent from "@/components/content/RelatedContent";
import { getRelatedContent } from "@/lib/semantic/related";
import { getModeratorDeletedContent } from "@/lib/deleted-content";
import { RemovedContentNotice } from "@/components/moderation/RemovedContentNotice";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const p = await getPublicationById(id).catch(() => null);
  if (!p) {
    return buildNoindexMetadata("Removed content");
  }
  return buildMetadata({
    title: p.title,
    description: (p.abstract || p.title).replace(/<[^>]*>/g, " "),
    path: `/publications/${p.id}`,
    type: "article",
    author: p.author?.name || undefined,
    keywords: p.keywords
      ? p.keywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean)
      : undefined,
    publishedTime: p.createdAt,
    modifiedTime: p.editedAt,
    section: p.publicationType || "Publications",
  });
}

const PublicationDetailPage = async ({
  params,
}: {
  params: Promise<{ id: string }>;
}) => {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const publication = await getPublicationById(id, user?.id);

  if (!publication) {
    const removed = await getModeratorDeletedContent("publication", { id });
    if (!removed) notFound();
    return (
      <RemovedContentNotice
        backHref="/scholars"
        backLabel="Back to Scholars"
        entityId={removed.id}
        module="PUBLICATION"
        ownerId={removed.authorId}
        currentUserId={user?.id}
        hasActiveAppeal={false}
        noun="publication"
      />
    );
  }

  const p = publication;

  // Related publications via pgvector cosine similarity — read-only.
  const related = await getRelatedContent("PUBLICATION", p.id);

  async function handleDelete() {
    "use server";
    const res = await deletePublication(p.id);
    if (res?.success === false) return res;
    return { redirect: `/scholars/${p.authorId}?tab=about`, invalidateQueries: [["profile-publications", p.authorId]] };
  }

  return (
    <DetailPageCardShell
      structuredData={
        <JsonLd
          data={[
            buildContentJsonLd({
              type: CONTENT_SCHEMA.publication,
              path: `/publications/${p.id}`,
              name: p.title,
              description: p.abstract || p.title,
              author: {
                name: p.authors || p.author?.name,
                path: p.authors
                  ? null
                  : p.author?.id
                    ? `/scholars/${p.author.id}`
                    : null,
              },
              datePublished: p.createdAt,
              dateModified: p.editedAt,
              keywords: p.keywords
                ? p.keywords
                    .split(",")
                    .map((keyword) => keyword.trim())
                    .filter(Boolean)
                : null,
              extra: {
                ...(p.doi
                  ? {
                      identifier: {
                        "@type": "PropertyValue",
                        propertyID: "DOI",
                        value: p.doi,
                      },
                    }
                  : {}),
                ...(p.url ? { sameAs: [p.url] } : {}),
              },
            }),
            buildBreadcrumbList([
              { name: "Publications", path: "/publications" },
              { name: p.title, path: `/publications/${p.id}` },
            ]),
          ]}
        />
      }
      relatedContent={
        <RelatedContent key="related-publications" title="Related publications" items={related} />
      }
      backHref={`/scholars/${p.authorId}?tab=about`}
      backLabel="Back to Scholar Profile"
      authorHref={`/scholars/${p.author?.id}`}
      authorName={p.author?.name || "Scholar"}
      authorHandle={p.author?.handle || undefined}
      authorAvatarUrl={p.author?.avatarUrl || undefined}
      authorId={p.author?.id}
      isFollowing={!!p.author?.followers?.length}
      currentUserId={user?.id}
      createdDate={p.createdAt}
      editedDate={
        p.editedAt && p.editedAt > p.createdAt ? p.editedAt : undefined
      }
      managementControls={
        user?.id === p.author?.id ? (
          <OwnerActionsDropdown
            editHref={`/publications/${p.id}/edit`}
            onDelete={handleDelete}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
          />
        ) : null
      }
      footerCommentsHref=""
      footerCommentsCount={0}
      // Social interaction slots removed: no VoteButton, BookmarkButton,
      // CommentSection, or ReportMenu. Publication is a read-only citation
      // page; the owner still gets Edit/Delete from the managementControls above.
    >
      <div className="flex items-start gap-2 sm:gap-3 mb-3 sm:mb-4">
        <h1 className="min-w-0 wrap-anywhere text-lg sm:text-xl md:text-2xl font-bold text-slate-950 flex-1">
          {p.title}
        </h1>
        <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 sm:px-3 sm:py-1 text-xs sm:text-sm font-semibold text-blue-700">
          {PUBLICATION_TYPE_LABELS[p.publicationType] || p.publicationType}
        </span>
      </div>

      <p className="text-sm sm:text-base text-slate-600 mb-3 sm:mb-4">
        <span className="font-semibold text-slate-800">Authors:</span>{" "}
        {p.publicationAuthors?.length
          ? p.publicationAuthors.map((pa, index) => {
              const name = pa.user?.name || `@${pa.user?.handle}`;
              return (
                <span key={pa.userId}>
                  {index > 0 && ", "}
                  <Link
                    href={`/scholars/${pa.userId}`}
                    prefetch={false}
                    className="font-semibold text-blue-600 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                  >
                    {name}
                  </Link>
                </span>
              );
            })
          : p.authors}
      </p>

      <div className="grid grid-cols-2 gap-2 sm:gap-4 mb-4 sm:mb-6">
        {(p.journal || p.journalOrConference) && (
          <div className="metric-card min-w-0 overflow-hidden bg-indigo-50 dark:bg-indigo-900/20">
            <p className="text-xs text-indigo-500 dark:text-indigo-400 font-medium uppercase tracking-wider">
              Journal / Conference
            </p>
            <p className="mt-1 text-sm font-semibold text-indigo-800 dark:text-indigo-200 wrap-anywhere">
              {p.journal ? (
                <Link
                  href={`/journal-finder/${p.journal.id}`}
                  prefetch={false}
                  className="font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-2 hover:decoration-indigo-700 dark:text-indigo-200 dark:decoration-indigo-500"
                >
                  {p.journal.title || p.journalOrConference}
                </Link>
              ) : (
                p.journalOrConference
              )}
            </p>
          </div>
        )}
        {p.publisher && (
          <div className="metric-card min-w-0 overflow-hidden bg-cyan-50 dark:bg-cyan-900/20">
            <p className="text-xs text-cyan-500 dark:text-cyan-400 font-medium uppercase tracking-wider">
              Publisher
            </p>
            <p className="mt-1 text-sm font-semibold text-cyan-800 dark:text-cyan-200 wrap-anywhere">
              {p.publisher}
            </p>
          </div>
        )}
        {p.year && (
          <div className="metric-card min-w-0 overflow-hidden bg-rose-50 dark:bg-rose-900/20">
            <p className="text-xs text-rose-500 dark:text-rose-400 font-medium uppercase tracking-wider">
              Year
            </p>
            <p className="mt-1 text-sm font-semibold text-rose-800 dark:text-rose-200 wrap-anywhere">{p.year}</p>
          </div>
        )}
        {p.domain && (
          <div className="metric-card min-w-0 overflow-hidden bg-emerald-50 dark:bg-emerald-900/20">
            <p className="text-xs text-emerald-500 dark:text-emerald-400 font-medium uppercase tracking-wider">
              Domain
            </p>
            <p className="mt-1 text-sm font-semibold text-emerald-800 dark:text-emerald-200 wrap-anywhere">
              {p.domain}
            </p>
          </div>
        )}
        {p.volume && (
          <div className="metric-card min-w-0 overflow-hidden bg-blue-50 dark:bg-blue-900/20">
            <p className="text-xs text-blue-500 dark:text-blue-400 font-medium uppercase tracking-wider">
              Volume
            </p>
            <p className="mt-1 text-sm font-semibold text-blue-800 dark:text-blue-200 wrap-anywhere">
              {p.volume}
            </p>
          </div>
        )}
        {p.issue && (
          <div className="metric-card min-w-0 overflow-hidden bg-sky-50 dark:bg-sky-900/20">
            <p className="text-xs text-sky-500 dark:text-sky-400 font-medium uppercase tracking-wider">
              Issue
            </p>
            <p className="mt-1 text-sm font-semibold text-sky-800 dark:text-sky-200 wrap-anywhere">{p.issue}</p>
          </div>
        )}
        {p.pages && (
          <div className="metric-card min-w-0 overflow-hidden bg-teal-50 dark:bg-teal-900/20">
            <p className="text-xs text-teal-500 dark:text-teal-400 font-medium uppercase tracking-wider">
              Pages
            </p>
            <p className="mt-1 text-sm font-semibold text-teal-800 dark:text-teal-200 wrap-anywhere">
              {p.pages}
            </p>
          </div>
        )}
      </div>

      {p.doi && (
        <div className="mb-2 min-w-0">
          <span className="text-sm font-medium text-slate-500">DOI: </span>
          <SafeExternalLink
            url={`https://doi.org/${p.doi}`}
            className="text-sm text-blue-600 underline wrap-anywhere hover:text-blue-800"
          >
            {p.doi}
          </SafeExternalLink>
        </div>
      )}

      {p.isbn && (
        <div className="mb-2 min-w-0">
          <span className="text-sm font-medium text-slate-500">ISBN: </span>
          <span className="text-sm text-slate-700 wrap-anywhere">{p.isbn}</span>
        </div>
      )}

      {p.keywords && (
        <div className="mb-3 sm:mb-4 flex flex-wrap gap-1.5 sm:gap-2">
          {p.keywords
            .split(",")
            .map((kw) => kw.trim())
            .filter(Boolean)
            .map((kw) => (
              <span
                key={kw.toLowerCase()}
                className="max-w-full rounded-full border border-purple-200 bg-purple-100 px-2 py-0.5 sm:px-3 sm:py-1 text-[11px] sm:text-xs font-medium text-purple-800 wrap-anywhere dark:border-purple-800/30 dark:bg-purple-900/20 dark:text-purple-300"
              >
                {kw}
              </span>
            ))}
        </div>
      )}

      {p.abstract && (
        <div className="mt-4 sm:mt-6">
          <h3 className="text-base sm:text-lg font-semibold text-slate-950 mb-1.5 sm:mb-2">
            Abstract
          </h3>
          <RichContent content={p.abstract} />
        </div>
      )}

      {p.url && (
        <div className="flex gap-3 sm:gap-4 mb-6 sm:mb-8 mt-4 sm:mt-6">
          <SafeExternalLink
            url={p.url}
            className="flex-1 rounded-lg bg-slate-950 py-2 sm:py-2.5 text-center text-xs sm:text-sm font-semibold text-white transition-colors duration-200 hover:bg-slate-800"
          >
            View Publication
          </SafeExternalLink>
        </div>
      )}
    </DetailPageCardShell>
  );
};

export default PublicationDetailPage;
