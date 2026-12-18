"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { extractImageUrlsFromHtml, linkifyUrlsInHtml, stripHtmlTags } from "@/lib/html";
import {
  linkifyMentionsInHtml,
  linkifyMentionsInMarkdown,
  type MentionRef,
} from "@/lib/mentions";
import { ImageLightbox } from "@/components/ui/ImageLightbox";
import { InlineMarkdown } from "@/components/content/InlineMarkdown";
import { normalizeExamText } from "@/lib/exam-prep/exam-text.mjs";

/**
 * User-authored LaTeX must not spam server logs with KaTeX's strict-mode
 * warnings (`commentAtEnd`, unicode warnings, …). A trailing `%` in imported
 * exam content is common and harmless to render; KaTeX escapes its input and
 * runs with `trust: false` regardless.
 */
const KATEX_OPTIONS = { strict: false } as const;

type RichContentProps = {
  content?: string | null;
  className?: string;
  /**
   * Compact rendering for list/card previews (tighter margins).
   * Detail pages use the default comfortable spacing.
   */
  compact?: boolean;
  /**
   * Stored mentions for this content. Known `@handle` text becomes a link to
   * the scholar profile; unknown handles stay plain text.
   */
  mentions?: readonly MentionRef[] | null;
  /**
   * Keep single newlines as line breaks. CommonMark collapses them to spaces,
   * which turns an imported question's "A. …\nB. …\nC. …" stem into one line.
   * Opt in for content whose source treats a newline as meaningful.
   */
  preserveLineBreaks?: boolean;
  /**
   * Normalize exam text at render time: flat "Match List I with List II"
   * becomes a two-column table and inline Assertion (A) / Reason (R) labels
   * become separate paragraphs, even when the stored row predates the
   * import/backfill normalization.
   */
  normalizeExamContent?: boolean;
};

const htmlLikePattern =
  /<(p|h[1-6]|ul|ol|li|blockquote|pre|code|sup|sub|strong|em|a|img|span|div|br|hr|table|thead|tbody|tr|th|td)(\s|>|\/)/i;

type MarkdownSegment =
  | { kind: "markdown"; content: string }
  | { kind: "table"; headers: string[]; rows: string[][] };

function parsePipeRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isDividerRow(line: string): boolean {
  const cells = parsePipeRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

/**
 * One table cell.
 *
 * The table splitter below exists because the markdown pipeline has no GFM
 * table plugin, which means cells never reach `ReactMarkdown` on their own.
 * Running each cell through it keeps inline markdown (`**bold**`) and LaTeX
 * (`$111^6$`) working instead of showing literal syntax.
 */
function TableCell({
  cell,
  header = false,
}: {
  cell: string;
  header?: boolean;
}) {
  const Tag = header ? "th" : "td";
  return <Tag>{cell ? <InlineMarkdown content={cell} /> : null}</Tag>;
}

function splitMarkdownTables(input: string): MarkdownSegment[] {
  const lines = input.split("\n");
  const segments: MarkdownSegment[] = [];
  let buffer: string[] = [];

  const flushMarkdown = () => {
    if (buffer.length > 0) {
      segments.push({ kind: "markdown", content: buffer.join("\n") });
      buffer = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const next = lines[i + 1];
    if (
      line.includes("|") &&
      next !== undefined &&
      next.includes("|") &&
      isDividerRow(next)
    ) {
      flushMarkdown();
      const headers = parsePipeRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].includes("|")) {
        rows.push(parsePipeRow(lines[i]));
        i += 1;
      }
      segments.push({ kind: "table", headers, rows });
      continue;
    }
    buffer.push(line);
    i += 1;
  }
  flushMarkdown();
  return segments;
}

