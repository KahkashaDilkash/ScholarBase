"use client";

import { BookOpen, ChevronDown } from "lucide-react";

import { RichContent } from "@/components/content/RichContent";

/**
 * Collapsible shared passage / data-interpretation stimulus on list cards.
 *
 * Native `<details>`: collapsed by default (the card stays skimmable), open
 * state, keyboard support and the triangle marker come from the platform. The
 * body is only mounted in the DOM, not fetched, so this adds no query of its
 * own — the list loader already selects the question group.
 */
export function QuestionGroupDisclosure({
  title,
  stimulusText,
  imageUrl,
  imageAlt,
  normalizeExamContent = false,
}: {
  title?: string | null;
  stimulusText?: string | null;
  imageUrl?: string | null;
  imageAlt?: string | null;
  normalizeExamContent?: boolean;
}) {
  if (!stimulusText && !imageUrl) return null;

  return (
    <details className="group mb-3 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-2 text-xs dark:border-amber-800/60 dark:bg-amber-950/25">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-amber-900 [&::-webkit-details-marker]:hidden dark:text-amber-200">
        <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          {title || "Passage / data interpretation"}
        </span>
        {/* The native marker is hidden above; this is the explicit affordance
            that the passage can be expanded. */}
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="mt-2 space-y-2 border-t border-amber-200/60 pt-2 text-slate-800 dark:border-amber-800/40 dark:text-slate-200">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote user content; next/image adds no value with images unoptimized
          <img
            src={imageUrl}
            alt={imageAlt || "Passage or data interpretation figure"}
            loading="lazy"
            className="max-h-72 w-auto rounded-lg border border-amber-200/60 bg-white object-contain dark:border-amber-800/40"
          />
        ) : null}
        {stimulusText ? (
          <RichContent
            content={stimulusText}
            preserveLineBreaks
            normalizeExamContent={normalizeExamContent}
          />
        ) : null}
      </div>
    </details>
  );
}
