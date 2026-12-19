"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileText, Loader2, Plus, Upload, X } from "lucide-react";

import {
  createDirectSubmissionAction,
  createManuscriptSubmissionAction,
  type ManuscriptSubmitResult,
} from "@/app/actions/manuscripts";
import { uploadSignedManuscriptFile } from "@/lib/publishing/client-upload";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { Select } from "@/components/ui/Select";
import { CharacterCounter } from "@/components/ui/CharacterCounter";
import { RorOrganizationPicker } from "@/components/workspace/RorOrganizationPicker";
import {
  MAX_CO_AUTHORS,
  MAX_CO_AUTHOR_AFFILIATION,
  MAX_CO_AUTHOR_EMAIL,
  MAX_CO_AUTHOR_NAME,
  MAX_CO_AUTHOR_ORCID,
  CREDIT_ROLES,
} from "@/lib/publishing/coauthors";
import { CitationAuthor } from "@/lib/publishing/citations";
import {
  isPdfUpload,
  MAX_MANUSCRIPT_ABSTRACT,
  MAX_MANUSCRIPT_BYTES,
  MAX_MANUSCRIPT_DECLARATION,
  MAX_MANUSCRIPT_JEL_CODES,
  MAX_MANUSCRIPT_JEL_CODE_LENGTH,
  MAX_MANUSCRIPT_KEYWORD_COUNT,
  MAX_MANUSCRIPT_KEYWORD_LENGTH,
  MAX_MANUSCRIPT_KEYWORDS,
  MAX_MANUSCRIPT_SIZE_LABEL,
  MAX_MANUSCRIPT_TITLE,
  validateManuscriptJelCodes,
  validateManuscriptKeywords,
} from "@/lib/publishing/constants";
import { formatFileSize } from "@/lib/format";
import { useFormDraft } from "@/hooks/useFormDraft";

/**
 * One submission form for both entry points.
 *
 * A direct submission to a venue and an invited extended version ask the same
 * questions and share the same upload path; only the action called at the end
 * differs. Keeping one component means a new field or a new validation rule
 * cannot appear on one route and be missing from the other.
 */
export type ManuscriptSubmissionProps =
  | {
      kind: "invitation";
      invitationId: string;
      sourceTitle: string;
      sourceVenueName: string;
      targetVenueName: string;
      initialTitle: string;
      initialAbstract: string;
      initialKeywords: string;
      initialCoAuthors: readonly {
        name: string;
        affiliation?: string | null;
        orcid?: string | null;
        email?: string | null;
        creditRoles?: readonly string[];
        rorId?: string | null;
      }[];
      defaultAuthor: {
        name: string;
        email: string;
        orcid: string | null;
      };
      initialCorrespondingAuthor: (CitationAuthor & { email?: string | null }) | null;
    }
  | {
      kind: "direct";
      venueSlug: string;
      venueName: string;
      venueType: "JOURNAL" | "CONFERENCE";
      editionId?: string;
      editions?: readonly {
        id: string;
        label: string;
        slug: string;
        volume: number | null;
        maxSubmissionsPerAuthor?: number | null;
      }[];
      defaultAuthor: {
        name: string;
        email: string;
        orcid: string | null;
      };
      initialCorrespondingAuthor: (CitationAuthor & { email?: string | null }) | null;
    };

const EMPTY_RESULT: ManuscriptSubmitResult = { success: false, message: "" };

type UploadStage = "idle" | "hashing" | "uploading" | "submitting" | "redirecting";

type ManuscriptDraft = {
  title: string;
  abstractText: string;
  keywords: string;
  jelCodes: string;
  correspondingRoles: string[];
  correspondingAffiliation: string;
  correspondingRorId: string;
  coAuthors: CoAuthorRow[];
  declarations: SubmissionDeclarations;
};

const STAGE_LABELS: Record<Exclude<UploadStage, "idle">, string> = {
  hashing: "Checksumming your PDF…",
  uploading: "Uploading your PDF…",
  submitting: "Recording your submission…",
  redirecting: "Opening your submission…",
};

const SUBMISSION_STEPS = [
  ["Details", "Title and abstract"],
  ["Declarations", "Research integrity"],
  ["Contributors", "Authors and affiliations"],
  ["Upload", "Your manuscript PDF"],
  ["Review", "Check before submitting"],
] as const;

