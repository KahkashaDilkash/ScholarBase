"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import Image from "next/image";
import { Image as ImageIcon, Loader2, Pencil, Search, Trash2, X } from "lucide-react";
import Link from "next/link";

import {
  createVenueAction,
  deleteVenueAction,
  grantEditorialRoleAction,
  revokeEditorialRoleAction,
  setVenuePublishedAction,
  type VenueActionResult,
} from "@/app/actions/publishing";
import { ActionResultMessage } from "@/components/workspace/ActionResultMessage";
import { CharacterCounter } from "@/components/ui/CharacterCounter";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { ContentImageUploadField } from "@/components/upload/ContentImageUploadField";
import { SetupProgress, type SetupProgressStep } from "@/components/workspace/SetupProgress";
import { useToast } from "@/components/ui/Toast";
import { useFormDraft, useResetDraftOnSuccess } from "@/hooks/useFormDraft";
import { formatDateTime } from "@/utils/date";
import {
  MAX_VENUE_NAME,
  MAX_VENUE_SLUG,
  normalizeVenueSlug,
} from "@/lib/publishing/slug";

export type VenueAdminRole = {
  id: string;
  roleTitle: string;
  userName: string | null;
  userHandle: string | null;
  userEmail: string;
};

export type VenueAdminRow = {
  id: string;
  slug: string;
  name: string;
  type: "JOURNAL" | "CONFERENCE";
  createdAt: Date;
  isPublished: boolean;
  isDemo: boolean;
  issn: string | null;
  eissn: string | null;
  editorName: string | null;
  coverImageUrl: string | null;
  boardCount: number;
  manuscriptCount: number;
  /** Why this draft cannot be published yet; empty for published venues. */
  missingForPublish: string[];
  roles: VenueAdminRole[];
};

const EMPTY_RESULT: VenueActionResult = { success: false, message: "" };
const ROLE_OPTIONS = [
  { value: "EDITOR_IN_CHIEF", label: "Editor-in-Chief" },
  { value: "TRACK_CHAIR", label: "Track Chair" },
  { value: "ASSOC_EDITOR", label: "Associate Editor" },
] as const;

function SubmitButton({
  children,
  className = "sb-button-primary",
  pendingLabel = "Saving…",
}: {
  children: React.ReactNode;
  className?: string;
  pendingLabel?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (
        <span className="inline-flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          {pendingLabel}
        </span>
      ) : (
        children
      )}
    </button>
  );
}


type VenueDraft = {
  name: string;
  slug: string;
  type: "JOURNAL" | "CONFERENCE";
  coverImageUrl: string;
  slugTouched: boolean;
};

const EMPTY_VENUE_DRAFT: VenueDraft = {
  name: "",
  slug: "",
  type: "JOURNAL",
  coverImageUrl: "",
  slugTouched: false,
};

