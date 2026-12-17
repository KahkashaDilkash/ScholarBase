import { stripHtmlTags } from "@/lib/html";

// Notification producers historically stored the actor prefix in the title
// and body. Resolve that prefix at display time from the current profile.
const ACTOR_MARKERS = [
  " posted", " published", " shared", " added", " created", " started",
  " commented", " replied", " tagged", " mentioned", " upvoted", " followed",
  " participated",
];

/** Index of the first actor marker, or undefined when the text has no prefix. */
function actorMarkerIndex(text: string) {
  return ACTOR_MARKERS
    .map((marker) => text.indexOf(marker))
    .filter((index) => index > 0)
    .sort((a, b) => a - b)[0];
}

/**
 * Rollup suffix stored in a clustered title, e.g. " and 2 others". Display-time
 * canonicalization swaps the leading name but must keep this suffix, otherwise
 * "Ada and 2 others commented" collapses back to "Ada commented".
 */
const ROLLUP_SUFFIX = /\s+and\s+\d+\s+others?(?=\s|$)/;

const HTML_TAG_RE = /<\/?[a-z][^>]*>/i;
const TRUNCATED_TRAILING_TAG_RE =
  /<\/(?:[a-z][a-z0-9-]*)?$|<(?:p|div|span|strong|em|b|i|u|s|sup|sub|h[1-6]|ul|ol|li|blockquote|pre|code|a|img|br|hr|table|thead|tbody|tr|th|td)(?:\s[^>]*)?$/i;

/**
 * Notification bodies are denormalized previews, but several producers store
 * the rich-text HTML of the content they point at. Strip the markup and
 * collapse it to a single line so the inbox and digest show prose, never tags.
 */
export function formatNotificationPreview(value: string) {
  const text = value ?? "";
  // Only treat the value as markup when it actually contains a tag (or a tag
  // clipped mid-element at the end of a truncated preview like "...text</h1").
  // Plain prose can legitimately contain comparison operators ("score < 10 > 5"),
  // and stripping those would silently delete words.
  const hasHtml = HTML_TAG_RE.test(text) || TRUNCATED_TRAILING_TAG_RE.test(text);
  const plain = hasHtml
    ? stripHtmlTags(text.replace(TRUNCATED_TRAILING_TAG_RE, ""))
    : text;
  return plain.replace(/\s+/g, " ").trim();
}

export function canonicalizeActorPrefix(text: string, actorName: string) {
  const markerIndex = actorMarkerIndex(text);
  if (markerIndex === undefined) return text;

  const rollup = text.slice(0, markerIndex).match(ROLLUP_SUFFIX)?.[0] ?? "";
  return `${actorName}${rollup}${text.slice(markerIndex)}`;
}

/**
 * Clustered title, mirroring `formatRollupBody` in the notification worker:
 * "Ada and 2 others commented on your post".
 *
 * `othersCount` is the number of earlier distinct actors, so a row with
 * `count: 3` renders "2 others". Titles without an actor prefix (the generic
 * "New Upvote") are returned unchanged — their rollup copy lives in the body.
 */
export function formatRollupTitle(
  title: string,
  actorName: string,
  othersCount: number,
) {
  const markerIndex = actorMarkerIndex(title);
  if (markerIndex === undefined) return title;

  const suffix = othersCount === 1 ? "1 other" : `${othersCount} others`;
  return `${actorName} and ${suffix}${title.slice(markerIndex)}`;
}

export function formatPublishedContentTitle(
  title: string,
  actorName: string,
  targetType: string | null,
) {
  const target = targetType?.toLowerCase() ?? "";
  if (target === "article" && title.includes(" published")) {
    return `${actorName} published a new blog`;
  }
  if ((target === "post" || target === "socialpost") && title.includes(" ")) {
    return `${actorName} posted a research update`;
  }
  return canonicalizeActorPrefix(title, actorName);
}