type CoAuthorRow = {
  key: string;
  name: string;
  affiliation: string;
  orcid: string;
  email: string;
  rorId: string;
  creditRoles: string[];
};

type SubmissionDeclarations = {
  fundingStatement: string;
  dataAvailabilityStatement: string;
  ethicsStatement: string;
  competingInterests: string;
  aiUseStatement: string;
};

function emptyCoAuthor(): CoAuthorRow {
  return { key: crypto.randomUUID(), name: "", affiliation: "", orcid: "", email: "", rorId: "", creditRoles: [] };
}

/**
 * Initial co-author rows. Invitation mode pre-fills the conference byline with
 * deterministic keys so the server and client render identical markup; a random
 * key would produce a hydration mismatch on the input ids.
 */
function initialCoAuthorRows(props: ManuscriptSubmissionProps): CoAuthorRow[] {
  if (props.kind !== "invitation") return [];

  return props.initialCoAuthors.map((author, index) => ({
    key: `initial-${index}`,
    name: author.name,
    affiliation: author.affiliation ?? "",
    orcid: author.orcid ?? "",
    email: author.email ?? "",
    rorId: author.rorId ?? "",
    creditRoles: [...(author.creditRoles ?? [])],
  }));
}

/**
 * The hidden payload the Server Action parses. Entries the author never filled
 * in are dropped rather than sent as blank names; a partly filled row is sent
 * so the server can reject it with a specific message.
 */
function serializeCoAuthors(rows: readonly CoAuthorRow[]): string {
  const filled = rows.filter(
    (row) =>
      row.name.trim() || row.affiliation.trim() || row.orcid.trim() || row.email.trim(),
  );

  return JSON.stringify(
    filled.map((row) => ({
      name: row.name.trim(),
      ...(row.affiliation.trim() ? { affiliation: row.affiliation.trim() } : {}),
      ...(row.orcid.trim() ? { orcid: row.orcid.trim() } : {}),
      ...(row.email.trim() ? { email: row.email.trim() } : {}),
      ...(row.rorId ? { rorId: row.rorId } : {}),
      ...(row.creditRoles.length ? { creditRoles: row.creditRoles } : {}),
    })),
  );
}