export function RichContent({
  content,
  className = "",
  compact = false,
  mentions,
  preserveLineBreaks = false,
  normalizeExamContent = false,
}: RichContentProps) {
  const router = useRouter();
  const normalized = content?.trim();
  const [isHydrated, setIsHydrated] = useState(false);
  // Index of the inline image currently open in the lightbox, or null.
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    setIsHydrated(true);
  }, []);

  const isHtml = normalized ? htmlLikePattern.test(normalized) : false;

  // Sanitising is a real HTML parse and the composer's live preview
  // re-renders on every keystroke, so both the parse and the image scan are
  // memoised on the content instead of re-running on every render.
  const safeHtml = useMemo(
    () => (isHtml && normalized ? sanitizeRichHtml(normalized) : ""),
    [isHtml, normalized],
  );

  // Linkify after sanitising: the only HTML added is our own fixed anchor
  // markup, and existing anchors/code blocks are skipped by the helper.
  const renderedHtml = useMemo(
    () => linkifyUrlsInHtml(linkifyMentionsInHtml(safeHtml, mentions)),
    [safeHtml, mentions],
  );

  const markdownSource = useMemo(
    () =>
      normalizeExamContent
        ? normalizeExamText(content ?? "")
        : content ?? "",
    [content, normalizeExamContent],
  );

  const renderedMarkdown = useMemo(
    () => (!isHtml ? linkifyMentionsInMarkdown(markdownSource, mentions) : ""),
    [isHtml, markdownSource, mentions],
  );

  const segments = useMemo(
    () => (!isHtml ? splitMarkdownTables(renderedMarkdown) : []),
    [isHtml, renderedMarkdown],
  );

  // Every inline image in the body, in document order — the lightbox pages
  // through these.
  const imageUrls = useMemo(() => extractImageUrlsFromHtml(safeHtml), [safeHtml]);

  if (!normalized) {
    return null;
  }

  if (
    isHtml &&
    stripHtmlTags(normalized).length === 0 &&
    !/<(img|hr|table|pre)\b/i.test(normalized)
  ) {
    return null;
  }

  // Typography parity with the Tiptap editor (prose) + compact card density.
  // `sb-rich-content` in globals.css provides the unlayered fallback for
  // list bullets/numbers, headings and quotes killed by Tailwind preflight.
  const baseClass = `sb-rich-content prose prose-slate dark:prose-invert max-w-none wrap-anywhere ${
    compact ? "prose-sm" : "prose-sm sm:prose-base"
  } ${className}`;

  if (isHtml) {
    // The browser parses server HTML before React hydrates it. Sanitized rich
    // HTML can therefore produce a different child tree on the client (for
    // example around links), so keep the initial shell identical and mount
    // the HTML after hydration.
    if (!isHydrated) {
      return <div className={baseClass} />;
    }

    return (
      <>
        <div
          className={baseClass}
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
          onClick={(e) => {
            const target = e.target as HTMLElement;
            // Content links sit inside card-wide <Link> wrappers, so stop the
            // outer card handler. Mentions are routed explicitly; other links
            // keep their native behaviour (the URL anchors open a new tab).
            const anchor = target.closest?.("a") as HTMLAnchorElement | null;
            if (anchor) {
              e.stopPropagation();
              if (!anchor.hasAttribute("data-mention-link")) return;
              const href = anchor.getAttribute("href");
              if (!href) return;
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              router.push(href);
              return;
            }
            // Clicking an inline image opens the shared lightbox, so a scholar
            // can inspect a figure without losing their place in the article.
            if (target.tagName !== "IMG") return;
            const src = target.getAttribute("src");
            if (!src) return;
            const index = imageUrls.indexOf(src);
            if (index === -1) return;
            e.preventDefault();
            setLightboxIndex(index);
          }}
        />
        {lightboxIndex !== null && (
          <ImageLightbox
            images={imageUrls}
            index={lightboxIndex}
            onClose={() => setLightboxIndex(null)}
            onNavigate={(idx) => setLightboxIndex(idx)}
          />
        )}
      </>
    );
  }

  return (
    <div className={baseClass}>
      {segments.map((seg, idx) =>
        seg.kind === "table" ? (
          <table key={`tbl-${idx}`}>
            <thead>
              <tr>
                {seg.headers.map((header, hIdx) => (
                  <TableCell key={hIdx} cell={header} header />
                ))}
              </tr>
            </thead>
            <tbody>
              {seg.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {seg.headers.map((_, cIdx) => (
                    <TableCell key={cIdx} cell={row[cIdx] ?? ""} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ReactMarkdown
            key={`md-${idx}`}
            remarkPlugins={[
              remarkMath,
              ...(preserveLineBreaks ? [remarkBreaks] : []),
            ]}
            rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
          >
            {seg.content}
          </ReactMarkdown>
        ),
      )}
    </div>
  );
}
