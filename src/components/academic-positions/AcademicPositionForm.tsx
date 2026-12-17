"use client";

import { createAcademicPosition, updateAcademicPosition } from "@/app/actions/academic-positions";
import { SubmitBtnWithAuth } from "@/components/ui/SubmitBtnWithAuth";
import { Select } from "@/components/ui/Select";
import { useFormDraft } from "@/hooks/useFormDraft";
import { Editor } from "@/components/ui/Editor";
import { ContentImageUploadField } from "@/components/upload/ContentImageUploadField";
import { FormCancelButton } from "@/components/ui/FormCancelButton";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { CautionNote } from "@/components/ui/CautionNote";
import { getTodayString } from "@/lib/date";
import {
  MAX_POSITION_TITLE,
  MAX_POSITION_INSTITUTION,
  MAX_POSITION_DEPARTMENT,
  MAX_POSITION_SUBJECT,
  MAX_POSITION_SALARY,
  MAX_POSITION_DURATION,
  MAX_POSITION_LOCATION,
  MAX_POSITION_NOTIFICATION_LINK,
  MAX_POSITION_APPLY_LINK,
  MAX_POSITION_DESCRIPTION,
} from "@/lib/constants";
import { POSITION_TYPES, EMPLOYMENT_TYPES } from "@/lib/academic-positions";
import { getRichTextLength } from "@/lib/html";
import { actionErrorMessage } from "@/lib/utils";
import type { AcademicPositionWithAuthor } from "@/types/cards";
import { upsertToList } from "@/utils/cacheMutation";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { TextField } from "@/components/ui/TextField";
import {
  POSITION_TYPE_TIP,
  EMPLOYMENT_TYPE_TIP,
  POSITION_TITLE_TIP,
  POSITION_INSTITUTION_TIP,
  POSITION_DEPARTMENT_TIP,
  POSITION_SUBJECT_TIP,
  POSITION_SALARY_TIP,
  POSITION_DURATION_TIP,
  POSITION_START_DATE_TIP,
  POSITION_LOCATION_TIP,
  POSITION_REMOTE_TIP,
  POSITION_DEADLINE_TIP,
  POSITION_ROLLING_TIP,
  POSITION_DESCRIPTION_TIP,
  POSITION_NOTIFICATION_LINK_TIP,
  POSITION_APPLY_LINK_TIP,
} from "@/constants/tooltips";

export type AcademicPositionFormValues = {
  title: string;
  institution: string;
  department: string;
  subject: string;
  positionType: string;
  employmentType: string;
  salaryOrStipend: string;
  contractDuration: string;
  durationValue: string;
  durationUnit: string;
  startDate: string;
  location: string;
  isRemote: boolean;
  deadline: string;
  isRolling: boolean;
  description: string;
  notificationLink: string;
  applyLink: string;
  imageUrl: string;
};

