"use client";

import { useQueryClient } from "@tanstack/react-query";
import { removeFromList } from "@/utils/cacheMutation";
import ListPageCardShell from "@/components/cards/ListPageCardShell";
import { ReportMenu } from "@/components/cards/ReportMenu";
import OwnerActionsDropdown from "@/components/cards/OwnerActionsDropdown";
import { RichContent } from "@/components/content/RichContent";
import Link from "next/link";
import { deleteResearchTool } from "@/app/actions/researchTools";
import { useToast } from "@/components/ui/Toast";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { VoteButton } from "@/components/interactions/VoteButton";
import { BookmarkButton } from "@/components/interactions/BookmarkButton";
import type { ResearchToolWithAuthor } from "@/types/cards";

export function ResearchToolCard({
  tool,
  currentUserId,
}: {
  tool: ResearchToolWithAuthor;
  currentUserId?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isOwner = currentUserId === tool.authorId;
  const isFollowing = (tool.author?.followers?.length ?? 0) > 0;
  const userVote: "UPVOTE" | "DOWNVOTE" | null =
    (tool.votes || [])[0]?.voteType ?? null;
  // Share payload: mirror research-tools/[id]/page.tsx generateMetadata().
  const shareTitle = tool.name;
  const shareText = `${tool.name} helps researchers with ${tool.use}.`;

  return (
    <ListPageCardShell
      authorHref={`/scholars/${tool.author?.id}`}
      authorName={tool.author?.name || "Scholar"}
      authorId={tool.authorId}
      isFollowing={isFollowing}
      currentUserId={currentUserId}
      authorHandle={tool.author?.handle || undefined}
      authorAvatarUrl={tool.author?.avatarUrl || undefined} authorVerified={!!(tool.author?.institutionVerifiedAt)}
      isFrozen={tool.isFrozen ?? false}
      frozenEntityId={tool.id}
      frozenModule="RESEARCH_TOOL"
      frozenEntityType="POST"
      frozenOwnerId={tool.author?.id ?? null}
      frozenHasActiveAppeal={tool.hasActiveAppeal ?? false}
      detailPageHref={`/research-tools/${tool.id}`}
      shareTitle={shareTitle}
      shareText={shareText}
      managementControls={
        isOwner && (
          <OwnerActionsDropdown
            editHref={`/research-tools/${tool.id}/edit`}
            isOwner={true}
            editLabel="Edit"
            deleteLabel="Delete"
            onDelete={async () => {
              try {
                const response = await deleteResearchTool(tool.id);
                if (!response?.success || !response.data) {
                  toast(actionErrorMessage(response, "Failed to delete tool."), "error");
                  return { refresh: false };
                }
                removeFromList<ResearchToolWithAuthor>(queryClient, ["researchTools"], response.data.deletedId);
                toast("Tool deleted successfully.", "success");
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
      createdDate={tool.createdAt}
      editedDate={tool.editedAt && tool.editedAt > tool.createdAt ? tool.editedAt : undefined}
      footerVoteButton={
        <VoteButton
          frozen={tool.isFrozen === true}
          targetId={tool.id}
          module="RESEARCH_TOOL"
          initialTotalVotes={tool.totalVotes}
          initialUserVote={userVote}
          isOwnContent={isOwner}
        />
      }
      footerBookmarkButton={
        <BookmarkButton
          frozen={tool.isFrozen === true}
          targetId={tool.id}
          module="RESEARCH_TOOL"
          initialTotalBookmarks={tool.totalBookmarks ?? 0}
          initialIsBookmarked={Array.isArray(tool.bookmarks) && tool.bookmarks.length > 0}
        />
      }
      footerCommentsHref={`/research-tools/${tool.id}`}
      footerCommentsCount={tool.totalComments}
      footerReportMenu={
        <ReportMenu
          entityId={tool.id}
          entityType="POST"
          module="RESEARCH_TOOL"
          ownerId={tool.author?.id ?? tool.authorId ?? null}
          currentUserId={currentUserId ?? null}
          isFrozen={tool.isFrozen ?? false}
          hasActiveAppeal={tool.hasActiveAppeal ?? false}
        />
      }
      noBodyLink={true}
      bodyBottomContent={
        <SafeExternalLink
          url={tool.website}
          className="mt-6 block rounded-lg bg-slate-950 py-2 text-center text-xs font-semibold text-white transition-colors duration-200 hover:bg-slate-800"
        >
          Visit Tool
        </SafeExternalLink>
      }
    >
      <Link href={`/research-tools/${tool.id}`} prefetch={false} className="block group">
        <h2 className="mb-2 wrap-anywhere text-lg font-semibold leading-tight text-slate-950 dark:text-slate-50">
          {tool.name}
        </h2>
        {tool.use && (
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300 wrap-anywhere">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Primary use:
            </span>{" "}
            {tool.use}
          </p>
        )}
        <RichContent
          content={tool.description}
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        />
      </Link>
    </ListPageCardShell>
  );
}
