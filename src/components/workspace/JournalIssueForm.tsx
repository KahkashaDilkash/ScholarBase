"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

import { createJournalIssueAction, updateJournalIssueAction, type VenueActionResult } from "@/app/actions/publishing";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { Editor } from "@/components/ui/Editor";
import { ContentImageUploadField } from "@/components/upload/ContentImageUploadField";
import { TextField } from "@/components/ui/TextField";
import { useFormDraft, useResetDraftOnSuccess } from "@/hooks/useFormDraft";

const EMPTY: VenueActionResult = { success: false, message: "" };
const STATUSES = ["DRAFT", "OPEN", "LOCKED", "PUBLISHED", "ARCHIVED"] as const;

type IssueDraft = {
  volume: string;
  number: string;
  title: string;
  description: string;
  publicationDate: string;
  guestEditors: string;
  cfpOpenAt: string;
  submissionDeadline: string;
  doi: string;
  coverImageUrl: string;
};

const EMPTY_ISSUE_DRAFT: IssueDraft = {
  volume: "",
  number: "",
  title: "",
  description: "",
  publicationDate: "",
  guestEditors: "",
  cfpOpenAt: "",
  submissionDeadline: "",
  doi: "",
  coverImageUrl: "",
};

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return <button className="sb-button-primary" disabled={pending} type="submit">{pending ? "Saving…" : children}</button>;
}

export function JournalIssueForm({ venueId }: { venueId: string }) {
  const [state, action] = useActionState(createJournalIssueAction, EMPTY);
  const [draft, updateDraftField, resetDraft] = useFormDraft<IssueDraft>(
    `draft_journal_issue_${venueId}`,
    EMPTY_ISSUE_DRAFT,
  );
  useResetDraftOnSuccess(state, resetDraft);

  return <form action={action} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
    <input type="hidden" name="venueId" value={venueId} />
    <div><label className="sb-label inline-flex items-center gap-1.5" htmlFor={`${venueId}-issue-volume`}>Volume <InfoTooltip message="Annual journal volume. It normally increments once per publication year." /></label><input required id={`${venueId}-issue-volume`} name="volume" type="number" min="1" className="sb-input" placeholder="1" value={draft.volume} onChange={(event) => updateDraftField("volume", event.target.value)} /></div>
    <div><label className="sb-label inline-flex items-center gap-1.5" htmlFor={`${venueId}-issue-number`}>Issue number <InfoTooltip message="The issue number within the volume, for example 1 through 4 for a quarterly journal." /></label><input required id={`${venueId}-issue-number`} name="number" type="number" min="1" className="sb-input" placeholder="1" value={draft.number} onChange={(event) => updateDraftField("number", event.target.value)} /></div>
    <div className="sm:col-span-2"><TextField id={`${venueId}-issue-title`} name="title" label="Issue title" optional tip="Optional theme or special issue title shown in the archive." maxLength={160} className="sb-input" placeholder="Special issue on…" value={draft.title} onValueChange={(value) => updateDraftField("title", value)} /></div>
    <div className="sm:col-span-2"><FieldLabel htmlFor={`${venueId}-issue-description`} optional tip="A short editorial description explaining the issue theme and scope.">Issue description</FieldLabel><Editor value={draft.description} onChange={(value) => updateDraftField("description", value)} maxLength={4000} /><input type="hidden" name="description" value={draft.description} /></div>
    <div><FieldLabel htmlFor={`${venueId}-issue-publication-date`} optional tip="The date the issue is formally released to readers.">Publication date</FieldLabel><input id={`${venueId}-issue-publication-date`} name="publicationDate" type="date" className="sb-input" value={draft.publicationDate} onChange={(event) => updateDraftField("publicationDate", event.target.value)} /></div>
    <TextField id={`${venueId}-issue-doi`} name="doi" label="Issue DOI" optional tip="The DOI for the complete issue, if assigned by a DOI agency." maxLength={256} className="sb-input" placeholder="10.xxxx/…" value={draft.doi} onValueChange={(value) => updateDraftField("doi", value)} />
    <div className="sm:col-span-2"><TextField id={`${venueId}-issue-guests`} name="guestEditors" label="Guest editors (special issue)" optional tip="Comma-separated guest editor names for special issues or themed collections." maxLength={240} className="sb-input" placeholder="Prof. A. Sharma, Dr. B. Rao" value={draft.guestEditors} onValueChange={(value) => updateDraftField("guestEditors", value)} /></div>
    <div><FieldLabel htmlFor={`${venueId}-issue-cfp-open`} optional tip="Optional special issue submission opening date.">Special issue opens</FieldLabel><input id={`${venueId}-issue-cfp-open`} name="cfpOpenAt" type="date" className="sb-input" value={draft.cfpOpenAt} onChange={(event) => updateDraftField("cfpOpenAt", event.target.value)} /></div>
    <div><FieldLabel htmlFor={`${venueId}-issue-cfp-close`} optional tip="Optional special issue submission deadline.">Submission deadline</FieldLabel><input id={`${venueId}-issue-cfp-close`} name="submissionDeadline" type="date" className="sb-input" value={draft.submissionDeadline} onChange={(event) => updateDraftField("submissionDeadline", event.target.value)} /></div>
    <div className="sm:col-span-2"><FieldLabel optional tip="The cover shown in the public issue archive.">Cover image</FieldLabel><ContentImageUploadField kind="journal-cover" value={draft.coverImageUrl} onChange={(value) => updateDraftField("coverImageUrl", value)} buttonLabel="Upload cover image" /><input type="hidden" name="coverImageUrl" value={draft.coverImageUrl} /></div>
    <div className="sm:col-span-2 flex flex-wrap items-center gap-3"><Submit>Create issue</Submit>{state.message ? <p role={state.success ? "status" : "alert"} className="text-sm text-slate-600 dark:text-slate-300">{state.message}</p> : null}</div>
  </form>;
}

