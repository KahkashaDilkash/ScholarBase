"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, Circle, Loader2, Plus, Trash2 } from "lucide-react";

import {
  updateVenueSettingsAction,
  type VenueActionResult,
} from "@/app/actions/publishing";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { TextField } from "@/components/ui/TextField";
import { Select } from "@/components/ui/Select";
import { Editor } from "@/components/ui/Editor";
import { REVIEW_MODEL_LABELS } from "@/lib/publishing/labels";
import type { ReviewModel } from "@prisma/client";
import { useToast } from "@/components/ui/Toast";
import { useFormDraft } from "@/hooks/useFormDraft";
import {
  MAX_VENUE_BOARD_AFFILIATION,
  MAX_VENUE_BOARD_COUNTRY,
  MAX_VENUE_BOARD_NAME,
  MAX_VENUE_BOARD_ORCID,
  MAX_VENUE_BOARD_ROLE,
  MAX_VENUE_CONTACT_EMAIL,
  MAX_VENUE_COUNTRY,
  MAX_VENUE_EDITOR_AFFILIATION,
  MAX_VENUE_EDITOR_NAME,
  MAX_VENUE_FREQUENCY,
  MAX_VENUE_LANGUAGE,
  MAX_VENUE_PUBLISHER_LOCATION,
  MAX_VENUE_RICH_TEXT,
  MAX_VENUE_SUBJECT_AREA,
  VENUE_MEDIUM_OPTIONS,
  VENUE_STARTER_TEMPLATES,
} from "@/lib/publishing/constants";
import { issnReadinessChecklist } from "@/lib/publishing/venue-readiness";
import { MAX_VENUE_NAME } from "@/lib/publishing/slug";
import { ConferenceEditionForm } from "@/components/workspace/ConferenceEditionForm";
import { ConferenceEditionStatusForm } from "@/components/workspace/ConferenceEditionStatusForm";
import { ConferenceProgramForm } from "@/components/workspace/ConferenceProgramForm";
import { JournalIssueForm, JournalIssueStatusForm } from "@/components/workspace/JournalIssueForm";
import { ContentImageUploadField } from "@/components/upload/ContentImageUploadField";
import { SetupProgress, type SetupProgressStep } from "@/components/workspace/SetupProgress";

type BoardRow = {
  name: string;
  roleTitle: string;
  affiliation: string;
  country: string;
  orcid: string;
};
type VenueDraft = {
  name: string;
  coverImageUrl: string;
  editorName: string;
  editorAffiliation: string;
  frequency: string;
  contactEmail: string;
  publisherLocation: string;
  country: string;
  language: string;
  subjectArea: string;
  medium: string;
  startYear: string;
  emailSignature: string;
  reviewModel: ReviewModel;
  aimsAndScope: string;
  authorGuidelines: string;
  peerReviewPolicy: string;
  ethicsPolicy: string;
  board: BoardRow[];
};
export type VenueSettingsValues = {
  id: string;
  name: string;
  type: "JOURNAL" | "CONFERENCE";
  coverImageUrl?: string | null;
  editorName: string;
  editorAffiliation: string;
  frequency: string;
  contactEmail: string;
  publisherLocation: string;
  country: string;
  language: string;
  subjectArea: string;
  medium: string;
  startYear?: number | null;
  emailSignature?: string;
  publishedArticleCount?: number;
  reviewModel: ReviewModel;
  aimsAndScope: string;
  authorGuidelines: string;
  peerReviewPolicy: string;
  ethicsPolicy: string;
  board: BoardRow[];
  editions?: Array<{
    id: string;
    slug: string;
    label: string;
    coverImageUrl?: string | null;
    year: number;
    term: string | null;
    status: string;
    volume: number | null;
    isbn: string | null;
    isPublished: boolean;
    startsAt?: Date | string | null;
    endsAt?: Date | string | null;
    location?: string | null;
    timezone?: string | null;
    websiteUrl?: string | null;
    proceedingsDoi?: string | null;
    cfpOpenAt?: Date | string | null;
    submissionDeadline?: Date | string | null;
    notificationAt?: Date | string | null;
    cameraReadyAt?: Date | string | null;
    maxSubmissionsPerAuthor?: number | null;
    programItems?: Array<{ id: string; title: string; type: string; startsAt: Date | string | null; room: string | null; speakers: string | null }>;
  }>;
  journalIssues?: Array<{
    id: string;
    volume: number;
    number: number;
    title: string | null;
    description: string | null;
    publicationDate: Date | string | null;
    guestEditors?: string | null;
    cfpOpenAt?: Date | string | null;
    submissionDeadline?: Date | string | null;
    coverImageUrl: string | null;
    doi: string | null;
    status: string;
    isPublished: boolean;
  }>;
};

