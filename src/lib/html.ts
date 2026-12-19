const HTML_ENTITY_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const XML_ENTITY_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (ch) => HTML_ENTITY_MAP[ch] ?? ch);
}

export function escapeXml(value: unknown): string {
  return String(value ?? "").replace(/[&<>'"]/g, (ch) => XML_ENTITY_MAP[ch] ?? ch);
}

/**
 * Strips HTML markup down to visible plain text (server-safe, no DOM).
 * Expands block-level tags to newlines and decodes common entities so the
 * result approximates what the user actually typed. Used to enforce
 * character limits on rich-text content without measuring the raw HTML.
 */
export function stripHtmlTags(html: string): string {
  if (!html) return "";

  return html
    // Preserve line structure from block elements (double newline matches
    // TipTap's default blockSeparator so multi-paragraph counts agree with
    // the Editor's editor.getText().length counter)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre)>/gi, "\n\n")
    // Drop every remaining tag (opening, closing, self-closing)
    .replace(/<[^>]*>/g, "")
    // Decode common HTML entities so they count as their real characters
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    // Remove any leftover entity fragments (prevents the phantom "&" bug)
    .replace(/&[a-zA-Z]+;|&#\d+;/g, "")
    // Structural newlines from closing block tags (e.g. "<p>a</p>" -> "a\n")
    // must not count toward the limit, and empty content ("<p></p>" -> "\n")
    // must measure as 0. Trim so plain-text length matches TipTap's
    // editor.getText() for the same visible content.
    .trim();
}

export function getRichTextLength(html: string): number {
  return stripHtmlTags(html ?? "").length;
}

const HTML_TAG_PATTERN = /(<[^>]*>)/g;
// Text inside these elements is not prose: linking or mentioning there would
// break code samples and nest anchors.
const NON_TEXT_TAGS = new Set(["a", "code", "pre"]);

/**
 * Applies `replace` to the text nodes of an HTML string, leaving tags and the
 * contents of anchors/code blocks untouched. Shared by mention and URL
 * linkification so both follow the same rules.
 */
export function replaceHtmlText(
  html: string,
  replace: (text: string) => string,
): string {
  let skipDepth = 0;

  return html
    .split(HTML_TAG_PATTERN)
    .map((segment) => {
      if (!segment) return segment;

      if (segment.startsWith("<")) {
        const closing = /^<\/([a-z0-9-]+)/i.exec(segment)?.[1]?.toLowerCase();
        const opening = /^<([a-z0-9-]+)/i.exec(segment)?.[1]?.toLowerCase();
        if (closing && NON_TEXT_TAGS.has(closing)) {
          skipDepth = Math.max(0, skipDepth - 1);
        } else if (
          opening &&
          NON_TEXT_TAGS.has(opening) &&
          !/\/>\s*$/.test(segment)
        ) {
          skipDepth += 1;
        }
        return segment;
      }

      return skipDepth > 0 ? segment : replace(segment);
    })
    .join("");
}

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+/gi;
const URL_TRAILING_PUNCTUATION = /[.,;:!?]+$/;

function splitUrlTrailing(url: string): [string, string] {
  const punctuation = URL_TRAILING_PUNCTUATION.exec(url)?.[0] ?? "";
  let clean = punctuation ? url.slice(0, -punctuation.length) : url;
  let trailing = punctuation;

  // A closing paren usually belongs to the surrounding sentence, unless the
  // URL itself opened one (e.g. Wikipedia-style links).
  while (clean.endsWith(")") && !clean.includes("(")) {
    clean = clean.slice(0, -1);
    trailing = `)${trailing}`;
  }

  return [clean, trailing];
}

export function linkifyUrlsInHtml(html: string): string {
  if (!html) return html;

  return replaceHtmlText(html, (text) =>
    text.replace(URL_PATTERN, (match) => {
      const [url, trailing] = splitUrlTrailing(match);
      if (!url) return match;
      return `<a href="${url}" target="_blank" rel="noreferrer noopener" class="font-medium text-blue-600 hover:underline dark:text-blue-400">${url}</a>${trailing}`;
    }),
  );
}

export function isRichTextOverLimit(
  html: string,
  maxLength: number,
): boolean {
  if (!maxLength || maxLength <= 0) return false;
  return getRichTextLength(html) > maxLength;
}

/**
 * Extracts the `src` of every  element in an HTML string, in document
 * order and without duplicates.
 *
 * Used to build the gallery for the shared ImageLightbox from rich content:
 * the lightbox needs the list of images (to page through them) and the index
 * of the one that was clicked.
 *
 * Server-safe (pure string parsing, no DOM).
 */
export function extractImageUrlsFromHtml(html: string): string[] {
  if (!html) return [];

  const urls: string[] = [];
  const seen = new Set<string>();
  // Both quote styles: Tiptap serialises double quotes, but stored content can
  // come from elsewhere.
  const regex = /<img\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html)) !== null) {
    const src = (match[1] ?? match[2] ?? "").trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    urls.push(src);
  }

  return urls;
}