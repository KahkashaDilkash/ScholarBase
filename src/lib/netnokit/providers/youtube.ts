import "server-only";

import { parseNetnoKitUrl } from "@/lib/netnokit/urls";
import type { NetnoKitComment } from "@/lib/netnokit/types";
import { anonymizeAuthorId, cleanText } from "@/lib/netnokit/anonymize";

const API_BASE = "https://www.googleapis.com/youtube/v3";

export type YouTubeSortOrder = "relevance" | "time";

export type YouTubeCollectOptions = {
  url: string;
  apiKey: string;
  maxComments: number;
  includeReplies: boolean;
  anonymize: boolean;
  studySalt: string;
  order?: YouTubeSortOrder;
};

type YouTubeCommentSnippet = {
  authorDisplayName: string;
  authorChannelId?: { value: string };
  textDisplay: string;
  likeCount: number;
  publishedAt: string;
  updatedAt: string;
};

type YouTubeCommentItem = {
  id: string;
  snippet: YouTubeCommentSnippet;
};

function buildYouTubeComment(
  item: YouTubeCommentItem,
  opts: YouTubeCollectOptions,
  videoId: string,
  parentId: string | null,
  threadRootId: string,
  replyCount: number,
): NetnoKitComment {
  const authorId = item.snippet.authorChannelId?.value ?? null;
  const displayName = item.snippet.authorDisplayName ?? null;
  return {
    commentId: item.id,
    parentId,
    threadRootId,
    depth: parentId ? 1 : 0,
    authorId: opts.anonymize
      ? anonymizeAuthorId(opts.studySalt, "youtube", authorId, item.snippet.authorDisplayName)
      : authorId,
    authorUsername: opts.anonymize ? null : displayName,
    authorDisplayName: opts.anonymize ? null : displayName,
    createdAt: item.snippet.publishedAt,
    updatedAt: item.snippet.updatedAt,
    likeCount: item.snippet.likeCount ?? 0,
    replyCount,
    isDeleted: false,
    permalink: `https://www.youtube.com/watch?v=${videoId}&lc=${item.id}`,
    text: item.snippet.textDisplay,
    cleanedText: cleanText(item.snippet.textDisplay),
  };
}

async function fetchAllReplies(
  parentId: string,
  headers: HeadersInit,
  remainingBudget: number,
): Promise<YouTubeCommentItem[] | null> {
  const replies: YouTubeCommentItem[] = [];
  let pageToken: string | undefined;

  while (replies.length < remainingBudget) {
    const u = new URL(`${API_BASE}/comments`);
    u.searchParams.set("part", "snippet");
    u.searchParams.set("parentId", parentId);
    u.searchParams.set("maxResults", String(Math.min(100, remainingBudget - replies.length)));
    u.searchParams.set("textFormat", "plainText");
    if (pageToken) u.searchParams.set("pageToken", pageToken);

    const res = await fetch(u, { headers, signal: AbortSignal.timeout(25000) });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      items?: YouTubeCommentItem[];
      nextPageToken?: string;
    };
    const items = data.items ?? [];
    replies.push(...items);
    pageToken = data.nextPageToken;
    if (!pageToken || items.length === 0) break;
  }

  return replies;
}

export async function collectYouTube(opts: YouTubeCollectOptions): Promise<NetnoKitComment[]> {
  const parsed = parseNetnoKitUrl(opts.url);
  if (!parsed || parsed.platform !== "youtube") throw new Error("Not a YouTube URL");
  const { videoId } = parsed;

  const headers: HeadersInit = { "X-Goog-Api-Key": opts.apiKey, Accept: "application/json" };
  const out: NetnoKitComment[] = [];
  let pageToken: string | undefined;
  let fetched = 0;
  const order = opts.order ?? "relevance";

  while (fetched < opts.maxComments) {
    const remaining = opts.maxComments - fetched;
    const pageSize = Math.min(100, remaining);
    const u = new URL(`${API_BASE}/commentThreads`);
    u.searchParams.set("part", opts.includeReplies ? "snippet,replies" : "snippet");
    u.searchParams.set("videoId", videoId);
    u.searchParams.set("maxResults", String(pageSize));
    u.searchParams.set("order", order);
    u.searchParams.set("textFormat", "plainText");
    if (pageToken) u.searchParams.set("pageToken", pageToken);

    const res = await fetch(u, { headers, signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw new Error(`YouTube API ${res.status}`);
    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet: {
          topLevelComment: YouTubeCommentItem;
          totalReplyCount: number;
        };
        replies?: { comments?: YouTubeCommentItem[] };
      }>;
      nextPageToken?: string;
    };

    for (const thread of data.items ?? []) {
      if (fetched >= opts.maxComments) break;
      const top = thread.snippet.topLevelComment;
      const topId = top.id;
      const totalReplyCount = thread.snippet.totalReplyCount ?? 0;
      out.push(buildYouTubeComment(top, opts, videoId, null, topId, totalReplyCount));
      fetched++;

      if (opts.includeReplies && fetched < opts.maxComments && totalReplyCount > 0) {
        const inlineReplies = thread.replies?.comments ?? [];
        const replyItems =
          totalReplyCount > inlineReplies.length
            ? (await fetchAllReplies(topId, headers, opts.maxComments - fetched)) ?? inlineReplies
            : inlineReplies;

        for (const reply of replyItems) {
          if (fetched >= opts.maxComments) break;
          out.push(buildYouTubeComment(reply, opts, videoId, topId, topId, 0));
          fetched++;
        }
      }
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return out;
}
