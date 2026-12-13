"use client";

import ListPageCardShell from "@/components/cards/ListPageCardShell";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { RichContent } from "@/components/content/RichContent";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import { deletePublication } from "@/app/actions/publications";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import type { PublicationWithAuthor } from "@/types/cards";
import { stripHtmlTags } from "@/lib/html";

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

export function PublicationCard({
  publication,
  currentUserId,
}: {
  publication: PublicationWithAuthor;
  currentUserId?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === publication.authorId;

  // Share payload: mirror publications/[id]/page.tsx generateMetadata().
  const shareTitle = publication.title;
  const shareText =
    stripHtmlTags(publication.abstract || "").trim() || publication.title;

  const authorLinks = publication.publicationAuthors?.length ? publication.publicationAuthors.map((pa, index) => {
    const name = pa.user?.name || `@${pa.user?.handle}`;
    return (
      <span
        key={pa.userId}
        role="link"
        tabIndex={0}
        data-author-id={pa.userId}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.nativeEvent?.stopImmediatePropagation();
          router.push(`/scholars/${pa.userId}`);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            router.push(`/scholars/${pa.userId}`);
          }
        }}
        className="cursor-pointer font-semibold text-blue-600 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
      >
        {index > 0 && ", "}
        {name}
      </span>
    );
  }) : null;

  return (
    <ListPageCardShell
      authorHref={`/scholars/${publication.author?.id}`}
      authorName={publication.author?.name || "Scholar"}
      authorId={publication.authorId}
      isFollowing={false}
      currentUserId={currentUserId}
      authorHandle={publication.author?.handle || undefined}
      authorAvatarUrl={publication.author?.avatarUrl || undefined} authorVerified={!!(publication.author?.institutionVerifiedAt)}
      detailPageHref={`/publications/${publication.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/publications/${publication.id}/edit`}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
            onDelete={async () => {
              try {
                const response = await deletePublication(publication.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete publication."), "error");
                  return { refresh: false };
                }
                removeFromList<PublicationWithAuthor>(queryClient, ["profile-publications", publication.authorId], response.data.deletedId);
                queryClient.setQueryData<number>(["profile-publication-count", publication.authorId], (prev) =>
                  typeof prev === "number" ? Math.max(0, prev - 1) : prev,
                );
                toast("Publication deleted successfully.", "success");
                return { refresh: false };
              } catch (error) {
                const message = friendlyActionError(error, "Unknown error");
                toast(message, "error");
                return { refresh: false };
              }
            }}
          />
        )
      }
      createdDate={publication.createdAt}
      editedDate={
        publication.editedAt && publication.editedAt > publication.createdAt ? publication.editedAt : undefined
      }
      footerVoteButton={undefined}
      footerBookmarkButton={undefined}
      footerCommentsHref={undefined}
      footerCommentsCount={0}
      footerReportMenu={undefined}
      noBodyLink={true}
      bodyBottomContent={
        publication.url ? (
          <div className="flex gap-3 mt-4">
            <SafeExternalLink
              url={publication.url}
              className="flex-1 rounded-lg bg-slate-950 py-2 text-center text-xs font-semibold text-white transition-colors duration-200 hover:bg-slate-800"
            >
              View Publication
            </SafeExternalLink>
          </div>
        ) : null
      }
    >
      <Link href={`/publications/${publication.id}`} prefetch={false} className="block group">
        <div className="flex items-start justify-between gap-3 mb-2">
          <h2 className="min-w-0 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
            {publication.title}
          </h2>
          <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
            {PUBLICATION_TYPE_LABELS[publication.publicationType] ||
              publication.publicationType}
          </span>
        </div>

        <p className="wrap-break-word text-sm text-slate-500 mb-2 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-200">Authors:</span>{" "}
          {authorLinks ?? publication.authors}
        </p>

        {publication.abstract && (
          <RichContent
            content={publication.abstract}
            className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
          />
        )}

        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500">
          {publication.journal?.title || publication.journalOrConference ? (
            <span className="max-w-full rounded-full border border-slate-200 bg-slate-200 px-2.5 py-1 text-slate-800 wrap-anywhere dark:bg-slate-800 dark:border-slate-800 dark:text-slate-300">
              {publication.journal ? (
                <span
                  role="link"
                  tabIndex={0}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    router.push(`/journal-finder/${publication.journal!.id}`);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      router.push(`/journal-finder/${publication.journal!.id}`);
                    }
                  }}
                  className="cursor-pointer text-blue-700 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-700 dark:text-blue-300 dark:decoration-blue-500"
                >
                  {publication.journal.title || publication.journalOrConference}
                </span>
              ) : (
                publication.journalOrConference
              )}
            </span>
          ) : null}
          {publication.year && (
            <span className="rounded-full border border-slate-200 bg-slate-200 px-2.5 py-1 text-slate-800 dark:bg-slate-800 dark:border-slate-800 dark:text-slate-300">
              {publication.year}
            </span>
          )}
          {publication.domain && (
            <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/20 dark:text-emerald-300">
              {publication.domain}
            </span>
          )}
          {publication.keywords
            ?.split(",")
            .map((kw) => kw.trim())
            .filter(Boolean)
            .map((kw) => (
              <span
                key={kw.toLowerCase()}
                className="max-w-full rounded-full border border-slate-200 bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800 wrap-anywhere dark:bg-slate-800 dark:border-slate-800 dark:text-slate-300"
              >
                {kw}
              </span>
            ))}
        </div>
      </Link>
    </ListPageCardShell>
  );
}