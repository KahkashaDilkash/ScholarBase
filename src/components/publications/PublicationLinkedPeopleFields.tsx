"use client";

import Link from "next/link";
import { useState } from "react";
import { BookPlus, Search, UserPlus, X } from "lucide-react";
import { searchJournalsForPicker } from "@/app/actions/journals";
import { searchScholarsForPicker } from "@/app/actions/scholars";
import { ScholarSuggestionDropdown } from "@/components/interactions/ScholarSuggestionDropdown";
import { ShareButton } from "@/components/interactions/ShareButton";
import { useJournalSearch } from "@/hooks/useJournalSearch";
import { useScholarSearch } from "@/hooks/useScholarSearch";
import { MIN_SEARCH_LENGTH } from "@/lib/search-guard";

type Scholar = Awaited<ReturnType<typeof searchScholarsForPicker>>[number];
type Journal = Awaited<ReturnType<typeof searchJournalsForPicker>>[number];

export function PublicationLinkedPeopleFields({
  authorNames,
  journal,
  onAuthorNamesChange,
  onJournalChange,
  authorIds,
  onAuthorIdsChange,
  journalId,
  onJournalIdChange,
  authorError,
}: {
  authorNames: string[];
  journal: string;
  onAuthorNamesChange: (value: string[]) => void;
  onJournalChange: (value: string) => void;
  authorIds: string[];
  onAuthorIdsChange: (value: string[]) => void;
  journalId: string;
  onJournalIdChange: (value: string) => void;
  authorError?: string | null;
}) {
  const [authorSearch, setAuthorSearch] = useState("");
  const [journalSearch, setJournalSearch] = useState("");
  // Both pickers share one debounced, cached typeahead primitive, so they
  // behave exactly like the message and mention pickers.
  const {
    results: authorResults,
    isSearching: authorSearching,
    isError: authorSearchError,
  } = useScholarSearch(authorSearch, 6);
  const {
    results: journalResults,
    isSearching: journalSearching,
    isError: journalSearchError,
  } = useJournalSearch(journalSearch, 6);
  const selectedAuthorIds = authorIds;
  const selectedJournalId = journalId;

  const selectAuthor = (scholar: Scholar) => {
    if (selectedAuthorIds.includes(scholar.id)) {
      setAuthorSearch("");
      return;
    }

    const name = scholar.name || `@${scholar.handle}`;
    onAuthorIdsChange([...selectedAuthorIds, scholar.id]);
    onAuthorNamesChange([...authorNames, name]);
    setAuthorSearch("");
  };

  const removeAuthor = (authorId: string) => {
    const index = selectedAuthorIds.indexOf(authorId);
    if (index === -1) return;
    onAuthorIdsChange(selectedAuthorIds.filter((_, i) => i !== index));
    onAuthorNamesChange(authorNames.filter((_, i) => i !== index));
  };

  const selectJournal = (item: Journal) => {
    onJournalIdChange(item.id);
    onJournalChange(item.title);
    setJournalSearch("");
  };

  return (
    <div className="space-y-6">
      <div>
        <label
          htmlFor="publication-authors"
          className="sb-label inline-flex items-center gap-1.5"
        >
          Authors *
        </label>
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
          Search ScholarBase for one or more scholars. Their profiles help
          connect this publication to the community.
        </p>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="publication-authors"
            className="sb-input pl-9"
            value={authorSearch}
            onChange={(event) => setAuthorSearch(event.target.value)}
            placeholder="Search ScholarBase"
            autoComplete="off"
            aria-label="Search ScholarBase authors"
            aria-invalid={authorError ? true : undefined}
            aria-describedby={
              authorError ? "publication-authors-error" : undefined
            }
          />
          <ScholarSuggestionDropdown
            suggestions={authorResults}
            loading={authorSearching}
            loadingMessage="Searching ScholarBase…"
            onSelect={selectAuthor}
            emptyMessage={
              authorSearchError
                ? "Scholar search is temporarily unavailable. Try again."
                : authorSearch.trim().length >= MIN_SEARCH_LENGTH
                  ? "No matching scholars. Invite them using the link below."
                  : undefined
            }
          />
        </div>
        <input
          type="hidden"
          name="authorIds"
          value={selectedAuthorIds.join(",")}
        />
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
          {selectedAuthorIds.length === 0
            ? "Selected: No authors selected"
            : "Selected authors:"}
        </p>
        {selectedAuthorIds.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-2" aria-label="Selected authors">
            {selectedAuthorIds.map((authorId, index) => {
              const name = authorNames[index] ?? "Scholar";
              return (
                <li key={authorId}>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {name}
                    <button
                      type="button"
                      onClick={() => removeAuthor(authorId)}
                      aria-label={`Remove ${name}`}
                      className="rounded-full p-0.5 text-slate-500 transition hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {authorError && (
          <p
            id="publication-authors-error"
            className="mt-2 text-sm text-red-600 dark:text-red-400"
            role="alert"
          >
            {authorError}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <ShareButton
            href="/"
            label="Invite the author on ScholarBase"
            title="Invite an author to ScholarBase"
            text="Invite this author to join ScholarBase — an academic community for scholars and researchers."
            icon={UserPlus}
            iconClassName="h-3.5 w-3.5"
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
          />
        </div>
      </div>

      <div>
        <label htmlFor="publication-journal" className="sb-label">
          Journal / Conference / Book
        </label>
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
          Link a journal already listed on ScholarBase. Books, conferences, and
          other outputs can be added without a journal link.
        </p>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="publication-journal"
            className="sb-input pl-9"
            value={journalSearch || journal}
            onChange={(event) => {
              onJournalIdChange("");
              setJournalSearch(event.target.value);
              onJournalChange("");
            }}
            placeholder="Search ScholarBase journals"
            autoComplete="off"
            aria-label="Search ScholarBase journals"
          />
          {journalSearch.trim().length >= MIN_SEARCH_LENGTH ? (
            <div className="absolute z-30 mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-950">
              {journalSearching ? (
                <p className="px-3 py-3 text-sm text-slate-500">
                  Searching ScholarBase…
                </p>
              ) : journalSearchError ? (
                <p className="px-3 py-3 text-sm text-red-600">
                  Journal search is temporarily unavailable. Try again.
                </p>
              ) : journalResults.length ? (
                journalResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectJournal(item)}
                    className="block w-full border-b border-slate-100 px-3 py-2 text-left text-sm transition last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900"
                  >
                    {item.title}
                  </button>
                ))
              ) : (
                <div className="px-3 py-3">
                  <p className="text-sm text-slate-500">
                    No matching journal in ScholarBase.
                  </p>
                  <Link
                    href="/journal-finder/add"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
                    prefetch={false}
                  >
                    <BookPlus className="h-3.5 w-3.5" /> Add this journal to
                    ScholarBase
                  </Link>
                </div>
              )}
            </div>
          ) : null}
        </div>
        <input type="hidden" name="journalId" value={selectedJournalId} />
        {journal && (
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
            Selected: {journal}
          </p>
        )}
        <Link
          href="/journal-finder/add"
          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
          prefetch={false}
        >
          <BookPlus className="h-3.5 w-3.5" /> Add this journal to ScholarBase
        </Link>
        {journal && (
          <button
            type="button"
            aria-label="Clear selected journal"
            onClick={() => {
              onJournalIdChange("");
              onJournalChange("");
            }}
            className="ml-3 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"
          >
            <X className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>
    </div>
  );
}