export default function AcademicPositionForm({
  mode,
  academicPositionId,
  initialValues,
}: {
  mode: "create" | "edit";
  academicPositionId?: string;
  initialValues?: Partial<AcademicPositionFormValues>;
}) {
  const initial = {
    title: initialValues?.title ?? "",
    institution: initialValues?.institution ?? "",
    department: initialValues?.department ?? "",
    subject: initialValues?.subject ?? "",
    positionType: initialValues?.positionType ?? "POSTDOC",
    employmentType: initialValues?.employmentType ?? "OTHER",
    salaryOrStipend: initialValues?.salaryOrStipend ?? "",
    contractDuration: initialValues?.contractDuration ?? "",
    durationValue: initialValues?.durationValue ?? "",
    durationUnit: initialValues?.durationUnit ?? "",
    startDate: initialValues?.startDate ?? "",
    location: initialValues?.location ?? "",
    isRemote: initialValues?.isRemote ?? false,
    deadline: initialValues?.deadline ?? "",
    isRolling: initialValues?.isRolling ?? false,
    description: initialValues?.description ?? "",
    notificationLink: initialValues?.notificationLink ?? "",
    applyLink: initialValues?.applyLink ?? "",
    imageUrl: initialValues?.imageUrl ?? "",
  };

  const draftKey = mode === "edit" ? null : "draft_position_create";
  const [draftFields, updateDraftField, resetDraft] = useFormDraft(
    draftKey,
    initial,
  );

  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();

  const { mutate: create, isPending: isCreating } = useMutation({
    mutationFn: createAcademicPosition,
    onSuccess: (result) => {
      if (result.success && result.data) {
        toast("Academic position posted successfully!", "success");
        upsertToList<AcademicPositionWithAuthor>(
          queryClient,
          ["academicPositions"],
          result.data as AcademicPositionWithAuthor,
          "create",
        );
        resetDraft();
        router.push('/academic-positions');
      } else {
        toast(actionErrorMessage(result, "Failed to post this position."), "error");
      }
    },
    onError: (error) => {
      toast(error.message, "error");
    },
  });

  const { mutate: update, isPending: isUpdating } = useMutation({
    mutationFn: (data: { formData: FormData, academicPositionId: string }) => updateAcademicPosition(data.formData, data.academicPositionId),
    onSuccess: (result) => {
      if (result?.success && result?.data) {
        const updatedPosition = result.data as AcademicPositionWithAuthor;
        toast("Academic position updated successfully!", "success");

        // Update list cache across every cached variant (e.g. `["academicPositions", ""]`,
        // `["academicPositions", "remote"]`) — the captured `q` goes stale after navigation.
        upsertToList<AcademicPositionWithAuthor>(
          queryClient,
          ["academicPositions"],
          updatedPosition,
          "edit",
        );

        // Update detail cache
        queryClient.setQueryData(['academicPosition', updatedPosition.id], updatedPosition);
        
        router.push(`/academic-positions/${updatedPosition.id}`);
      } else {
        toast(actionErrorMessage(result, "Failed to update this position."), "error");
      }
    },
    onError: (error) => {
      toast(error.message, "error");
    },
  });

  const today = getTodayString();

  const isDescriptionOverLimit =
    getRichTextLength(draftFields.description) > MAX_POSITION_DESCRIPTION;
  const isFormOverLimit = isDescriptionOverLimit;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isFormOverLimit) return;

    const formData = new FormData(e.currentTarget);

    if (mode === "edit" && academicPositionId) {
      update({ formData, academicPositionId });
    } else {
      create(formData);
    }
  }

  const isPending = isCreating || isUpdating;

