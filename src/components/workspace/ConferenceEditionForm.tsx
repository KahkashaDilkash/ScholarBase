"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { createConferenceEditionAction, type VenueActionResult } from "@/app/actions/publishing";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { ContentImageUploadField } from "@/components/upload/ContentImageUploadField";
import { TextField } from "@/components/ui/TextField";
import { useFormDraft, useResetDraftOnSuccess } from "@/hooks/useFormDraft";

const EMPTY: VenueActionResult = { success: false, message: "" };

type EditionDraft = {
  year: string;
  term: string;
  slug: string;
  label: string;
  volume: string;
  isbn: string;
  startsAt: string;
  endsAt: string;
  location: string;
  timezone: string;
  websiteUrl: string;
  proceedingsDoi: string;
  coverImageUrl: string;
  cfpOpenAt: string;
  submissionDeadline: string;
  notificationAt: string;
  cameraReadyAt: string;
  maxSubmissionsPerAuthor: string;
};

const EMPTY_DRAFT: EditionDraft = {
  year: "",
  term: "",
  slug: "",
  label: "",
  volume: "",
  isbn: "",
  startsAt: "",
  endsAt: "",
  location: "",
  timezone: "",
  websiteUrl: "",
  proceedingsDoi: "",
  coverImageUrl: "",
  cfpOpenAt: "",
  submissionDeadline: "",
  notificationAt: "",
  cameraReadyAt: "",
  maxSubmissionsPerAuthor: "",
};

function Submit() {
  const { pending } = useFormStatus();
  return <button className="sb-button-primary" disabled={pending} type="submit">{pending ? "Creating…" : "Create edition"}</button>;
}