function CreateVenueCard() {
  const [state, formAction] = useActionState(createVenueAction, EMPTY_RESULT);
  const { toast } = useToast();
  const [draft, updateDraftField, resetDraft] = useFormDraft<VenueDraft>(
    "draft_create_venue",
    EMPTY_VENUE_DRAFT,
  );
  const { name, slug, type, coverImageUrl, slugTouched } = draft;
  const [step, setStep] = useState<"identity" | "appearance" | "review">("identity");
  const [localError, setLocalError] = useState("");
  useResetDraftOnSuccess(state, resetDraft);

  // A venue slug is a permanent public URL (`/sbj/<slug>`), so it is derived
  // from the name until the admin edits it deliberately.
  useEffect(() => {
    if (!slugTouched) updateDraftField("slug", normalizeVenueSlug(name));
  }, [name, slugTouched, updateDraftField]);

  useEffect(() => {
    if (!state.success) return;
    setStep("identity");
    setLocalError("");
  }, [state]);

  useEffect(() => {
    if (!state.message) return;
    toast({
      title: state.success ? "Venue created" : "Could not create venue",
      description: state.message,
      variant: state.success ? "default" : "destructive",
    });
  }, [state, toast]);

  const steps: SetupProgressStep[] = [
    { id: "identity", label: "Identity", description: "Name and public URL", complete: Boolean(name.trim() && slug.trim()) },
    { id: "appearance", label: "Appearance", description: "Optional cover image", complete: Boolean(coverImageUrl) },
    { id: "review", label: "Review", description: "Confirm before creating", complete: false },
  ];

  function continueFromIdentity() {
    setLocalError("");
    if (!name.trim()) return setLocalError("Add a venue name before continuing.");
    if (!slug.trim()) return setLocalError("Add a public URL slug before continuing.");
    setStep("appearance");
  }

  return (
    <section className="space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">Publishing administration</p>
        <h2 className="mt-1 sb-heading text-2xl">Create a venue</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">Set up the public identity first. Editorial settings, board members, policies, and publication records come next in the venue setup workspace.</p>
      </div>
      <SetupProgress steps={steps} current={step} onSelect={(id) => setStep(id as typeof step)} />

      <form action={formAction} className="sb-card space-y-6">
        <input type="hidden" name="name" value={name} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="coverImageUrl" value={coverImageUrl} />

        {step === "identity" ? <section className="space-y-5">
          <header><h3 className="text-lg font-semibold text-slate-950 dark:text-slate-50">Give it a clear identity</h3><p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">Readers will see this name and URL on every article, issue, and citation.</p></header>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <FieldLabel htmlFor="venue-name" tip="The title readers will see and the title that should match your ISSN application.">Name</FieldLabel>
              <input id="venue-name" type="text" value={name} onChange={(event) => updateDraftField("name", event.target.value)} maxLength={MAX_VENUE_NAME} className="sb-input" placeholder="Indian Journal of Optics" autoFocus />
              <CharacterCounter value={name.length} max={MAX_VENUE_NAME} />
            </div>
            <div>
              <FieldLabel htmlFor="venue-type" tip="Choose Journal for serial articles or Conference for event proceedings.">Type</FieldLabel>
              <Select id="venue-type" className="sb-select" value={type} onChange={(event) => updateDraftField("type", event.target.value as "JOURNAL" | "CONFERENCE")}>
                <option value="JOURNAL">Journal</option><option value="CONFERENCE">Conference</option>
              </Select>
            </div>
            <div>
              <FieldLabel htmlFor="venue-slug" tip="Permanent URL segment. Keep it short and stable because it becomes part of citations.">Public URL</FieldLabel>
              <div className="flex items-center gap-2"><span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{type === "JOURNAL" ? "/sbj/" : "/sbc/"}</span><input id="venue-slug" type="text" value={slug} onChange={(event) => { updateDraftField("slugTouched", true); updateDraftField("slug", normalizeVenueSlug(event.target.value)); }} maxLength={MAX_VENUE_SLUG} className="sb-input" placeholder="indian-journal-of-optics" /></div>
              <CharacterCounter value={slug.length} max={MAX_VENUE_SLUG} />
            </div>
          </div>
        </section> : null}

        {step === "appearance" ? <section className="space-y-5">
          <header><h3 className="text-lg font-semibold text-slate-950 dark:text-slate-50">Add a recognizable cover</h3><p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">This image appears on the public venue page. You can skip it and add one later.</p></header>
          <div className="rounded-xl border border-dashed border-(--card-border) p-5"><FieldLabel optional tip="The cover shown on the public journal or conference landing page.">Venue cover image</FieldLabel><ContentImageUploadField kind="venue-cover" value={coverImageUrl} onChange={(value) => updateDraftField("coverImageUrl", value)} buttonLabel="Upload cover image" /></div>
        </section> : null}

        {step === "review" ? <section className="space-y-5">
          <header><h3 className="text-lg font-semibold text-slate-950 dark:text-slate-50">Review venue identity</h3><p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">The venue starts as an unpublished draft. You will complete the editorial profile before publishing it.</p></header>
          <dl className="divide-y divide-(--card-border) rounded-xl border border-(--card-border)"><div className="flex items-center justify-between gap-4 p-4"><dt className="text-sm text-slate-500 dark:text-slate-400">Name</dt><dd className="text-right text-sm font-semibold text-slate-950 dark:text-slate-50">{name || "Not provided"}</dd></div><div className="flex items-center justify-between gap-4 p-4"><dt className="text-sm text-slate-500 dark:text-slate-400">Type</dt><dd className="text-right text-sm font-semibold text-slate-950 dark:text-slate-50">{type === "JOURNAL" ? "Journal" : "Conference"}</dd></div><div className="flex items-center justify-between gap-4 p-4"><dt className="text-sm text-slate-500 dark:text-slate-400">Public URL</dt><dd className="text-right text-sm font-semibold text-slate-950 dark:text-slate-50">{type === "JOURNAL" ? "/sbj/" : "/sbc/"}{slug || "…"}</dd></div><div className="flex items-center justify-between gap-4 p-4"><dt className="text-sm text-slate-500 dark:text-slate-400">Cover image</dt><dd className="text-right text-sm font-semibold text-slate-950 dark:text-slate-50">{coverImageUrl ? "Added" : "Skipped"}</dd></div></dl>
        </section> : null}

        {localError ? <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-900/20 dark:text-red-300">{localError}</p> : null}
        <ActionResultMessage state={state} />
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-(--card-border) pt-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">You can complete the profile and publishing setup after creation.</p>
          <div className="flex items-center gap-3">
            {step !== "identity" ? <button type="button" onClick={() => setStep(step === "review" ? "appearance" : "identity")} className="sb-button-soft">Back</button> : null}
            {step === "identity" ? <button type="button" onClick={continueFromIdentity} className="sb-button-primary">Continue</button> : step === "appearance" ? <button type="button" onClick={() => setStep("review")} className="sb-button-primary">Review venue</button> : <SubmitButton pendingLabel="Creating…">Create venue</SubmitButton>}
          </div>
        </div>
      </form>
    </section>
  );
}

function VenueCard({ venue }: { venue: VenueAdminRow }) {
  const [publishState, publishAction] = useActionState(setVenuePublishedAction, EMPTY_RESULT);
  const [roleState, roleAction] = useActionState(grantEditorialRoleAction, EMPTY_RESULT);
  const [revokeState, revokeAction] = useActionState(revokeEditorialRoleAction, EMPTY_RESULT);
  const [deleteState, deleteAction] = useActionState(deleteVenueAction, EMPTY_RESULT);
  const [roles, setRoles] = useState(venue.roles);
  const [removed, setRemoved] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (roleState.success) setRoles(venue.roles);
    if (!roleState.success && roleState.message) setRoles(venue.roles);
    if (revokeState.success) setRoles(venue.roles);
    if (!revokeState.success && revokeState.message) setRoles(venue.roles);
  }, [roleState, revokeState, venue.roles]);

  useEffect(() => {
    for (const [state, successTitle, errorTitle] of [
      [publishState, "Venue status updated", "Could not update venue status"],
      [roleState, "Editorial role granted", "Could not grant editorial role"],
      [revokeState, "Editorial role revoked", "Could not revoke editorial role"],
      [deleteState, "Venue deleted", "Could not delete venue"],
    ] as const) {
      if (!state.message) continue;
      toast({
        title: state.success ? successTitle : errorTitle,
        description: state.message,
        variant: state.success ? "default" : "destructive",
      });
    }
  }, [deleteState, publishState, roleState, revokeState, toast]);

  useEffect(() => {
    if (deleteState.success) setRemoved(true);
  }, [deleteState.success]);

  const path = `/${venue.type === "JOURNAL" ? "sbj" : "sbc"}/${venue.slug}`;
  const identifier = venue.issn ?? venue.eissn;

  if (removed) return null;

  return (
    <article className="sb-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {venue.coverImageUrl ? (
            <Image
              src={venue.coverImageUrl}
              alt=""
              width={96}
              height={64}
              unoptimized
              className="h-16 w-24 shrink-0 rounded-lg border border-(--card-border) object-cover"
            />
          ) : (
            <span
              aria-hidden
              className="flex h-16 w-24 shrink-0 items-center justify-center rounded-lg border border-dashed border-(--card-border) text-slate-400 dark:text-slate-500"
            >
              <ImageIcon className="h-5 w-5" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="sb-heading text-lg">{venue.name}</h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {venue.isPublished ? <Link href={path} className="underline hover:text-slate-900 dark:hover:text-white" prefetch={false}>{path}</Link> : path}
              {identifier ? ` · ISSN ${identifier}` : " · no ISSN yet"}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Created {formatDateTime(venue.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-slate-500/30 bg-slate-500/10 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            {venue.type === "JOURNAL" ? "Journal" : "Conference"}
          </span>
          <span
            className={
              venue.isPublished
                ? "rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                : "rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
            }
          >
            {venue.isPublished ? "Published" : "Draft"}
          </span>
          <Link
            href={`/workspace/editorial/settings?venue=${encodeURIComponent(venue.id)}`}
            className="sb-button-soft inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
            aria-label={`Edit ${venue.name}`}
            prefetch={false}
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Link>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-slate-600 dark:text-slate-300">Editor</dt>
          <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
            {venue.editorName ?? (() => {
              const editor = roles.find((role) => role.roleTitle === "EDITOR_IN_CHIEF");
              return editor?.userName ?? editor?.userEmail ?? "Not set";
            })()}
          </dd>
        </div>
        <div>
          <dt className="text-slate-600 dark:text-slate-300">Board</dt>
          <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">{venue.boardCount}</dd>
        </div>
        <div>
          <dt className="text-slate-600 dark:text-slate-300">Submissions</dt>
          <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">{venue.manuscriptCount}</dd>
        </div>
        <div>
          <dt className="text-slate-600 dark:text-slate-300">e-ISSN</dt>
          <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">{venue.eissn ?? "—"}</dd>
        </div>
      </dl>

      {!venue.isPublished && venue.missingForPublish.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200">
          <p className="font-medium">
            Not listed for authors or search until published.
          </p>
          <p className="mt-1">
            Add {venue.missingForPublish.join(", ")} before publishing.
          </p>
        </div>
      )}

      <form
        action={publishAction}
        className="mt-4 mb-4"
        onSubmit={(event) => {
          if (!venue.isPublished && !window.confirm(`Publish ${venue.name}? It will become visible to authors and search.`)) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="venueId" value={venue.id} />
        <input type="hidden" name="published" value={venue.isPublished ? "false" : "true"} />
        <SubmitButton
          className="sb-button-soft"
          pendingLabel={venue.isPublished ? "Unpublishing…" : "Publishing…"}
        >
          {venue.isPublished ? "Unpublish" : "Publish"}
        </SubmitButton>
      </form>
      <ActionResultMessage state={publishState} />

      {!venue.isPublished && (
        <form
          action={deleteAction}
          className="mt-3"
          onSubmit={(event) => {
            if (!window.confirm(`Delete the empty draft venue “${venue.name}”? This cannot be undone.`)) {
              event.preventDefault();
            }
          }}
        >
          <input type="hidden" name="venueId" value={venue.id} />
          <SubmitButton className="inline-flex items-center gap-2 border-red-500/40 text-red-300 hover:border-red-400 hover:text-red-200" pendingLabel="Deleting…">
            <Trash2 className="h-4 w-4" /> Delete draft
          </SubmitButton>
        </form>
      )}
      <ActionResultMessage state={deleteState} />

      <div className="mt-6 border-t border-(--card-border) pt-4">
        <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">Editorial roles</h4>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Roles decide who can assign reviewers, decide, and publish at this venue.
        </p>

        {roles.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            Nobody holds a role yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {roles.map((role) => (
              <li
                key={role.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--card-border) px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
              >
                <span className="min-w-0">
                  <span className="font-medium">
                    {role.userName ?? role.userEmail}
                  </span>
                  {role.userHandle ? (
                    <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                      @{role.userHandle}
                    </span>
                  ) : null}
                  {role.userName ? (
                    <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                      ({role.userEmail})
                    </span>
                  ) : null}
                  <span className="text-slate-600 dark:text-slate-300">
                    {" · "}
                    {role.roleTitle.replace(/_/g, " ").toLowerCase()}
                  </span>
                </span>
                <form
                  action={revokeAction}
                  onSubmit={() => setRoles((current) => current.filter((item) => item.id !== role.id))}
                >
                  <input type="hidden" name="roleId" value={role.id} />
                  <SubmitButton
                    className="sb-button-soft px-2 py-1 text-xs"
                    pendingLabel="Revoking…"
                  >
                    Revoke
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}

        <form
          action={roleAction}
          onSubmit={(event) => {
            const data = new FormData(event.currentTarget);
            const email = String(data.get("email") ?? "").trim().toLowerCase();
            const roleTitle = String(data.get("roleTitle") ?? "");
            if (!email || !roleTitle) return;
            setRoles((current) => [
              ...current.filter((role) => !(role.userEmail === email && role.roleTitle === roleTitle)),
              {
                id: `optimistic-${venue.id}-${email}-${roleTitle}`,
                roleTitle,
                userName: null,
                userHandle: null,
                userEmail: email,
              },
            ]);
          }}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto]"
        >
          <input type="hidden" name="venueId" value={venue.id} />
          <div>
            <label htmlFor={`role-email-${venue.id}`} className="sb-label">
              Account email
            </label>
            <input
              id={`role-email-${venue.id}`}
              name="email"
              type="email"
              required
              className="sb-input"
              placeholder="editor@institution.ac.in"
            />
          </div>
          <div>
            <label htmlFor={`role-title-${venue.id}`} className="sb-label">
              Role
            </label>
            <Select
              id={`role-title-${venue.id}`}
              name="roleTitle"
              className="sb-select"
              defaultValue="EDITOR_IN_CHIEF"
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-end">
            <SubmitButton className="sb-button-soft" pendingLabel="Granting…">
              Grant
            </SubmitButton>
          </div>
        </form>
        <ActionResultMessage state={roleState} />
      </div>
    </article>
  );
}

export function VenueAdminPanel({ venues }: { venues: VenueAdminRow[] }) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "JOURNAL" | "CONFERENCE">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PUBLISHED" | "DRAFT">("ALL");

  const normalizedQuery = query.trim().toLowerCase();
  const filteredVenues = venues.filter((venue) => {
    if (typeFilter !== "ALL" && venue.type !== typeFilter) return false;
    if (statusFilter === "PUBLISHED" && !venue.isPublished) return false;
    if (statusFilter === "DRAFT" && venue.isPublished) return false;
    if (!normalizedQuery) return true;

    const haystacks = [
      venue.name,
      venue.slug,
      venue.issn ?? "",
      venue.eissn ?? "",
      venue.editorName ?? "",
      ...venue.roles.flatMap((role) => [
        role.userName ?? "",
        role.userHandle ?? "",
        role.userEmail,
      ]),
    ];
    return haystacks.some((value) =>
      value.toLowerCase().includes(normalizedQuery),
    );
  });

  return (
    <div className="space-y-6">
      <CreateVenueCard />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="sb-heading text-lg">Venues ({filteredVenues.length})</h2>
          <Link href="/workspace/editorial/settings" className="sb-button-soft" prefetch={false}>Edit venue information</Link>
        </div>

        {venues.length > 0 ? (
          <div className="sb-card grid grid-cols-1 gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search venues"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by venue name, slug, ISSN, or editor…"
                className="sb-input pl-9 pr-8"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <Select
              aria-label="Filter by venue type"
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as "ALL" | "JOURNAL" | "CONFERENCE")
              }
              className="sb-select"
            >
              <option value="ALL">All types</option>
              <option value="JOURNAL">Journals</option>
              <option value="CONFERENCE">Conferences</option>
            </Select>
            <Select
              aria-label="Filter by publish status"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as "ALL" | "PUBLISHED" | "DRAFT")
              }
              className="sb-select"
            >
              <option value="ALL">All statuses</option>
              <option value="PUBLISHED">Published</option>
              <option value="DRAFT">Draft</option>
            </Select>
          </div>
        ) : null}

        {venues.length === 0 ? (
          <p className="sb-card text-sm text-slate-500 dark:text-slate-400">
            No venues yet. Create the first journal above.
          </p>
        ) : filteredVenues.length === 0 ? (
          <p className="sb-card text-sm text-slate-500 dark:text-slate-400">
            No venues match your search or filters.
          </p>
        ) : (
          filteredVenues.map((venue) => <VenueCard key={venue.id} venue={venue} />)
        )}
      </section>
    </div>
  );
}