export function JournalIssueStatusForm({ issueId, status, isPublished, title = null, description = null, publicationDate = null, guestEditors = null, cfpOpenAt = null, submissionDeadline = null, coverImageUrl = null, doi = null }: { issueId: string; status: string; isPublished: boolean; title?: string | null; description?: string | null; publicationDate?: Date | string | null; guestEditors?: string | null; cfpOpenAt?: Date | string | null; submissionDeadline?: Date | string | null; coverImageUrl?: string | null; doi?: string | null }) {
  const [state, action] = useActionState(updateJournalIssueAction, EMPTY);
  const [descriptionValue, setDescriptionValue] = useState(description ?? "");
  const [coverValue, setCoverValue] = useState(coverImageUrl ?? "");
  // Keep the hidden input in sync with the promoted URL the action returns;
  // otherwise the next save re-submits a draft path that has already been moved.
  useEffect(() => {
    if (state.success && state.coverImageUrl !== undefined) {
      setCoverValue(state.coverImageUrl ?? "");
    }
  }, [state.success, state.coverImageUrl]);
  const toYmd = (value: Date | string | null) => value ? (value instanceof Date ? value.toISOString() : value).slice(0, 10) : "";
  const date = toYmd(publicationDate);
  const openYmd = toYmd(cfpOpenAt);
  const deadlineYmd = toYmd(submissionDeadline);
  return <form action={action} className="space-y-3"><input type="hidden" name="issueId" value={issueId} /><div className="flex flex-wrap items-center gap-2"><Select name="status" defaultValue={status} className="sb-input w-auto py-1.5 text-sm">{STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}</Select><label className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" name="isPublished" value="true" defaultChecked={isPublished} /> Public</label></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><TextField id={`${issueId}-title`} name="title" label="Issue title" optional tip="Optional theme or special issue title shown in the archive." maxLength={160} defaultValue={title ?? ""} className="sb-input text-sm" placeholder="Issue title" /><div><FieldLabel htmlFor={`${issueId}-publication-date`} optional tip="The date the issue is formally released to readers.">Publication date</FieldLabel><input id={`${issueId}-publication-date`} name="publicationDate" type="date" defaultValue={date} className="sb-input" /></div><TextField id={`${issueId}-doi`} name="doi" label="Issue DOI" optional tip="The DOI for the complete issue, if assigned by a DOI agency." maxLength={256} defaultValue={doi ?? ""} className="sb-input text-sm" placeholder="Issue DOI" /><TextField id={`${issueId}-guests`} name="guestEditors" label="Guest editors (special issue)" optional tip="Comma-separated guest editor names for special issues." maxLength={240} defaultValue={guestEditors ?? ""} className="sb-input text-sm" placeholder="Guest editors" /><div><FieldLabel htmlFor={`${issueId}-cfp-open`} optional tip="Optional special issue open date.">Special issue opens</FieldLabel><input id={`${issueId}-cfp-open`} name="cfpOpenAt" type="date" defaultValue={openYmd} className="sb-input" /></div><div><FieldLabel htmlFor={`${issueId}-cfp-close`} optional tip="Optional special issue deadline.">Submission deadline</FieldLabel><input id={`${issueId}-cfp-close`} name="submissionDeadline" type="date" defaultValue={deadlineYmd} className="sb-input" /></div><div className="sm:col-span-2"><ContentImageUploadField kind="journal-cover" value={coverValue} onChange={setCoverValue} buttonLabel="Upload cover image" /><input type="hidden" name="coverImageUrl" value={coverValue} /></div><div className="sm:col-span-2"><FieldLabel optional tip="A short editorial description explaining the issue theme and scope.">Issue description</FieldLabel><Editor value={descriptionValue} onChange={setDescriptionValue} maxLength={4000} /><input type="hidden" name="description" value={descriptionValue} /></div></div><div className="flex flex-wrap items-center gap-2"><Submit>Save</Submit>{state.message ? <span className="text-xs text-slate-500">{state.message}</span> : null}</div></form>;
}
