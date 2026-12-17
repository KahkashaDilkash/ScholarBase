"use client";

import type { ReviewDecision } from "@prisma/client";
import { useActionState } from "react";

import {
  submitReviewReportAction,
  type ReviewActionResult,
} from "@/app/actions/reviews";
import { ActionResultMessage } from "@/components/workspace/ActionResultMessage";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { SubmitBtn } from "@/components/ui/SubmitBtn";
import { useFormDraft, useResetDraftOnSuccess } from "@/hooks/useFormDraft";
import { runResilientFormAction } from "@/lib/server-action-error";
import {
  MAX_REVIEW_COMMENTS,
  MAX_REVIEW_SCORE,
  MIN_REVIEW_SCORE,
} from "@/lib/publishing/constants";

const EMPTY: ReviewActionResult = { success: false, message: "" };

const DECISION_OPTIONS: { value: ReviewDecision; label: string }[] = [
  { value: "ACCEPT", label: "Accept as is" },
  { value: "MINOR_REVISION", label: "Minor revision" },
  { value: "MAJOR_REVISION", label: "Major revision" },
  { value: "REJECT", label: "Reject" },
];

type ReviewDraft = { score: string; decision: string; comments: string };

/**
 * The reviewer's report form.
 *
 * Two fields carry the recommendation (a 1–10 score and an outcome) and one
 * carries the reasoning, because the editor needs a number to compare reports
 * and prose to write the decision letter from. The report is anonymous to the
 * author: the timeline records that a report landed, never who wrote it.
 */
export function ReviewReportForm({
  manuscriptId,
  initial,
}: {
  manuscriptId: string;
  initial?: {
    score: number | null;
    decision: ReviewDecision | null;
    comments: string;
    isCompleted: boolean;
  };
}) {
  const [state, formAction] = useActionState(
    (prev: ReviewActionResult, formData: FormData) =>
      runResilientFormAction(
        () => submitReviewReportAction(prev, formData),
        {
          stale:
            "The app updated while this tab was open. Your draft is saved locally — reload the page and click submit again.",
          fallback:
            "Could not submit your report right now. Your draft is saved locally — please try again.",
        },
      ),
    EMPTY,
  );
  // An already completed report is an edit: its values come from the database.
  // An in-progress one is a create, so typed text survives a rejected submit or
  // a remount until it is actually saved.
  const [draft, updateDraftField, resetDraft] = useFormDraft<ReviewDraft>(
    initial?.isCompleted ? null : `draft_review_report_${manuscriptId}`,
    {
      score: initial?.score ? String(initial.score) : "5",
      decision: initial?.decision ?? "MINOR_REVISION",
      comments: initial?.comments ?? "",
    },
  );
  useResetDraftOnSuccess(state, resetDraft);
  const { score, decision, comments } = draft;

  return (
    <form action={formAction} className="space-y-3">
      <input name="manuscriptId" type="hidden" value={manuscriptId} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor="review-score" tip="1 is fatally flawed, 10 is publishable as is. The editor compares this number across reports.">
            Score
          </FieldLabel>
          <input
            id="review-score"
            className="sb-input mt-1"
            max={MAX_REVIEW_SCORE}
            min={MIN_REVIEW_SCORE}
            name="score"
            onChange={(event) => updateDraftField("score", event.target.value)}
            required
            type="number"
            value={score}
          />
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
            {MIN_REVIEW_SCORE}–{MAX_REVIEW_SCORE}
          </span>
        </div>

        <div>
          <FieldLabel htmlFor="review-decision" tip="Your recommendation. The editor makes the final decision; a split set of reports is normal.">
            Recommendation
          </FieldLabel>
          <Select
            id="review-decision"
            className="sb-input mt-1"
            value={decision}
            onChange={(event) => updateDraftField("decision", event.target.value)}
            name="decision"
            required
          >
            {DECISION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <TextField
        as="textarea"
        id="review-comments"
        name="comments"
        label="Report"
        tip="Explain the recommendation: strengths, weaknesses, and what the authors must change. This is shared with the editor, not with the author directly."
        maxLength={MAX_REVIEW_COMMENTS}
        className="mt-1 min-h-40"
        onValueChange={(value) => updateDraftField("comments", value)}
        placeholder="Summarise the paper, its strengths, and the changes required."
        required
        value={comments}
      />

      <div className="flex flex-wrap items-center gap-3">
        <SubmitBtn className="sb-button-primary" loadingText="Submitting…">
          {initial?.isCompleted ? "Update report" : "Submit report"}
        </SubmitBtn>
        {initial?.isCompleted ? (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            You already reported on this round. Saving again replaces it.
          </span>
        ) : null}
      </div>

      <ActionResultMessage state={state} />
    </form>
  );
}