return (
    <form
      onSubmit={onSubmit}
      className="sb-surface-strong flex flex-col gap-5 p-4 sm:p-6 md:p-10"
    >
         <CautionNote />
      <TextField
        id="position-title"
        name="title"
        label="Position Title"
        tip={POSITION_TITLE_TIP}
        placeholder="e.g., Assistant Professor (Contractual)"
        required
        maxLength={MAX_POSITION_TITLE}
        value={draftFields.title}
        onValueChange={(value) => updateDraftField("title", value)}
        disabled={isPending}
      />

      <div>
        <FieldLabel tip={POSITION_TYPE_TIP}>Position Type</FieldLabel>
        <Select
          name="positionType"
          className="sb-input"
          value={draftFields.positionType}
          onChange={(e) => updateDraftField("positionType", e.target.value)}
          disabled={isPending}
        >
          {POSITION_TYPES.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </Select>
      </div>

      <div>
        <FieldLabel tip={EMPLOYMENT_TYPE_TIP}>Employment Type</FieldLabel>
        <Select
          name="employmentType"
          className="sb-input"
          value={draftFields.employmentType}
          onChange={(e) => updateDraftField("employmentType", e.target.value)}
          disabled={isPending}
        >
          {EMPLOYMENT_TYPES.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </Select>
      </div>

      <TextField
        id="position-institution"
        name="institution"
        label="Institution / College"
        tip={POSITION_INSTITUTION_TIP}
        placeholder="e.g., Delhi University"
        required
        maxLength={MAX_POSITION_INSTITUTION}
        value={draftFields.institution}
        onValueChange={(value) => updateDraftField("institution", value)}
        disabled={isPending}
      />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <TextField
          id="position-department"
          name="department"
          label="Department"
          optional
          tip={POSITION_DEPARTMENT_TIP}
          placeholder="e.g., Department of Physics"
          maxLength={MAX_POSITION_DEPARTMENT}
          value={draftFields.department}
          onValueChange={(value) => updateDraftField("department", value)}
          disabled={isPending}
        />

        <TextField
          id="position-subject"
          name="subject"
          label="Research Group / Supervisor"
          optional
          tip={POSITION_SUBJECT_TIP}
          placeholder="e.g., Quantum Optics"
          maxLength={MAX_POSITION_SUBJECT}
          value={draftFields.subject}
          onValueChange={(value) => updateDraftField("subject", value)}
          disabled={isPending}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <TextField
          id="position-salary"
          name="salaryOrStipend"
          label="Salary / Stipend"
          optional
          tip={POSITION_SALARY_TIP}
          placeholder="e.g., ₹362,000/month + airfare + settling-in allowance"
          maxLength={MAX_POSITION_SALARY}
          value={draftFields.salaryOrStipend}
          onValueChange={(value) => updateDraftField("salaryOrStipend", value)}
          disabled={isPending}
        />

        <TextField
          id="position-contract-duration"
          name="contractDuration"
          label="Contract Duration"
          optional
          tip={POSITION_DURATION_TIP}
          placeholder="e.g., 1 year, extendable by 2 more years"
          maxLength={MAX_POSITION_DURATION}
          value={draftFields.contractDuration}
          onValueChange={(value) => updateDraftField("contractDuration", value)}
          disabled={isPending}
        />

        <TextField
          id="position-location"
          name="location"
          label="Location"
          optional
          tip={POSITION_LOCATION_TIP}
          placeholder="e.g., Cambridge, United Kingdom"
          maxLength={MAX_POSITION_LOCATION}
          value={draftFields.location}
          onValueChange={(value) => updateDraftField("location", value)}
          disabled={isPending}
        />

        <div>
          <FieldLabel htmlFor="position-start-date" optional tip={POSITION_START_DATE_TIP}>
            Start Date
          </FieldLabel>
          <input
            id="position-start-date"
            type="date"
            name="startDate"
            className="sb-input"
            value={draftFields.startDate}
            onChange={(e) => updateDraftField("startDate", e.target.value)}
            disabled={isPending}
          />
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          name="isRemote"
          className="h-4 w-4 rounded border-slate-300"
          checked={draftFields.isRemote}
          onChange={(e) => updateDraftField("isRemote", e.target.checked)}
          disabled={isPending}
        />
        Remote / online position
        <InfoTooltip message={POSITION_REMOTE_TIP} />
      </label>

      <div>
        <FieldLabel htmlFor="position-deadline" tip={POSITION_DEADLINE_TIP}>
          Last Date to Apply
        </FieldLabel>
        <input
          id="position-deadline"
          type="date"
          name="deadline"
          className="sb-input"
          required={!draftFields.isRolling}
          min={today}
          value={draftFields.deadline}
          onChange={(e) => updateDraftField("deadline", e.target.value)}
          disabled={isPending || draftFields.isRolling}
        />
      </div>

      <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          name="isRolling"
          className="h-4 w-4 rounded border-slate-300"
          checked={draftFields.isRolling}
          onChange={(e) => {
            updateDraftField("isRolling", e.target.checked);
            if (e.target.checked) updateDraftField("deadline", "");
          }}
          disabled={isPending}
        />
        Rolling applications (no fixed closing date)
        <InfoTooltip message={POSITION_ROLLING_TIP} />
      </label>

      <div>
        <FieldLabel optional tip="Main image shown on the position list card and detail page header.">
          Cover Image
        </FieldLabel>
        <ContentImageUploadField
          kind="position-cover"
          value={draftFields.imageUrl}
          onChange={(url) => updateDraftField("imageUrl", url)}
        />
        <input type="hidden" name="coverImageUrl" value={draftFields.imageUrl} />
      </div>

      <div>
        <FieldLabel tip={POSITION_DESCRIPTION_TIP}>
          Details (Qualifications, Responsibilities)
        </FieldLabel>
        <Editor
          value={draftFields.description}
          onChange={(data) => updateDraftField("description", data)}
          maxLength={MAX_POSITION_DESCRIPTION}
        />
        <input
          type="hidden"
          name="description"
          value={draftFields.description}
        />
      </div>

      <TextField
        id="position-notification-link"
        name="notificationLink"
        label="Official Advertisement link"
        tip={POSITION_NOTIFICATION_LINK_TIP}
        type="url"
        pattern="https?://.+"
        placeholder="https://institution.org/jobs/advt-2026.pdf"
        required
        maxLength={MAX_POSITION_NOTIFICATION_LINK}
        value={draftFields.notificationLink}
        onValueChange={(value) => updateDraftField("notificationLink", value)}
        disabled={isPending}
      />

      <TextField
        id="position-apply-link"
        name="applyLink"
        label="Application Link / Email"
        tip={POSITION_APPLY_LINK_TIP}
        type="text"
        placeholder="https://recruitment.portal or hr@inst.edu"
        required
        maxLength={MAX_POSITION_APPLY_LINK}
        value={draftFields.applyLink}
        onValueChange={(value) => updateDraftField("applyLink", value)}
        disabled={isPending}
      />

      <div className="mt-2 flex justify-end gap-3">
        <FormCancelButton />
        <SubmitBtnWithAuth
          className="sb-button-accent"
          disabled={isPending || isFormOverLimit}
          loadingText={mode === "edit" ? "Saving..." : "Posting..."}
        >
          {mode === "edit" ? "Save Changes" : "Post Position"}
        </SubmitBtnWithAuth>
      </div>
    </form>
  );
}
