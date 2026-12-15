"use client";

import { Fragment, useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

/**
 * Inline LaTeX for plain-text fields (option labels, short snippets).
 *
 * Rich bodies go through `RichContent` and its remark/rehype math pipeline;
 * this is for strings that are not Markdown at all but still carry `$...$` or
 * `$$...$$` from the exam importer. KaTeX escapes its input and runs with
 * `trust: false`, so the rendered HTML is safe to inject.
 */
const MATH_SEGMENT = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;

export function MathText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const parts = useMemo(() => text.split(MATH_SEGMENT), [text]);

  return (
    <span className={className}>
      {parts.map((part, index) => {
        if (!part) return null;

        const isBlock = part.startsWith("$$") && part.endsWith("$$");
        const isInline =
          !isBlock &&
          part.startsWith("$") &&
          part.endsWith("$") &&
          part.length > 2;

        if (!isBlock && !isInline) {
          return <Fragment key={index}>{part}</Fragment>;
        }

        return (
          <span
            key={index}
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(
                isBlock ? part.slice(2, -2) : part.slice(1, -1),
                {
                  displayMode: isBlock,
                  throwOnError: false,
                  strict: false,
                },
              ),
            }}
          />
        );
      })}
    </span>
  );
}