const EMPTY: VenueActionResult = { success: false, message: "" };

function VenueActionButtons({
  saveLabel,
  onContinue,
  onSaveAndContinue,
}: {
  saveLabel: string;
  onContinue?: () => void;
  onSaveAndContinue: () => void;
}) {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {onContinue ? (
        <button
          type="submit"
          disabled={pending}
          onClick={onSaveAndContinue}
          className="sb-button-soft"
        >
          {pending ? "Saving…" : "Save & continue"}
        </button>
      ) : null}
      <button type="submit" disabled={pending} className="sb-button-primary">
        {pending ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Saving…
          </span>
        ) : (
          saveLabel
        )}
      </button>
    </div>
  );
}

function FieldHeader({
  label,
  tip,
  showDefault = false,
  onUseDefault,
}: {
  label: string;
  tip: string;
  showDefault?: boolean;
  onUseDefault?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <label className="sb-label">
        {label}
        <InfoTooltip message={tip} />
      </label>
      {showDefault && onUseDefault ? (
        <button
          type="button"
          onClick={onUseDefault}
          className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
        >
          Use default
        </button>
      ) : null}
    </div>
  );
}

export function VenueSettingsForm({ venue, section = "general", onContinue }: { venue: VenueSettingsValues; section?: "general" | "policies"; onContinue?: () => void }) {
  const [state, formAction] = useActionState(updateVenueSettingsAction, EMPTY);
  const { toast } = useToast();
  const advanceAfterSaveRef = useRef(false);
  const lastHandledStateRef = useRef<VenueActionResult>(EMPTY);
  const draftKey = `draft_venue_settings_${venue.id}`;
  const [draft, updateDraftField, , isRestored] = useFormDraft<VenueDraft>(draftKey, {
    name: venue.name,
    coverImageUrl: venue.coverImageUrl ?? "",
    editorName: venue.editorName,
    editorAffiliation: venue.editorAffiliation,
    frequency: venue.frequency,
    contactEmail: venue.contactEmail,
    publisherLocation: venue.publisherLocation ?? "",
    country: venue.country ?? "India",
    language: venue.language ?? "English",
    subjectArea: venue.subjectArea ?? "",
    medium: venue.medium ?? "Online",
    startYear: venue.startYear ? String(venue.startYear) : "",
    emailSignature: venue.emailSignature ?? "",
    reviewModel: venue.reviewModel ?? "DOUBLE_BLIND",
    aimsAndScope: venue.aimsAndScope || VENUE_STARTER_TEMPLATES.aimsAndScope,
    authorGuidelines: venue.authorGuidelines || VENUE_STARTER_TEMPLATES.authorGuidelines,
    peerReviewPolicy: venue.peerReviewPolicy || VENUE_STARTER_TEMPLATES.peerReviewPolicy,
    ethicsPolicy: venue.ethicsPolicy || VENUE_STARTER_TEMPLATES.ethicsPolicy,
    board: venue.board,
  });
  const board = Array.isArray(draft.board) ? draft.board : [];

  useEffect(() => {
    if (!state.message || lastHandledStateRef.current === state) return;
    lastHandledStateRef.current = state;
    toast({
      title: state.success ? "Venue settings saved" : "Could not save venue settings",
      description: state.message,
      variant: state.success ? "default" : "destructive",
    });
    if (state.success && advanceAfterSaveRef.current) {
      advanceAfterSaveRef.current = false;
      onContinue?.();
    } else if (!state.success) {
      advanceAfterSaveRef.current = false;
    }
  }, [state, toast, onContinue]);

  useEffect(() => {
    if (!state.success) return;
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // Draft cleanup is best effort; the saved server state remains canonical.
    }
    // A cover uploaded in this form is promoted from `drafts/` to `published/`
    // by the action, which returns the URL now stored on the row. Without this
    // the form would keep submitting the draft path, and the next save (for
    // example from the policies step) would try to copy a deleted object.
    if (state.coverImageUrl !== undefined) {
      updateDraftField("coverImageUrl", state.coverImageUrl ?? "");
    }
  }, [draftKey, state.success, state.coverImageUrl, updateDraftField]);

  const updateBoard = (index: number, key: keyof BoardRow, value: string) => {
    updateDraftField(
      "board",
      board.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value } : row),
    );
  };

  return (
    <form action={formAction} className="space-y-8">
      <input type="hidden" name="venueId" value={venue.id} />
      {section === "policies" && <>
        <input type="hidden" name="name" value={draft.name} /><input type="hidden" name="coverImageUrl" value={draft.coverImageUrl} /><input type="hidden" name="editorName" value={draft.editorName} /><input type="hidden" name="editorAffiliation" value={draft.editorAffiliation} /><input type="hidden" name="frequency" value={draft.frequency} /><input type="hidden" name="contactEmail" value={draft.contactEmail} /><input type="hidden" name="publisherLocation" value={draft.publisherLocation} /><input type="hidden" name="country" value={draft.country} /><input type="hidden" name="language" value={draft.language} /><input type="hidden" name="subjectArea" value={draft.subjectArea} /><input type="hidden" name="medium" value={draft.medium} /><input type="hidden" name="startYear" value={draft.startYear} /><input type="hidden" name="emailSignature" value={draft.emailSignature} /><input type="hidden" name="reviewModel" value={draft.reviewModel} />
        {board.map((row, index) => <span key={`hidden-board-${index}`}><input type="hidden" name="boardName" value={row.name} /><input type="hidden" name="boardRoleTitle" value={row.roleTitle} /><input type="hidden" name="boardAffiliation" value={row.affiliation} /><input type="hidden" name="boardCountry" value={row.country ?? ""} /><input type="hidden" name="boardOrcid" value={row.orcid} /></span>)}
      </>}
      {section === "general" && <section className="sb-card space-y-4">
        <div><h2 className="sb-heading text-lg">{venue.name}</h2><p className="mt-1 text-base text-slate-600 dark:text-slate-300">{venue.type === "JOURNAL" ? "Journal" : "Conference"} profile and publishing metadata.</p></div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField id={`${venue.id}-name`} name="name" label="Venue name" value={draft.name} onValueChange={(value) => updateDraftField("name", value)} maxLength={MAX_VENUE_NAME} required tip="The public name of the journal or conference. Changing it does not change the permanent URL." />
          <TextField id={`${venue.id}-editor`} name="editorName" label="Editor-in-chief" value={draft.editorName} onValueChange={(value) => updateDraftField("editorName", value)} maxLength={MAX_VENUE_EDITOR_NAME} required tip="The named editor shown in public metadata and required before publishing." />
          <TextField id={`${venue.id}-affiliation`} name="editorAffiliation" label="Editor affiliation" optional value={draft.editorAffiliation} onValueChange={(value) => updateDraftField("editorAffiliation", value)} maxLength={MAX_VENUE_EDITOR_AFFILIATION} tip="The editor's institution or department." />
          <TextField id={`${venue.id}-frequency`} name="frequency" label="Publication frequency" optional value={draft.frequency} onValueChange={(value) => updateDraftField("frequency", value)} maxLength={MAX_VENUE_FREQUENCY} tip="For example, quarterly, biannual, or annual." />
          <TextField id={`${venue.id}-contact`} name="contactEmail" label="Contact email" optional value={draft.contactEmail} onValueChange={(value) => updateDraftField("contactEmail", value)} maxLength={MAX_VENUE_CONTACT_EMAIL} type="email" tip="Public editorial contact address." />
          <div>
            <FieldLabel
              htmlFor={`${venue.id}-review-model`}
              tip="Double-blind hides author names and affiliations from reviewers. Single-blind reveals authors only after a reviewer accepts the invitation."
            >
              Peer-review model
            </FieldLabel>
            <Select
              id={`${venue.id}-review-model`}
              name="reviewModel"
              value={draft.reviewModel}
              onChange={(event) => updateDraftField("reviewModel", event.target.value as ReviewModel)}
              className="sb-select"
            >
              {(["DOUBLE_BLIND", "SINGLE_BLIND", "OPEN"] as const).map((model) => (
                <option key={model} value={model}>
                  {REVIEW_MODEL_LABELS[model]}
                </option>
              ))}
            </Select>
          </div>
          <TextField
            id={`${venue.id}-publisher-location`}
            name="publisherLocation"
            label="Publisher postal address"
            optional
            value={draft.publisherLocation}
            onValueChange={(value) => updateDraftField("publisherLocation", value)}
            maxLength={MAX_VENUE_PUBLISHER_LOCATION}
            placeholder="New Delhi, Delhi 110001, India"
            tip="Full city, state, country, and postal code shown on the public masthead and required by National ISSN Centres (such as CSIR-NIScPR)."
          />
          <TextField
            id={`${venue.id}-country`}
            name="country"
            label="Country of publication"
            optional
            value={draft.country}
            onValueChange={(value) => updateDraftField("country", value)}
            maxLength={MAX_VENUE_COUNTRY}
            placeholder="India"
            tip="Jurisdiction of the publisher shown on serial bibliographic records."
          />
          <TextField
            id={`${venue.id}-language`}
            name="language"
            label="Publication language"
            optional
            value={draft.language}
            onValueChange={(value) => updateDraftField("language", value)}
            maxLength={MAX_VENUE_LANGUAGE}
            placeholder="English"
            tip="Language(s) accepted and published by the venue."
          />
          <TextField
            id={`${venue.id}-subject-area`}
            name="subjectArea"
            label="Subject area / discipline"
            optional
            value={draft.subjectArea}
            onValueChange={(value) => updateDraftField("subjectArea", value)}
            maxLength={MAX_VENUE_SUBJECT_AREA}
            placeholder="Computer Science & Engineering"
            tip="Primary scholarly discipline shown in directory cards and ISSN metadata."
          />
          <div>
            <FieldLabel
              htmlFor={`${venue.id}-medium`}
              optional
              tip="Online for electronic serials (e-ISSN), Print, or Online and Print."
            >
              Publication format
            </FieldLabel>
            <Select
              id={`${venue.id}-medium`}
              name="medium"
              value={draft.medium}
              onChange={(event) => updateDraftField("medium", event.target.value)}
              className="sb-select"
            >
              {VENUE_MEDIUM_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <FieldLabel
              htmlFor={`${venue.id}-start-year`}
              optional
              tip="Calendar year this journal or series began publishing (for example, 2026)."
            >
              Starting year
            </FieldLabel>
            <input
              id={`${venue.id}-start-year`}
              name="startYear"
              type="number"
              min={1900}
              max={2100}
              value={draft.startYear}
              onChange={(event) => updateDraftField("startYear", event.target.value)}
              placeholder="2026"
              className="sb-input"
            />
          </div>
          <div className="sm:col-span-2">
            <TextField
              as="textarea"
              id={`${venue.id}-email-signature`}
              name="emailSignature"
              label="Editorial email signature"
              optional
              value={draft.emailSignature}
              onValueChange={(value) => updateDraftField("emailSignature", value)}
              maxLength={500}
              className="mt-1 min-h-20"
              placeholder="Editorial Office · Department of …"
              tip="Appended to reviewer invitations, revision notices, and reminders sent from this venue."
            />
          </div>
        </div>
        <div><FieldLabel optional tip="The cover shown on the public journal or conference landing page.">Venue cover image</FieldLabel><ContentImageUploadField kind="venue-cover" value={draft.coverImageUrl} onChange={(value) => updateDraftField("coverImageUrl", value)} buttonLabel="Upload venue cover" /><input type="hidden" name="coverImageUrl" value={draft.coverImageUrl} /></div>
      </section>}

      {section === "general" && <>
        {(["aimsAndScope", "authorGuidelines", "peerReviewPolicy", "ethicsPolicy"] as const).map((key) => <input key={key} type="hidden" name={key} value={draft[key]} />)}
      </>}

      {section === "policies" && <section className="sb-card space-y-5">
        <div><h2 className="sb-heading text-lg">Policies and scope</h2><p className="mt-1 text-base text-slate-600 dark:text-slate-300">These fields are sanitized before storage and shown on the public venue pages.</p></div>
        {([
          ["aimsAndScope", "Aims and scope", draft.aimsAndScope, "What research the venue accepts and its scholarly focus.", VENUE_STARTER_TEMPLATES.aimsAndScope],
          ["authorGuidelines", "Author guidelines", draft.authorGuidelines, "Submission requirements and formatting guidance for authors.", VENUE_STARTER_TEMPLATES.authorGuidelines],
          ["peerReviewPolicy", "Peer-review policy", draft.peerReviewPolicy, "How submissions are assessed and decisions are made.", VENUE_STARTER_TEMPLATES.peerReviewPolicy],
          ["ethicsPolicy", "Ethics policy", draft.ethicsPolicy, "Research integrity, conflicts, authorship, and misconduct policy.", VENUE_STARTER_TEMPLATES.ethicsPolicy],
        ] as const).map(([key, label, value, tip]) => (
          <div key={key}>
            <FieldHeader
              label={label}
              tip={tip}
              showDefault
              onUseDefault={() => updateDraftField(key, VENUE_STARTER_TEMPLATES[key])}
            />
            <Editor value={value} onChange={(nextValue) => updateDraftField(key, nextValue)} maxLength={MAX_VENUE_RICH_TEXT} />
            <input type="hidden" name={key} value={value} />
          </div>
        ))}
      </section>}

      {section === "general" && <section className="sb-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="sb-heading text-lg">Editorial board</h2><p className="mt-1 text-base text-slate-600 dark:text-slate-300">{board.length} member{board.length === 1 ? "" : "s"} · Add the structured public board used by the publish gate and ISSN metadata.</p></div><button type="button" className="sb-button-soft inline-flex items-center gap-2" onClick={() => { updateDraftField("board", [...board, { name: "", roleTitle: "", affiliation: "", country: "", orcid: "" }]); toast({ title: "Board member row added", description: "Complete the row and save venue settings." }); }}><Plus className="h-4 w-4" />Add member</button></div>
        <div className="space-y-4">
          {board.map((row, index) => (
            <div key={index} className="rounded-lg border border-(--card-border) p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextField id={`${venue.id}-board-name-${index}`} name="boardName" label="Name" value={row.name} onValueChange={(value) => updateBoard(index, "name", value)} maxLength={MAX_VENUE_BOARD_NAME} required tip="The board member's public name." />
                <TextField id={`${venue.id}-board-role-${index}`} name="boardRoleTitle" label="Role" value={row.roleTitle} onValueChange={(value) => updateBoard(index, "roleTitle", value)} maxLength={MAX_VENUE_BOARD_ROLE} required tip="For example, Associate Editor or Advisory Board Member." />
                <TextField id={`${venue.id}-board-affiliation-${index}`} name="boardAffiliation" label="Affiliation" optional value={row.affiliation} onValueChange={(value) => updateBoard(index, "affiliation", value)} maxLength={MAX_VENUE_BOARD_AFFILIATION} tip="Institution or department, if available." />
                <TextField id={`${venue.id}-board-country-${index}`} name="boardCountry" label="Country" optional value={row.country ?? ""} onValueChange={(value) => updateBoard(index, "country", value)} maxLength={MAX_VENUE_BOARD_COUNTRY} placeholder="India" tip="Country of the editor's institution (recommended by DOAJ & ISSN reviewers)." />
                <TextField id={`${venue.id}-board-orcid-${index}`} name="boardOrcid" label="ORCID" optional value={row.orcid} onValueChange={(value) => updateBoard(index, "orcid", value)} maxLength={MAX_VENUE_BOARD_ORCID} tip="Optional ORCID identifier." />
              </div>
              <button type="button" className="mt-3 inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-300" onClick={() => { updateDraftField("board", board.filter((_, rowIndex) => rowIndex !== index)); toast({ title: "Board member removed from draft", description: "Save venue settings to apply this change." }); }}><Trash2 className="h-3.5 w-3.5" />Remove member</button>
            </div>
          ))}
          {board.length === 0 && <p className="rounded-lg border border-dashed border-(--card-border) p-4 text-sm text-slate-500 dark:text-slate-400">No board members yet. Add at least one before publishing.</p>}
        </div>
      </section>}

      {state.message && <p role={state.success ? "status" : "alert"} className={state.success ? "rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-900/20 dark:text-emerald-200" : "rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-900/20 dark:text-red-300"}>{state.message}</p>}
      {!isRestored && <p className="text-xs text-slate-500 dark:text-slate-400">Restoring your draft…</p>}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-(--card-border) pt-4">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Green checks update only after saving. Choosing Skip keeps an unsaved draft on this browser without saving to the database.
        </p>
        <VenueActionButtons
          saveLabel={section === "policies" ? "Save policies" : "Save profile & board"}
          onContinue={onContinue}
          onSaveAndContinue={() => {
            advanceAfterSaveRef.current = true;
          }}
        />
      </div>
    </form>
  );
}

