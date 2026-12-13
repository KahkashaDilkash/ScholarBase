"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { searchScholarsForPicker } from "@/app/actions/scholars";
import { useScholarSearch } from "@/hooks/useScholarSearch";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { ScholarSuggestionDropdown } from "@/components/interactions/ScholarSuggestionDropdown";
import { isEnterCommit } from "@/lib/keyboard";

export type MentionUser = { id: string; handle: string | null };

type ScholarSuggestion = Awaited<ReturnType<typeof searchScholarsForPicker>>[number];

export function MentionComposer({
  name,
  value,
  onChange,
  placeholder,
  mentionedUsers,
  onMentionedUsersChange,
  label,
  tooltip,
  maxLength = 256,
  required = true,
  rows = 2,
  showPreview = true,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  mentionedUsers: MentionUser[];
  onMentionedUsersChange: (users: MentionUser[]) => void;
  label?: string;
  tooltip?: string;
  maxLength?: number;
  required?: boolean;
  rows?: number;
  showPreview?: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState(0);

  // The trailing `@term` is what the typeahead searches. `useScholarSearch`
  // owns the debounce, the shared minimum length, and stale-response handling,
  // so this component cannot drift from the message recipient picker.
  const term = value.match(/(?:^|\s)@([a-z0-9_]{1,})$/i)?.[1] ?? "";
  const { results: suggestions, isSearching } = useScholarSearch(term, 5);
  // Escape dismisses the current term's dropdown; typing again reopens it.
  const [dismissedTerm, setDismissedTerm] = useState<string | null>(null);
  const visibleSuggestions = dismissedTerm === term ? [] : suggestions;

  // Keep the keyboard cursor inside the current list when the term changes.
  useEffect(() => {
    setActiveIndex((current) =>
      current < visibleSuggestions.length ? current : 0,
    );
  }, [visibleSuggestions.length]);

  const insertSuggestion = (user: ScholarSuggestion) => {
    const trimmed = value.replace(
      /(?:^|\s)@([a-z0-9_]{1,})$/i,
      ` @${user.handle || user.name || "scholar"} `,
    );
    onChange(trimmed.replace(/^ /, ""));
    setActiveIndex(0);
    if (!mentionedUsers.find((u) => u.id === user.id)) {
      onMentionedUsersChange([
        ...mentionedUsers,
        { id: user.id, handle: user.handle ?? null },
      ]);
    }
  };

  return (
    <div className="relative min-w-0">
      {label && (
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
            {label}
          </span>
          {tooltip && <InfoTooltip message={tooltip} />}
        </div>
      )}
      <textarea
        name={name}
        value={value}
        placeholder={placeholder}
        required={required}
        rows={rows}
        maxLength={maxLength}
        aria-multiline="true"
        className="w-full wrap-break-word resize-y rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800 outline-none transition focus:bg-white focus:ring-2 focus:ring-blue-600 md:p-4 md:text-base dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-100"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (!visibleSuggestions.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((current) => (current + 1) % visibleSuggestions.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex(
              (current) =>
                (current - 1 + visibleSuggestions.length) %
                visibleSuggestions.length,
            );
          } else if (isEnterCommit(e)) {
            const selected = visibleSuggestions[activeIndex];
            if (!selected) return;
            e.preventDefault();
            insertSuggestion(selected);
          } else if (e.key === "Escape") {
            setDismissedTerm(term);
          }
        }}
      />
      <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        {value.length}/{maxLength} characters
      </div>
      <ScholarSuggestionDropdown
        suggestions={visibleSuggestions}
        activeIndex={activeIndex}
        loading={isSearching && visibleSuggestions.length === 0}
        onSelect={insertSuggestion}
      />
      {/* Preview only once there is something to preview: falling back to the
          placeholder rendered a second, non-editable copy of the input box. */}
      {showPreview && value.trim().length > 0 && (
        <div className="mt-2 wrap-anywhere whitespace-pre-wrap rounded-xl border border-dashed border-slate-200 bg-white/70 p-3 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
          {renderMentionContent(value, mentionedUsers)}
        </div>
      )}
    </div>
  );
}

export function renderMentionContent(content: string, mentions: unknown, options?: { onMentionClick?: (e: React.MouseEvent) => void; renderAsLink?: boolean }) {
  const typedMentions = Array.isArray(mentions)
    ? (mentions as MentionUser[])
    : null;
  const parts = content.split(/(@[a-z0-9_]+)/gi);
  const renderAsLink = options?.renderAsLink ?? true;

  if (!typedMentions || typedMentions.length === 0) {
    return parts.map((part, index) => <span key={index}>{part}</span>);
  }

  const mentionMap = new Map(
    typedMentions.filter((m) => m.handle).map((m) => [m.handle!, m.id]),
  );

  return parts.map((part, index) => {
    if (part.startsWith("@")) {
      const handle = part.substring(1);
      const mentionId = mentionMap.get(handle);
      if (mentionId) {
        if (!renderAsLink) {
          return (
            <span
              key={index}
              role="link"
              tabIndex={0}
              data-mention-id={mentionId}
              onClick={options?.onMentionClick}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && options?.onMentionClick) {
                  e.preventDefault();
                  options.onMentionClick(e as unknown as React.MouseEvent);
                }
              }}
              className="cursor-pointer font-semibold text-blue-600 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
            >
              {part}
            </span>
          );
        }
        return (
          <Link
            key={index}
            href={`/scholars/${mentionId}`}
            prefetch={false}
            onClick={options?.onMentionClick}
            className="font-semibold text-blue-600 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
          >
            {part}
          </Link>
        );
      }
    }
    return <span key={index}>{part}</span>;
  });
}