function CreditRolePicker({
  idPrefix,
  roles,
  onChange,
  disabled,
}: {
  idPrefix: string;
  roles: readonly string[];
  onChange: (roles: string[]) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="mt-3 rounded-lg border border-(--card-border) p-3">
      <legend className="px-1 text-xs font-semibold text-slate-600 dark:text-slate-400">
        CRediT contributor roles
      </legend>
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
        Select every role this contributor performed.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {CREDIT_ROLES.map(([role, description]) => {
          const id = `${idPrefix}-${role.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          return (
            <label key={role} htmlFor={id} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                id={id}
                type="checkbox"
                checked={roles.includes(role)}
                onChange={() => onChange(toggleRoleValue(roles, role))}
                disabled={disabled}
                className="mt-0.5"
              />
              <span><span className="font-medium">{role}</span><span className="block text-slate-500 dark:text-slate-400">{description}</span></span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function toggleRoleValue(current: readonly string[], role: string): string[] {
  return current.includes(role) ? current.filter((item) => item !== role) : [...current, role];
}

function Field({
  id,
  label,
  tooltip,
  optional = false,
  counter,
  children,
}: {
  id: string;
  label: string;
  tooltip: string;
  optional?: boolean;
  counter?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <FieldLabel htmlFor={id} optional={optional} tip={tooltip}>
        {label}
      </FieldLabel>
      {children}
      {counter}
    </div>
  );
}

export function ManuscriptSubmissionForm(props: ManuscriptSubmissionProps) {
  const router = useRouter();
  const isInvitation = props.kind === "invitation";
  const venueName = isInvitation ? props.targetVenueName : props.venueName;
  const venueType = isInvitation ? "JOURNAL" : props.venueType;
  const noun = venueType === "JOURNAL" ? "article" : "paper";

  const [draftFields, updateDraftField, resetDraft, isRestored] = useFormDraft<ManuscriptDraft>(
    `draft_manuscript_submission_${isInvitation ? props.invitationId : props.venueSlug}`,
    {
      title: isInvitation ? props.initialTitle.slice(0, MAX_MANUSCRIPT_TITLE) : "",
      abstractText: isInvitation ? props.initialAbstract.slice(0, MAX_MANUSCRIPT_ABSTRACT) : "",
      keywords: isInvitation ? props.initialKeywords.slice(0, MAX_MANUSCRIPT_KEYWORDS) : "",
      jelCodes: "",
      correspondingRoles: [],
      correspondingAffiliation: props.initialCorrespondingAuthor?.affiliation ?? "",
      correspondingRorId: "",
      coAuthors: initialCoAuthorRows(props),
      declarations: {
        fundingStatement: "",
        dataAvailabilityStatement: "",
        ethicsStatement: "",
        competingInterests: "",
        aiUseStatement: "",
      },
    },
  );
  const { title, abstractText, keywords, jelCodes, correspondingRoles, correspondingAffiliation, correspondingRorId, coAuthors, declarations } = draftFields;
  const setTitle = (value: string) => updateDraftField("title", value);
  const setAbstractText = (value: string) => updateDraftField("abstractText", value);
  const setKeywords = (value: string) => updateDraftField("keywords", value);
  const setJelCodes = (value: string) => updateDraftField("jelCodes", value);
  const setCorrespondingRoles = (value: string[]) => updateDraftField("correspondingRoles", value);
  const setCorrespondingAffiliation = (value: string) => updateDraftField("correspondingAffiliation", value);
  const setCorrespondingRorId = (value: string) => updateDraftField("correspondingRorId", value);
  const setCoAuthors = (value: CoAuthorRow[] | ((current: CoAuthorRow[]) => CoAuthorRow[])) => {
    updateDraftField("coAuthors", typeof value === "function" ? value(coAuthors) : value);
  };
  const setDeclarations = (value: SubmissionDeclarations | ((current: SubmissionDeclarations) => SubmissionDeclarations)) => {
    updateDraftField("declarations", typeof value === "function" ? value(declarations) : value);
  };
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<UploadStage>("idle");
  const [error, setError] = useState("");
  const [step, setStep] = useState(1);
  // Kept in state, not read from the form on submit: the edition select lives on
  // step 1 and is unmounted by the review step, and `event.currentTarget` is
  // null after the first await in an async submit handler.
  const [editionId, setEditionId] = useState(
    props.kind === "direct" ? (props.editionId ?? "") : "",
  );

  const busy = stage !== "idle";
  const stageLabel = stage === "idle" ? "" : STAGE_LABELS[stage];
  const keywordsError = validateManuscriptKeywords(keywords);
  const jelError = validateManuscriptJelCodes(jelCodes);
  const overLimit =
    title.length > MAX_MANUSCRIPT_TITLE ||
    abstractText.length > MAX_MANUSCRIPT_ABSTRACT ||
    keywords.length > MAX_MANUSCRIPT_KEYWORDS ||
    Boolean(keywordsError) ||
    Boolean(jelError) ||
    jelCodes.length > MAX_MANUSCRIPT_JEL_CODES * (MAX_MANUSCRIPT_JEL_CODE_LENGTH + 1);
  const declarationsOverLimit = Object.values(declarations).some(
    (value) => value.length > MAX_MANUSCRIPT_DECLARATION,
  );

  function acceptFile(selected: File | null) {
    setError("");

    if (!selected) {
      setFile(null);
      return;
    }
    if (!isPdfUpload(selected)) {
      setError("The manuscript must be a PDF.");
      setFile(null);
      return;
    }
    if (selected.size <= 0 || selected.size > MAX_MANUSCRIPT_BYTES) {
      setError(`The PDF must be smaller than ${MAX_MANUSCRIPT_SIZE_LABEL}.`);
      setFile(null);
      return;
    }

    setFile(selected);
  }

  function updateCoAuthor(key: string, patch: Partial<CoAuthorRow>) {
    setCoAuthors((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function goNext() {
    setError("");
    if (step === 1) {
      if (!title.trim()) return setError("Add a title before continuing.");
      if (!abstractText.trim()) return setError("Add an abstract before continuing.");
      if (keywordsError) return setError(keywordsError);
      if (jelError) return setError(jelError);
      if (overLimit) return setError("Shorten the fields marked over their limit.");
      if (!isInvitation && props.venueType === "CONFERENCE" && !editionId) {
        return setError("Choose the conference edition receiving this paper.");
      }
    }
    if (step === 2 && declarationsOverLimit) {
      return setError("Shorten the declarations marked over their limit.");
    }
    if (step === 3) {
      const filledRows = coAuthors.filter(
        (row) => row.name.trim() || row.affiliation.trim() || row.orcid.trim() || row.email.trim(),
      );
      if (filledRows.some((row) => !row.name.trim())) {
        return setError("Every co-author row needs a name, or remove the row.");
      }
    }
    if (step < SUBMISSION_STEPS.length) setStep((current) => current + 1);
  }

  function goBack() {
    setError("");
    setStep((current) => Math.max(1, current - 1));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!file) {
      setError("Choose the manuscript PDF first.");
      return;
    }
    if (!title.trim()) {
      setError("Add a title for the manuscript.");
      return;
    }
    if (!abstractText.trim()) {
      setError("Add an abstract for the manuscript.");
      return;
    }
    if (overLimit || declarationsOverLimit) {
      setError("Shorten the fields marked over their limit.");
      return;
    }

    const filledRows = coAuthors.filter(
      (row) =>
        row.name.trim() || row.affiliation.trim() || row.orcid.trim() || row.email.trim(),
    );
    if (filledRows.some((row) => !row.name.trim())) {
      setError("Every co-author row needs a name, or remove the row.");
      return;
    }

    let handedOff = false;
    try {
      const uploaded = await uploadSignedManuscriptFile(file, "PDF", setStage);
      if (!uploaded.ok) {
        setError(uploaded.message);
        return;
      }

      setStage("submitting");
      const formData = new FormData();
      if (isInvitation) {
        formData.set("invitationId", props.invitationId);
      } else {
        formData.set("venueSlug", props.venueSlug);
        if (editionId) formData.set("editionId", editionId);
      }
      formData.set("title", title.trim());
      formData.set("abstract", abstractText.trim());
      formData.set("keywords", keywords.trim());
      formData.set("jelCodes", jelCodes.trim());
      formData.set(
        "correspondingAuthor",
        JSON.stringify({
          name: props.defaultAuthor.name,
          email: props.defaultAuthor.email,
          ...(correspondingAffiliation ? { affiliation: correspondingAffiliation } : {}),
          ...(correspondingRorId ? { rorId: correspondingRorId } : {}),
          ...(props.defaultAuthor.orcid ? { orcid: props.defaultAuthor.orcid } : {}),
          ...(correspondingRoles.length ? { creditRoles: correspondingRoles } : {}),
        }),
      );
      for (const [key, value] of Object.entries(declarations)) {
        formData.set(key, value.trim());
      }
      formData.set("coAuthors", serializeCoAuthors(coAuthors));
      formData.set("filePath", uploaded.path);
      formData.set("fileName", file.name);
      formData.set("fileSize", String(file.size));
      formData.set("sha256", uploaded.sha256);
      const result = isInvitation
        ? await createManuscriptSubmissionAction(EMPTY_RESULT, formData)
        : await createDirectSubmissionAction(EMPTY_RESULT, formData);
      if (!result.success) {
        setError(result.message);
        return;
      }

      handedOff = true;
      setStage("redirecting");
      resetDraft();
      router.push(`/workspace/submissions/${result.data.id}`);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      if (!handedOff) setStage("idle");
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          step < SUBMISSION_STEPS.length &&
          (event.target as HTMLElement).tagName !== "TEXTAREA"
        ) {
          event.preventDefault();
        }
      }}
      className="space-y-5"
    >
      <div className="sb-card bg-slate-50 text-sm dark:bg-slate-900/40">
        {isInvitation ? (
          <>
            <p className="font-medium">Extending {props.sourceTitle}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              From {props.sourceVenueName} to {venueName}. Your conference paper
              and its acceptance decision are not changed.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">
              New submission to {venueName}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              You submit as the corresponding author. The editor is notified and
              the {noun} keeps a status timeline you can follow from your
              workspace.
            </p>
          </>
        )}
      </div>

      <nav aria-label="Submission progress" className="sb-card overflow-x-auto p-3">
        <ol className="flex min-w-[42rem] items-center gap-2 sm:min-w-0 sm:justify-between">
          {SUBMISSION_STEPS.map(([label, description], index) => {
            const number = index + 1;
            const active = step === number;
            const complete = step > number;
            return (
              <li key={label} className="flex flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => number <= step && setStep(number)}
                  disabled={number > step || busy}
                  className="flex items-center gap-2 text-left disabled:cursor-default"
                  aria-current={active ? "step" : undefined}
                >
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${active || complete ? "bg-blue-700 text-white dark:bg-blue-400 dark:text-slate-950" : "border border-(--card-border) text-slate-500 dark:text-slate-400"}`}>
                    {complete ? "✓" : number}
                  </span>
                  <span className="hidden sm:block">
                    <span className={`block text-xs font-semibold ${active ? "text-slate-950 dark:text-slate-50" : "text-slate-500 dark:text-slate-400"}`}>{label}</span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-500">{description}</span>
                  </span>
                </button>
                {number < SUBMISSION_STEPS.length ? <span className="h-px flex-1 bg-(--card-border)" aria-hidden="true" /> : null}
              </li>
            );
          })}
        </ol>
      </nav>

      {!isRestored ? <p className="text-xs text-slate-500 dark:text-slate-400">Restoring your saved draft…</p> : <p className="text-xs text-slate-500 dark:text-slate-400">Your text progress is saved on this device. Select the PDF again if you return later.</p>}

      {step === 1 ? <section className="sb-card space-y-5">
        <header>
          <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
            Manuscript
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            What reviewers and the published record will show.
          </p>
        </header>

        {!isInvitation && props.venueType === "CONFERENCE" ? (
          <Field id="submission-edition" label="Conference edition" tooltip="Every conference occurrence has its own CFP, review record, and proceedings volume.">
            <Select id="submission-edition" name="editionId" className="sb-input" value={editionId} onChange={(event) => setEditionId(event.target.value)} required>
              <option value="">Choose an open edition</option>
              {(props.editions ?? []).map((edition) => (
                <option key={edition.id} value={edition.id}>
                  {edition.label}
                  {edition.volume ? ` · Volume ${edition.volume}` : ""}
                  {edition.maxSubmissionsPerAuthor
                    ? ` · Limit ${edition.maxSubmissionsPerAuthor} per author`
                    : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <Field
          id="manuscript-title"
          label="Title"
          tooltip={`The full title of the ${noun}. It appears in the archive, the citation, and the PDF metadata.`}
          counter={<CharacterCounter value={title.length} max={MAX_MANUSCRIPT_TITLE} />}
        >
          <input
            id="manuscript-title"
            name="title"
            className="sb-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={MAX_MANUSCRIPT_TITLE}
            required
          />
        </Field>

        <Field
          id="manuscript-abstract"
          label="Abstract"
          tooltip="Plain text only — bold or markdown markers are not formatted. Write a self-contained summary (question, method, results, conclusion) shown on the public article page and indexed metadata."
          counter={<CharacterCounter value={abstractText.length} max={MAX_MANUSCRIPT_ABSTRACT} />}
        >
          <textarea
            id="manuscript-abstract"
            name="abstract"
            className="sb-textarea min-h-45"
            value={abstractText}
            onChange={(event) => setAbstractText(event.target.value)}
            maxLength={MAX_MANUSCRIPT_ABSTRACT}
            required
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Plain text only (formatting markup is not rendered in public metadata or feeds).
          </p>
        </Field>

        <Field
          id="manuscript-keywords"
          label="Keywords"
          optional
          tooltip={`Comma-separated, up to ${MAX_MANUSCRIPT_KEYWORD_COUNT} keywords (${MAX_MANUSCRIPT_KEYWORD_LENGTH} characters max per keyword). They feed reviewer matching and article metadata.`}
          counter={<CharacterCounter value={keywords.length} max={MAX_MANUSCRIPT_KEYWORDS} />}
        >
          <input
            id="manuscript-keywords"
            name="keywords"
            className="sb-input"
            value={keywords}
            onChange={(event) => setKeywords(event.target.value)}
            maxLength={MAX_MANUSCRIPT_KEYWORDS}
            placeholder="optics, telemedicine, low-resource settings"
            aria-invalid={keywordsError ? true : undefined}
          />
          {keywordsError ? (
            <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
              {keywordsError}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Up to {MAX_MANUSCRIPT_KEYWORD_COUNT} comma-separated keywords, max{" "}
              {MAX_MANUSCRIPT_KEYWORD_LENGTH} characters per keyword.
            </p>
          )}
        </Field>

        <Field
          id="manuscript-jel-codes"
          label="JEL classifications"
          optional
          tooltip="Optional economics classifications used by RePEc and other scholarly indexes. Enter up to five standard codes, such as M12 or O33, separated by commas."
          counter={<CharacterCounter value={jelCodes.length} max={MAX_MANUSCRIPT_JEL_CODES * (MAX_MANUSCRIPT_JEL_CODE_LENGTH + 1)} />}
        >
          <input
            id="manuscript-jel-codes"
            name="jelCodes"
            className="sb-input"
            value={jelCodes}
            onChange={(event) => setJelCodes(event.target.value)}
            maxLength={MAX_MANUSCRIPT_JEL_CODES * (MAX_MANUSCRIPT_JEL_CODE_LENGTH + 1)}
            placeholder="M12, O33"
            aria-invalid={jelError ? true : undefined}
          />
          {jelError ? (
            <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
              {jelError}
            </p>
          ) : null}
        </Field>
      </section> : null}

      {step === 2 ? <section className="sb-card space-y-5">
        <header>
          <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
            Research integrity declarations
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            State what applies to this work. Use “None” or “Not applicable” when appropriate; the accepted declarations appear with the published record.
          </p>
        </header>
        <Field id="funding-statement" optional label="Funding" tooltip="List every funder and grant number, or state that no specific funding supported this work." counter={<CharacterCounter value={declarations.fundingStatement.length} max={MAX_MANUSCRIPT_DECLARATION} />}>
          <textarea id="funding-statement" className="sb-textarea min-h-20" maxLength={MAX_MANUSCRIPT_DECLARATION} value={declarations.fundingStatement} onChange={(event) => setDeclarations((current) => ({ ...current, fundingStatement: event.target.value }))} placeholder="Example: This work received no specific funding." />
        </Field>
        <Field id="data-availability-statement" optional label="Data and code availability" tooltip="Tell readers where the data, code, materials, or preregistration can be accessed, or why they cannot be shared." counter={<CharacterCounter value={declarations.dataAvailabilityStatement.length} max={MAX_MANUSCRIPT_DECLARATION} />}>
          <textarea id="data-availability-statement" className="sb-textarea min-h-20" maxLength={MAX_MANUSCRIPT_DECLARATION} value={declarations.dataAvailabilityStatement} onChange={(event) => setDeclarations((current) => ({ ...current, dataAvailabilityStatement: event.target.value }))} placeholder="Example: Data and analysis code are available at…" />
        </Field>
        <Field id="ethics-statement" optional label="Ethics approval and consent" tooltip="Give the approving body and reference, consent details, or state why approval and consent were not required." counter={<CharacterCounter value={declarations.ethicsStatement.length} max={MAX_MANUSCRIPT_DECLARATION} />}>
          <textarea id="ethics-statement" className="sb-textarea min-h-20" maxLength={MAX_MANUSCRIPT_DECLARATION} value={declarations.ethicsStatement} onChange={(event) => setDeclarations((current) => ({ ...current, ethicsStatement: event.target.value }))} placeholder="Example: Ethics approval was not required for this study." />
        </Field>
        <Field id="competing-interests" optional label="Competing interests" tooltip="Disclose financial, personal, professional, or intellectual conflicts, or state that the authors have none." counter={<CharacterCounter value={declarations.competingInterests.length} max={MAX_MANUSCRIPT_DECLARATION} />}>
          <textarea id="competing-interests" className="sb-textarea min-h-20" maxLength={MAX_MANUSCRIPT_DECLARATION} value={declarations.competingInterests} onChange={(event) => setDeclarations((current) => ({ ...current, competingInterests: event.target.value }))} placeholder="Example: The authors declare no competing interests." />
        </Field>
        <Field id="ai-use-statement" optional label="AI use" tooltip="Disclose generative AI or automated tools used in research, analysis, writing, editing, or image creation, or state that none were used." counter={<CharacterCounter value={declarations.aiUseStatement.length} max={MAX_MANUSCRIPT_DECLARATION} />}>
          <textarea id="ai-use-statement" className="sb-textarea min-h-20" maxLength={MAX_MANUSCRIPT_DECLARATION} value={declarations.aiUseStatement} onChange={(event) => setDeclarations((current) => ({ ...current, aiUseStatement: event.target.value }))} placeholder="Example: No generative AI tools were used in preparing this manuscript." />
        </Field>
      </section> : null}

      {step === 3 ? <section className="sb-card">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              Authors
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              You are the corresponding author, taken from your account. List
              co-authors in the order they should appear.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCoAuthors((current) => [...current, emptyCoAuthor()])}
            disabled={coAuthors.length >= MAX_CO_AUTHORS || busy}
            className="sb-button-soft inline-flex items-center gap-1.5 text-sm disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add co-author
          </button>
        </header>

        <div className="mt-4 rounded-xl border border-(--card-border) p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Corresponding author · {props.defaultAuthor.name}
          </p>
          <div className="mt-3">
            <RorOrganizationPicker
              idPrefix="corresponding-author-affiliation"
              optional
              value={correspondingAffiliation}
              rorId={correspondingRorId}
              onChange={({ name, rorId }) => {
                setCorrespondingAffiliation(name);
                setCorrespondingRorId(rorId);
              }}
              disabled={busy}
            />
            <CharacterCounter value={correspondingAffiliation.length} max={MAX_CO_AUTHOR_AFFILIATION} />
          </div>
          <CreditRolePicker
            idPrefix="corresponding-author-role"
            roles={correspondingRoles}
            onChange={setCorrespondingRoles}
            disabled={busy}
          />
        </div>

        {coAuthors.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-(--card-border) px-3 py-4 text-xs text-slate-500 dark:text-slate-400">
            No co-authors added. A single-author paper is fine — add a row only
            for someone whose name belongs in the byline.
          </p>
        ) : (
          <ol className="mt-4 space-y-4">
            {coAuthors.map((row, index) => (
              <li
                key={row.key}
                className="rounded-xl border border-(--card-border) p-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Co-author {index + 1}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setCoAuthors((current) =>
                        current.filter((item) => item.key !== row.key),
                      )
                    }
                    disabled={busy}
                    className="rounded-md p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    aria-label={`Remove co-author ${index + 1}`}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel
                      htmlFor={`coauthor-name-${row.key}`}
                      tip="The name exactly as it should appear in the published byline. Use initials if that is how the author publishes."
                    >
                      Name
                    </FieldLabel>
                    <input
                      id={`coauthor-name-${row.key}`}
                      className="sb-input"
                      value={row.name}
                      maxLength={MAX_CO_AUTHOR_NAME}
                      onChange={(event) =>
                        updateCoAuthor(row.key, { name: event.target.value })
                      }
                      placeholder="Asha Rao"
                    />
                    <CharacterCounter value={row.name.length} max={MAX_CO_AUTHOR_NAME} />
                  </div>

                  <div>
                    <RorOrganizationPicker
                      idPrefix={`coauthor-affiliation-${row.key}`}
                      optional
                      value={row.affiliation}
                      rorId={row.rorId}
                      onChange={({ name, rorId }) => updateCoAuthor(row.key, { affiliation: name, rorId })}
                      disabled={busy}
                    />
                    <CharacterCounter value={row.affiliation.length} max={MAX_CO_AUTHOR_AFFILIATION} />
                  </div>

                  <div>
                    <FieldLabel
                      htmlFor={`coauthor-orcid-${row.key}`}
                      optional
                      tip="Persistent researcher identifier in the form 0000-0002-1825-0097. It links the byline to the author's ORCID record."
                    >
                      ORCID iD
                    </FieldLabel>
                    <input
                      id={`coauthor-orcid-${row.key}`}
                      className="sb-input"
                      value={row.orcid}
                      maxLength={MAX_CO_AUTHOR_ORCID}
                      onChange={(event) =>
                        updateCoAuthor(row.key, { orcid: event.target.value })
                      }
                      placeholder="0000-0002-1825-0097"
                    />
                    <CharacterCounter
                      value={row.orcid.length}
                      max={MAX_CO_AUTHOR_ORCID}
                    />
                  </div>

                  <div>
                    <FieldLabel
                      htmlFor={`coauthor-email-${row.key}`}
                      optional
                      tip="Used only for editorial correspondence about this manuscript. It is never shown on the published article."
                    >
                      Email
                    </FieldLabel>
                    <input
                      id={`coauthor-email-${row.key}`}
                      className="sb-input"
                      type="email"
                      value={row.email}
                      maxLength={MAX_CO_AUTHOR_EMAIL}
                      onChange={(event) =>
                        updateCoAuthor(row.key, { email: event.target.value })
                      }
                      placeholder="asha@example.edu"
                    />
                    <CharacterCounter
                      value={row.email.length}
                      max={MAX_CO_AUTHOR_EMAIL}
                    />
                  </div>
                </div>
                <CreditRolePicker
                  idPrefix={`coauthor-${row.key}-role`}
                  roles={row.creditRoles}
                  onChange={(creditRoles) => updateCoAuthor(row.key, { creditRoles })}
                  disabled={busy}
                />
              </li>
            ))}
          </ol>
        )}
      </section> : null}

      {step === 4 ? <section className="sb-card">
        <header>
          <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
            Version of record
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            PDF only, up to {MAX_MANUSCRIPT_SIZE_LABEL}. The file is stored
            privately and is never served without a short-lived signed link.
          </p>
        </header>

        <label
          htmlFor="manuscript-file"
          onDragOver={(event) => {
            event.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (!busy) acceptFile(event.dataTransfer.files?.[0] ?? null);
          }}
          className={`relative mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 px-4 py-8 text-center transition ${
            dragging
              ? "border-dashed border-blue-500 bg-blue-50 dark:bg-blue-950/30"
              : file
                ? "border-solid border-emerald-500/60 bg-emerald-50/60 hover:border-emerald-500 dark:bg-emerald-950/20"
                : "border-dashed border-(--card-border) hover:border-slate-400 dark:hover:border-slate-500"
          } ${busy ? "pointer-events-none opacity-60" : ""}`}
        >
          <input
            id="manuscript-file"
            name="file"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => acceptFile(event.target.files?.[0] ?? null)}
            disabled={busy}
            className="sr-only"
            required
          />
          {file ? (
            <>
              <FileText className="h-6 w-6 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span className="mt-3 break-all text-sm font-semibold text-slate-900 dark:text-slate-100">
                {file.name}
              </span>
              <span className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {formatFileSize(file.size)} · PDF selected
              </span>
              <span className="mt-3 text-xs font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
                Choose a different PDF
              </span>
            </>
          ) : (
            <>
              <Upload className="h-6 w-6 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                Drop your PDF here, or browse
              </span>
              <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                A tagged, accessible PDF is preferred.
              </span>
            </>
          )}
        </label>
      </section> : null}

      {step === 5 ? <section className="sb-card space-y-5">
        <header>
          <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">Review and submit</h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Check the summary below. You can edit any section before sending it to the editorial team.</p>
        </header>
        <div className="divide-y divide-(--card-border) rounded-xl border border-(--card-border)">
          {[
            ["Details", title || "Not provided", 1],
            ["Abstract", abstractText ? `${abstractText.slice(0, 180)}${abstractText.length > 180 ? "…" : ""}` : "Not provided", 1],
            ["Contributors", `${coAuthors.length + 1} author${coAuthors.length === 0 ? "" : "s"}`, 3],
            ["Declarations", "Funding, data, ethics, competing interests, and AI use", 2],
            ["Manuscript file", file ? `${file.name} · ${formatFileSize(file.size)}` : "Not uploaded", 4],
          ].map(([label, value, target]) => (
            <div key={String(label)} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p><p className="mt-1 wrap-break-word text-sm text-slate-900 dark:text-slate-100">{value}</p></div>
              <button type="button" onClick={() => setStep(Number(target))} className="text-sm font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300">Edit</button>
            </div>
          ))}
        </div>
      </section> : null}

      <p
        role={error ? "alert" : undefined}
        className={
          error
            ? "rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-900/20 dark:text-red-300"
            : "hidden"
        }
      >
        {error}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-(--card-border) pt-4">
        <span className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">You can return later; your text progress is saved on this device.</span>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
          <Link href="/workspace/submissions" className="sb-button-soft" aria-disabled={busy} prefetch={false}>Cancel</Link>
          {step > 1 ? <button key="wizard-back" type="button" onClick={goBack} disabled={busy} className="sb-button-soft">Back</button> : null}
          {step < SUBMISSION_STEPS.length ? <button key="wizard-continue" type="button" onClick={goNext} disabled={busy} className="sb-button-primary">Continue</button> : <button key="wizard-submit" type="submit" disabled={busy || overLimit || declarationsOverLimit} className="sb-button-primary">{busy ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{stageLabel}</span> : `Submit to ${venueName}`}</button>}
        </div>
      </div>
    </form>
  );
}