export function ConferenceEditionForm({ venueId }: { venueId: string }) {
  const [state, action] = useActionState(createConferenceEditionAction, EMPTY);
  // A rejected create (bad DOI, duplicate year/term, …) must not discard
  // everything the editor typed.
  const [draft, updateDraftField, resetDraft] = useFormDraft<EditionDraft>(
    `draft_conference_edition_${venueId}`,
    EMPTY_DRAFT,
  );
  useResetDraftOnSuccess(state, resetDraft);

  const text = (key: keyof EditionDraft) => ({
    value: draft[key],
    onValueChange: (value: string) => updateDraftField(key, value),
  });
  const input = (key: keyof EditionDraft) => ({
    value: draft[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      updateDraftField(key, event.target.value),
  });

  return (
    <form action={action} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
      <input type="hidden" name="venueId" value={venueId} />
      <div className="sm:col-span-2 border-b border-(--card-border) pb-1"><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Edition identity</h3><p className="mt-1 text-xs text-slate-500">Define the occurrence and its permanent citation key.</p></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-year`} tip="The calendar year of this actual conference occurrence.">Year</FieldLabel><input required id={`${venueId}-edition-year`} name="year" type="number" min="2000" max="2200" className="sb-input" placeholder="2027" {...input("year")} /></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-term`} optional tip="Leave blank for annual or biennial editions; use H1/H2 or Q1-Q4 for multiple events in a year.">Term</FieldLabel><Select id={`${venueId}-edition-term`} name="term" className="sb-input" {...input("term")}><option value="">Annual / biennial</option><option value="h1">H1</option><option value="h2">H2</option><option value="q1">Q1</option><option value="q2">Q2</option><option value="q3">Q3</option><option value="q4">Q4</option></Select></div>
      <TextField id={`${venueId}-edition-slug`} name="slug" label="Edition key" tip="Stable URL key, for example 2027, 2027-h1, or 2027-q3." maxLength={64} className="sb-input" placeholder="2027-q1" required {...text("slug")} />
      <TextField id={`${venueId}-edition-label`} name="label" label="Display label" tip="The public title shown on the edition page and in citations." maxLength={120} className="sb-input" placeholder="ScholarBase Conference 2027 — Q1" required {...text("label")} />
      <div className="sm:col-span-2 border-b border-(--card-border) pb-1 pt-2"><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Proceedings</h3><p className="mt-1 text-xs text-slate-500">Add the volume identifiers used by published conference papers.</p></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-volume`} optional tip="The one proceedings volume owned by this edition. It is copied to papers when they are published.">Proceedings volume</FieldLabel><input id={`${venueId}-edition-volume`} name="volume" type="number" min="1" className="sb-input" placeholder="1" {...input("volume")} /></div>
      <TextField id={`${venueId}-edition-isbn`} name="isbn" label="ISBN-13" optional tip="The ISBN assigned to this collected proceedings volume." maxLength={17} className="sb-input" placeholder="978-…" {...text("isbn")} />
      <div className="sm:col-span-2 border-b border-(--card-border) pb-1 pt-2"><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Event logistics</h3><p className="mt-1 text-xs text-slate-500">Help attendees and authors find the event and its official site.</p></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-start`} optional tip="The first day of the conference edition.">Event starts</FieldLabel><input id={`${venueId}-edition-start`} name="startsAt" type="date" className="sb-input" {...input("startsAt")} /></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-end`} optional tip="The final day of the conference edition.">Event ends</FieldLabel><input id={`${venueId}-edition-end`} name="endsAt" type="date" className="sb-input" {...input("endsAt")} /></div>
      <TextField id={`${venueId}-edition-location`} name="location" label="Location" optional tip="Where the event takes place, or state Online." maxLength={160} className="sb-input" placeholder="Online / New Delhi" {...text("location")} />
      <TextField id={`${venueId}-edition-timezone`} name="timezone" label="Timezone" optional tip="The IANA timezone used for event dates and times, such as Asia/Kolkata." maxLength={64} className="sb-input" placeholder="Asia/Kolkata" {...text("timezone")} />
      <TextField id={`${venueId}-edition-website`} name="websiteUrl" label="Event website" optional tip="The official public website for this conference edition." maxLength={512} type="url" className="sb-input" placeholder="https://…" {...text("websiteUrl")} />
      <TextField id={`${venueId}-edition-doi`} name="proceedingsDoi" label="Proceedings DOI" optional tip="The DOI prefix or identifier for these proceedings, if assigned." maxLength={256} className="sb-input" placeholder="10.xxxx/…" {...text("proceedingsDoi")} />
      <div className="sm:col-span-2"><FieldLabel optional tip="The cover shown on the public conference edition page.">Edition cover image</FieldLabel><ContentImageUploadField kind="conference-cover" value={draft.coverImageUrl} onChange={(value) => updateDraftField("coverImageUrl", value)} buttonLabel="Upload edition cover" /><input type="hidden" name="coverImageUrl" value={draft.coverImageUrl} /></div>
      <div className="sm:col-span-2 border-b border-(--card-border) pb-1 pt-2"><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Editorial schedule</h3><p className="mt-1 text-xs text-slate-500">Keep CFP, notification, and camera-ready milestones visible to the editorial team.</p></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-cfp`} optional tip="The date submissions open for this edition.">CFP opens</FieldLabel><input id={`${venueId}-edition-cfp`} name="cfpOpenAt" type="date" className="sb-input" {...input("cfpOpenAt")} /></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-cap`} optional tip="Maximum non-withdrawn submissions one author may have in this edition. Leave blank for unlimited.">Max papers per author</FieldLabel><input id={`${venueId}-edition-cap`} name="maxSubmissionsPerAuthor" type="number" min="1" max="50" placeholder="Unlimited" className="sb-input" {...input("maxSubmissionsPerAuthor")} /></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-deadline`} optional tip="The final date authors can submit to this edition.">Submission deadline</FieldLabel><input id={`${venueId}-edition-deadline`} name="submissionDeadline" type="date" className="sb-input" {...input("submissionDeadline")} /></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-notification`} optional tip="The expected date authors receive an editorial decision.">Notification date</FieldLabel><input id={`${venueId}-edition-notification`} name="notificationAt" type="date" className="sb-input" {...input("notificationAt")} /></div>
      <div><FieldLabel htmlFor={`${venueId}-edition-camera-ready`} optional tip="The final date accepted authors can upload production files.">Camera-ready deadline</FieldLabel><input id={`${venueId}-edition-camera-ready`} name="cameraReadyAt" type="date" className="sb-input" {...input("cameraReadyAt")} /></div>
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3"><Submit />{state.message ? <p role={state.success ? "status" : "alert"} className="text-sm text-slate-600 dark:text-slate-300">{state.message}</p> : null}</div>
    </form>
  );
}
