"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { useDebouncedTerm } from "@/hooks/useDebouncedTerm";

import {
  assignReviewerAction,
  searchReviewerCandidatesAction,
  type ReviewActionResult,
  type ReviewerLookupCandidate,
} from "@/app/actions/reviews";
import { ActionResultMessage } from "@/components/workspace/ActionResultMessage";
import { TextField } from "@/components/ui/TextField";
import { SubmitBtn } from "@/components/ui/SubmitBtn";
import type { ReviewerCandidate } from "@/lib/publishing/reviewer-suggestions";

export type PriorRoundReviewer = {
  id: string;
  name: string | null;
  handle: string | null;
  email: string;
  lastRound: number;
};

const EMPTY: ReviewActionResult = { success: false, message: "" };
const MAX_EMAIL = 320;
const MIN_PICKER_QUERY = 3;

const UNAVAILABLE_REASON_LABELS: Record<
  NonNullable<ReviewerLookupCandidate["unavailableReason"]>,
  string
> = {
  "already-assigned": "Already assigned",
  "declined-this-round": "Declined this round",
  "conflict-declared": "Conflict declared",
};

/**
 * Attach a reviewer to this paper via scholar lookup or account email.
 *
 * Editors can search registered scholars by name, handle, or email prefix
 * (with email input fallback) and re-invite prior-round reviewers with one
 * click when a revision arrives.
 */
export function AssignReviewerPanel({
  manuscriptId,
  disabledReason,
  suggestions = [],
  priorRoundReviewers = [],
  currentRound = 0,
}: {
  manuscriptId: string;
  disabledReason?: string;
  suggestions?: ReviewerCandidate[];
  priorRoundReviewers?: PriorRoundReviewer[];
  currentRound?: number;
}) {
  const [state, formAction] = useActionState(assignReviewerAction, EMPTY);
  const [email, setEmail] = useState("");
  const selectedEmailRef = useRef("");
  const [matches, setMatches] = useState<ReviewerLookupCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const { appliedQuery } = useDebouncedTerm(email, {
    minLength: MIN_PICKER_QUERY,
  });
  // A term containing a space is an email, not a scholar-name query.
  const searchTerm = email.trim().includes(" ") ? "" : appliedQuery;

  const pickCandidate = (candidateEmail: string) => {
    selectedEmailRef.current = candidateEmail;
    setEmail(candidateEmail);
    setMatches([]);
    setSearching(false);
  };

  useEffect(() => {
    if (state.success) {
      setEmail("");
      selectedEmailRef.current = "";
      setMatches([]);
    }
  }, [state]);

  useEffect(() => {
    if (!searchTerm) {
      setMatches([]);
      setSearching(false);
      return;
    }
    // Selecting a scholar or prior reviewer fills the exact email; don't
    // immediately re-open the lookup popover for that chosen email.
    if (
      (selectedEmailRef.current &&
        selectedEmailRef.current.toLowerCase() === searchTerm.toLowerCase()) ||
      matches.some(
        (candidate) => candidate.email.toLowerCase() === searchTerm.toLowerCase(),
      )
    ) {
      return;
    }

    let cancelled = false;
    setSearching(true);
    searchReviewerCandidatesAction(searchTerm, manuscriptId)
      .then((results) => {
        if (!cancelled) setMatches(results);
      })
      .catch(() => {
        if (!cancelled) setMatches([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });

    return () => {
      cancelled = true;
    };
    // Intentionally omits `matches` so selecting or receiving results does not re-trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, manuscriptId]);

  if (disabledReason) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {disabledReason}
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input name="manuscriptId" type="hidden" value={manuscriptId} />

      <div className="relative">
        <TextField
          id="assign-reviewer-email"
          name="reviewerEmail"
          label="Reviewer scholar or email"
          tip="Type at least 3 characters to search registered scholars by name, handle, or email, or paste an exact ScholarBase email."
          maxLength={MAX_EMAIL}
          className="mt-1"
          autoComplete="off"
          inputMode="email"
          onValueChange={(value) => {
            if (
              selectedEmailRef.current &&
              value.toLowerCase() !== selectedEmailRef.current.toLowerCase()
            ) {
              selectedEmailRef.current = "";
            }
            setEmail(value);
          }}
          placeholder="Search name, @handle, or reviewer@university.edu"
          required
          type="text"
          value={email}
        />

        {searching || matches.length > 0 ? (
          <div className="mt-1.5 rounded-xl border border-(--card-border) bg-(--card-bg) p-2 shadow-sm">
            {searching ? (
              <p className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                Searching scholars…
              </p>
            ) : (
              <ul className="space-y-1" role="listbox" aria-label="Matching scholars">
                {matches.map((candidate) => (
                  <li key={candidate.id}>
                    {candidate.unavailableReason ? (
                      <div className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs opacity-70">
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {candidate.name ?? candidate.handle ?? candidate.email}
                          </span>
                          {candidate.handle ? (
                            <span className="ml-1 text-slate-500 dark:text-slate-400">
                              @{candidate.handle}
                            </span>
                          ) : null}
                          <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {candidate.email}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full border border-(--card-border) px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {UNAVAILABLE_REASON_LABELS[candidate.unavailableReason]}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => pickCandidate(candidate.email)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {candidate.name ?? candidate.handle ?? candidate.email}
                          </span>
                          {candidate.handle ? (
                            <span className="ml-1 text-slate-500 dark:text-slate-400">
                              @{candidate.handle}
                            </span>
                          ) : null}
                          <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {candidate.email}
                          </span>
                        </span>
                        <span className="shrink-0 font-medium text-blue-700 dark:text-blue-300">
                          Select
                        </span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>Due in</span>
          <input
            aria-label="Review deadline in days"
            className="sb-input w-20 py-1.5 text-xs"
            defaultValue={14}
            max={90}
            min={3}
            name="dueDays"
            type="number"
          />
          <span>days</span>
        </label>
        <SubmitBtn className="sb-button-primary" loadingText="Assigning…">
          Assign reviewer
        </SubmitBtn>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          The paper moves to peer review on the first assignment.
        </span>
      </div>

      {priorRoundReviewers.length > 0 ? (
        <div className="rounded-xl border border-(--card-border) p-3">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Re-invite from earlier round{currentRound > 0 ? ` for round ${currentRound}` : ""}
          </p>
          <ul className="mt-2 space-y-1.5">
            {priorRoundReviewers.map((reviewer) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2"
                key={reviewer.id}
              >
                <span className="min-w-0 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {reviewer.name ?? reviewer.email}
                  </span>
                  {reviewer.handle ? ` (@${reviewer.handle})` : ""}
                  {` · reviewed ${reviewer.lastRound === 0 ? "initial" : `round ${reviewer.lastRound}`}`}
                </span>
                <button
                  className="text-xs font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                  onClick={() => pickCandidate(reviewer.email)}
                  type="button"
                >
                  {currentRound > 0 ? `Select for round ${currentRound}` : "Use"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="rounded-xl border border-(--card-border) p-3">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            From stated research interests
          </p>
          <ul className="mt-2 space-y-1.5">
            {suggestions.map((suggestion) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2"
                key={suggestion.id}
              >
                <span className="min-w-0 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {suggestion.name ?? suggestion.email}
                  </span>
                  {` · matches ${suggestion.matched.join(", ")}`}
                </span>
                <button
                  className="text-xs font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                  onClick={() => pickCandidate(suggestion.email)}
                  type="button"
                >
                  Use
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ActionResultMessage state={state} />
    </form>
  );
}
