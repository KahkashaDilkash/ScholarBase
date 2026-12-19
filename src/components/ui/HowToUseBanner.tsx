"use client";

import { useState, type ReactNode } from "react";
import { BookOpen } from "lucide-react";

type HowToUseBannerProps = {
  children: ReactNode;
  guideHref?: string | null;
  guideLabel?: string;
  title?: string;
};

export function HowToUseBanner({
  children,
  guideHref,
  guideLabel = "Read the guide on our blog",
  title = "How to use",
}: HowToUseBannerProps) {
  const [isVisible, setIsVisible] = useState(true);
  const href = guideHref?.trim();

  // Hide automatically when no blog guide URL is configured.
  if (!isVisible || !href) return null;

  return (
    <div className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-800 sm:text-sm dark:text-sky-200">
      <p className="flex items-start gap-2">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <strong>{title}:</strong> {children}{" "}
          <a href={href} className="font-semibold underline underline-offset-2">{guideLabel}</a>.
        </span>
      </p>
      <button
        type="button"
        onClick={() => setIsVisible(false)}
        aria-label={"Dismiss " + title.toLowerCase() + " banner"}
        className="shrink-0 rounded-lg px-2 py-1 font-semibold text-sky-700 hover:bg-sky-500/15 dark:text-sky-300"
      >
        Dismiss
      </button>
    </div>
  );
}
