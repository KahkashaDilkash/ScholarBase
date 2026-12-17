"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { createConferenceProgramItemAction, type VenueActionResult } from "@/app/actions/publishing";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { useFormDraft, useResetDraftOnSuccess } from "@/hooks/useFormDraft";

const EMPTY: VenueActionResult = { success: false, message: "" };

type ProgramDraft = {
  type: string;
  title: string;
  speakers: string;
  track: string;
  room: string;
  startsAt: string;
  endsAt: string;
  externalUrl: string;
  description: string;
};

const EMPTY_DRAFT: ProgramDraft = {
  type: "PAPER",
  title: "",
  speakers: "",
  track: "",
  room: "",
  startsAt: "",
  endsAt: "",
  externalUrl: "",
  description: "",
};

function Submit() {
  const { pending } = useFormStatus();
  return <button className="sb-button-primary px-3 py-2 text-sm" disabled={pending} type="submit">{pending ? "Adding…" : "Add program item"}</button>;
}

export function ConferenceProgramForm({ editionId }: { editionId: string }) {
  const [state, action] = useActionState(createConferenceProgramItemAction, EMPTY);
  const [draft, updateDraftField, resetDraft] = useFormDraft<ProgramDraft>(
    `draft_conference_program_${editionId}`,
    EMPTY_DRAFT,
  );
  useResetDraftOnSuccess(state, resetDraft);

  const text = (key: keyof ProgramDraft) => ({
    value: draft[key],
    onValueChange: (value: string) => updateDraftField(key, value),
  });
  const input = (key: keyof ProgramDraft) => ({
    value: draft[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      updateDraftField(key, event.target.value),
  });

  return <form action={action} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
    <input type="hidden" name="editionId" value={editionId} />
    <div><label className="sb-label inline-flex items-center gap-1.5" htmlFor={`${editionId}-program-type`}>Type <InfoTooltip message="Use Paper or Poster for accepted submissions; use Keynote, Workshop, or Break for event sessions." /></label><Select id={`${editionId}-program-type`} name="type" className="sb-input" {...input("type")}><option value="KEYNOTE">Keynote</option><option value="INVITED_TALK">Invited talk</option><option value="PAPER">Paper</option><option value="POSTER">Poster</option><option value="WORKSHOP">Workshop</option><option value="BREAK">Break</option><option value="OTHER">Other</option></Select></div>
    <TextField id={`${editionId}-program-title`} name="title" label="Title" tip="The public schedule title, up to 200 characters." maxLength={200} className="sb-input" required {...text("title")} />
    <TextField id={`${editionId}-program-speakers`} name="speakers" label="Speakers" optional tip="Names and affiliations of the speakers or presenters." maxLength={500} className="sb-input" placeholder="Names, affiliations" {...text("speakers")} />
    <TextField id={`${editionId}-program-track`} name="track" label="Track" optional tip="The program track or subject area for this item." maxLength={120} className="sb-input" {...text("track")} />
    <TextField id={`${editionId}-program-room`} name="room" label="Room / stream" optional tip="The physical room, virtual room, or streaming channel." maxLength={120} className="sb-input" {...text("room")} />
    <div><FieldLabel htmlFor={`${editionId}-program-start`} optional tip="The scheduled start time for this program item.">Starts</FieldLabel><input id={`${editionId}-program-start`} name="startsAt" type="datetime-local" className="sb-input" {...input("startsAt")} /></div>
    <div><FieldLabel htmlFor={`${editionId}-program-end`} optional tip="The scheduled end time for this program item.">Ends</FieldLabel><input id={`${editionId}-program-end`} name="endsAt" type="datetime-local" className="sb-input" {...input("endsAt")} /></div>
    <TextField id={`${editionId}-program-link`} name="externalUrl" label="External link" optional tip="A public page with more information about this program item." maxLength={512} type="url" className="sb-input" placeholder="https://…" {...text("externalUrl")} />
    <div className="sm:col-span-2"><TextField as="textarea" id={`${editionId}-program-description`} name="description" label="Description" optional tip="A concise description of the talk, paper, workshop, or other schedule item." maxLength={2000} className="sb-textarea min-h-20" {...text("description")} /></div>
    <div className="sm:col-span-2 flex flex-wrap items-center gap-3"><Submit />{state.message ? <p role={state.success ? "status" : "alert"} className="text-sm text-slate-600 dark:text-slate-300">{state.message}</p> : null}</div>
  </form>;
}