export function VenueSettingsPanel({
  venues,
  initialVenueId,
  initialSection,
}: {
  venues: VenueSettingsValues[];
  initialVenueId?: string;
  initialSection?: string;
}) {
  const [selectedId, setSelectedId] = useState(
    initialVenueId && venues.some((venue) => venue.id === initialVenueId)
      ? initialVenueId
      : venues[0]?.id ?? "",
  );
  const [activeTab, setActiveTab] = useState<"general" | "policies" | "publishing">(() => {
    if (initialSection === "policies" || initialSection === "publishing") return initialSection;
    if (typeof window === "undefined") return "general";
    const tab = new URLSearchParams(window.location.search).get("section");
    return tab === "policies" || tab === "publishing" ? tab : "general";
  });
  const selectTab = (tab: "general" | "policies" | "publishing") => {
    setActiveTab(tab);
    const params = new URLSearchParams(window.location.search);
    if (tab === "general") params.delete("section");
    else params.set("section", tab);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  };
  const selected = venues.find((venue) => venue.id === selectedId) ?? venues[0];

  if (!selected) return null;

  const setupSteps: SetupProgressStep[] = [
    {
      id: "general",
      label: "Profile & board",
      description: "Identity and editors",
      complete: Boolean(selected.editorName.trim()) && selected.board.length > 0,
    },
    {
      id: "policies",
      label: "Policies",
      description: "Scope and guidance",
      complete: Boolean(selected.aimsAndScope.trim() && selected.authorGuidelines.trim()),
    },
    {
      id: "publishing",
      label: selected.type === "JOURNAL" ? "Issues" : "Editions",
      description: selected.type === "JOURNAL" ? "Publication record" : "Event record",
      complete: selected.type === "JOURNAL" ? Boolean(selected.journalIssues?.length) : Boolean(selected.editions?.length),
    },
  ];

  return (
    <div className="space-y-6">
      {venues.length > 1 && (
        <div className="sb-card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">Editing venue</p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Choose a venue to continue its setup.</p>
          </div>
          <Select
            id="venue-settings-select"
            value={selected.id}
            onChange={(event) => {
              const nextId = event.target.value;
              setSelectedId(nextId);
              if (typeof window !== "undefined") {
                const params = new URLSearchParams(window.location.search);
                params.set("venue", nextId);
                window.history.replaceState(
                  null,
                  "",
                  `${window.location.pathname}?${params.toString()}`,
                );
              }
            }}
            className="sb-select sm:max-w-sm"
          >
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name} · {venue.type === "JOURNAL" ? "Journal" : "Conference"}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-500/20 dark:bg-blue-950/20">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">Venue setup</p>
        <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-slate-50">{selected.name}</h2>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">Complete the three sections below in any order. The green checks show what is ready for review.</p>
      </div>
      {selected.type === "JOURNAL" ? (
        <details className="sb-card">
          <summary className="cursor-pointer text-sm font-semibold text-slate-950 dark:text-slate-50">
            ISSN / NIScPR &amp; DOAJ review checklist (
            {
              issnReadinessChecklist({
                ...selected,
                boardMemberCount: selected.board.length,
                publishedArticleCount: selected.publishedArticleCount ?? 0,
              }).filter((item) => item.satisfied).length
            }
            /6 ready)
          </summary>
          <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {issnReadinessChecklist({
              ...selected,
              boardMemberCount: selected.board.length,
              publishedArticleCount: selected.publishedArticleCount ?? 0,
            }).map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2 rounded-lg border border-(--card-border) p-2.5 text-xs"
              >
                {item.satisfied ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                )}
                <span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</span>
                  <span className="mt-0.5 block text-slate-500 dark:text-slate-400">{item.hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <SetupProgress steps={setupSteps} current={activeTab} onSelect={(id) => selectTab(id as typeof activeTab)} />
      {activeTab === "general" ? <VenueSettingsForm key={`${selected.id}-general`} venue={selected} section="general" onContinue={() => selectTab("policies")} /> : activeTab === "policies" ? <VenueSettingsForm key={`${selected.id}-policies`} venue={selected} section="policies" onContinue={() => selectTab("publishing")} /> : <VenuePublishingRecords venue={selected} />}
    </div>
  );
}

function VenuePublishingRecords({ venue }: { venue: VenueSettingsValues }) {
  if (venue.type === "CONFERENCE") {
    const editions = venue.editions ?? [];
    const historical = editions.filter((edition) => /(legacy proceedings|imported archive)/i.test(edition.label));
    const current = editions.filter((edition) => !/(legacy proceedings|imported archive)/i.test(edition.label));
    return (
      <section className="sb-card mt-8 space-y-4">
        <div>
          <h2 className="sb-heading text-lg">Conference editions</h2>
          <p className="mt-1 text-base text-slate-600 dark:text-slate-300">Manage real event occurrences, their deadlines, proceedings metadata, and public program.</p>
        </div>
        <ul className="space-y-3 text-sm">
          {current.map((edition) => (
            <li key={edition.id} className="space-y-3 rounded-xl border border-(--card-border) p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><strong>{edition.label.replace(/\s+[—-]\s+(legacy proceedings|imported archive)$/i, "")}</strong><span className="ml-2 text-slate-500">/{edition.slug}</span>{/(legacy proceedings|imported archive)/i.test(edition.label) ? <span className="ml-2 rounded-full border border-amber-300/40 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300">Historical archive</span> : null}</span>
                <span className="text-slate-500">{edition.volume ? `Vol. ${edition.volume}` : "No volume"}{edition.isPublished ? " · Public" : " · Draft"}</span>
              </div>
              <ConferenceEditionStatusForm editionId={edition.id} status={edition.status} isPublished={edition.isPublished} startsAt={edition.startsAt} endsAt={edition.endsAt} location={edition.location} timezone={edition.timezone} websiteUrl={edition.websiteUrl} proceedingsDoi={edition.proceedingsDoi} coverImageUrl={edition.coverImageUrl} cfpOpenAt={edition.cfpOpenAt} submissionDeadline={edition.submissionDeadline} notificationAt={edition.notificationAt} cameraReadyAt={edition.cameraReadyAt} maxSubmissionsPerAuthor={edition.maxSubmissionsPerAuthor} />
              <details className="rounded-lg border border-(--card-border) p-3">
                <summary className="cursor-pointer font-medium">Program ({edition.programItems?.length ?? 0})</summary>
                <ul className="mt-3 space-y-1 text-xs text-slate-500">{(edition.programItems ?? []).map((item) => <li key={item.id}><strong>{item.type.replace(/_/g, " ")}</strong> · {item.title}{item.speakers ? ` · ${item.speakers}` : ""}</li>)}</ul>
                <ConferenceProgramForm editionId={edition.id} />
              </details>
            </li>
          ))}
        </ul>
        {historical.length > 0 ? <details className="rounded-xl border border-amber-300/30 bg-amber-500/5 p-4 text-sm dark:border-amber-500/20">
          <summary className="cursor-pointer font-semibold text-amber-800 dark:text-amber-200">Historical records ({historical.length})</summary>
          <p className="mt-2 text-slate-600 dark:text-slate-400">These compatibility records preserve older conference submissions. They are not new editions and are not used when you create the next annual, biannual, or quarterly event.</p>
          <ul className="mt-3 space-y-2 text-xs text-slate-500">{historical.map((edition) => <li key={edition.id}>{edition.label.replace(/\s+[—-]\s+(legacy proceedings|imported archive)$/i, "")} · {edition.isPublished ? "Public archive" : "Unpublished archive"}</li>)}</ul>
        </details> : null}
        <details className="rounded-xl border border-dashed border-(--card-border) p-4">
          <summary className="cursor-pointer font-semibold">Create a new conference edition</summary>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Use this only for a new real event. Imported archive records above are preserved for historical papers.</p>
          <ConferenceEditionForm venueId={venue.id} />
        </details>
      </section>
    );
  }

  return (
    <section className="sb-card mt-8 space-y-4">
      <div>
        <h2 className="sb-heading text-lg">Journal issues</h2>
        <p className="mt-1 text-base text-slate-600 dark:text-slate-300">Create and release issues centrally. Articles inherit their volume, issue number, and publication state from the issue.</p>
      </div>
      <ul className="space-y-3 text-sm">
        {(venue.journalIssues ?? []).map((issue) => <li key={issue.id} className="space-y-2 rounded-xl border border-(--card-border) p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span><strong>Volume {issue.volume}, Issue {issue.number}</strong>{issue.title ? <span className="ml-2 text-slate-500">{issue.title}</span> : null}</span><span className="text-slate-500">{issue.isPublished ? "Public" : "Draft"}</span></div><JournalIssueStatusForm issueId={issue.id} status={issue.status} isPublished={issue.isPublished} title={issue.title} description={issue.description} publicationDate={issue.publicationDate} guestEditors={issue.guestEditors} cfpOpenAt={issue.cfpOpenAt} submissionDeadline={issue.submissionDeadline} coverImageUrl={issue.coverImageUrl} doi={issue.doi} /></li>)}
      </ul>
      <details className="rounded-xl border border-dashed border-(--card-border) p-4">
        <summary className="cursor-pointer font-semibold">Create a new journal issue</summary>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Define the issue metadata first, then open it for editors to assign accepted articles.</p>
        <JournalIssueForm venueId={venue.id} />
      </details>
    </section>
  );
}
