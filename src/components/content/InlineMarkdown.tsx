"use client";

import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";

/**
 * One-line markdown + LaTeX for places that cannot host block content:
 * table cells and related-content titles. Paragraphs are mapped to spans so
 * the result is valid phrasing content inside `<td>`, `<th>` and anchors.
 */
export function InlineMarkdown({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  return (
    <span className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{ p: "span" }}
      >
        {content}
      </ReactMarkdown>
    </span>
  );
}
