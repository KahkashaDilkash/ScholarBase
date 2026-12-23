"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/Select";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { CharacterCounter } from "@/components/ui/CharacterCounter";
import { TextField } from "@/components/ui/TextField";
import { CautionNote } from "@/components/ui/CautionNote";
import { Editor } from "@/components/ui/Editor";
import { FormCancelButton } from "@/components/ui/FormCancelButton";
import { SubmitBtnWithAuth } from "@/components/ui/SubmitBtnWithAuth";
import { createExamQuestion, updateExamQuestion } from "@/app/actions/exam-prep";
import { uploadContentImageAction } from "@/app/actions/content-images";
import { useToast } from "@/components/ui/Toast";
import { getRichTextLength } from "@/lib/html";
import {
  MAX_QUESTION_EXPLANATION,
  MAX_QUESTION_STEM,
  MAX_QUESTION_TOPIC,
} from "@/lib/constants";

interface SubjectOption {
  id: string;
  name: string;
  slug: string;
  examType: string;
  paperKind: string;
  units: Array<{ id: string; unitNumber: number; title: string }>;
}

export interface QuestionComposerInitial {
  id: string;
  slug: string;
  subjectId: string;
  unitId?: string | null;
  questionType: string;
  topic?: string | null;
  stem: string;
  options: Array<{ id: string; label: string; text: string }>;
  correctOptionIds: string[];
  answerStatus?: "SINGLE" | "MULTIPLE" | "DROPPED" | "UNANSWERED";
  explanation?: string | null;
}

export function QuestionComposer({
  subjects,
  initialQuestion,
  cancelHref,
}: {
  subjects: SubjectOption[];
  initialQuestion?: QuestionComposerInitial;
  cancelHref?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const isEditing = Boolean(initialQuestion);

  const [subjectId, setSubjectId] = useState(
    initialQuestion?.subjectId ?? subjects[0]?.id ?? "",
  );
  const selectedSubject = subjects.find((s) => s.id === subjectId);
  const [unitId, setUnitId] = useState(initialQuestion?.unitId ?? "");
  const [questionType, setQuestionType] = useState(
    initialQuestion?.questionType ?? "SINGLE_CHOICE",
  );
  const [topic, setTopic] = useState(initialQuestion?.topic ?? "");
  const [stem, setStem] = useState(initialQuestion?.stem ?? "");

  const [options, setOptions] = useState(
    initialQuestion?.options?.length
      ? initialQuestion.options
      : [
          { id: "1", label: "1", text: "" },
          { id: "2", label: "2", text: "" },
          { id: "3", label: "3", text: "" },
          { id: "4", label: "4", text: "" },
        ],
  );
  const [correctOptionIds, setCorrectOptionIds] = useState<string[]>(
    initialQuestion?.correctOptionIds ?? [],
  );
  const [explanation, setExplanation] = useState(initialQuestion?.explanation ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{
    stem?: string;
    options?: string;
    correct?: string;
  }>({});
  const stemFieldRef = useRef<HTMLDivElement>(null);
  const optionsFieldRef = useRef<HTMLDivElement>(null);

  const handleInlineImageUpload = async (
    formData: FormData,
  ): Promise<string | null> => {
    const data = await uploadContentImageAction(formData, "exam-question-inline");
    if ("success" in data) {
      toast(data.message, "error");
      return null;
    }
    return data.url;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate in visual order (stem → options → correct key) and surface the
    // first problem inline instead of relying on native tooltips that skip the
    // ProseMirror stem entirely.
    const stemLength = getRichTextLength(stem);
    const filledOptions = options.filter((o) => o.text.trim().length > 0);
    const validCorrectIds = correctOptionIds.filter((id) =>
      filledOptions.some((o) => o.id === id),
    );
    const nextErrors: typeof errors = {};

    if (stemLength < 10) {
      nextErrors.stem = "Question stem must be at least 10 characters.";
    } else if (stemLength > MAX_QUESTION_STEM) {
      nextErrors.stem = `Question stem exceeds ${MAX_QUESTION_STEM} characters.`;
    }
    if (filledOptions.length === 1) {
      nextErrors.options =
        "Provide at least 2 options for an MCQ, or leave options blank to ask an open question.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (nextErrors.stem) {
        stemFieldRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (nextErrors.options || nextErrors.correct) {
        optionsFieldRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    const answerStatus: "SINGLE" | "MULTIPLE" | "UNANSWERED" =
      filledOptions.length < 2 || validCorrectIds.length === 0
        ? "UNANSWERED"
        : validCorrectIds.length > 1
          ? "MULTIPLE"
          : "SINGLE";

    setErrors({});
    setSubmitting(true);
    try {
      const payload = {
        subjectId,
        unitId: unitId || null,
        examType: selectedSubject?.examType ?? "UGC_NET",
        paperKind: selectedSubject?.paperKind ?? "PAPER_2",
        questionType,
        topic: topic.trim() || null,
        stem,
        options: filledOptions,
        correctOptionIds: answerStatus === "UNANSWERED" ? [] : validCorrectIds,
        answerStatus,
        explanation: getRichTextLength(explanation) > 0 ? explanation : null,
      };
      const res = initialQuestion
        ? await updateExamQuestion({ ...payload, questionId: initialQuestion.id })
        : await createExamQuestion(payload);
      if (!res.success || !res.data) {
        toast(res.error || "Failed to save question.", "error");
        return;
      }
      toast(
        isEditing
          ? "Question updated."
          : "Question published to the Question Bank!",
        "success",
      );
      router.push(`/learn/questions/${res.data.slug}`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const stemCharCount = getRichTextLength(stem);
  const explanationCharCount = getRichTextLength(explanation);

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="sb-surface-strong flex flex-col gap-5 p-4 sm:p-6 md:p-10"
    >
      <CautionNote />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <FieldLabel
            htmlFor="q-subject"
            tip="Choose Paper 1 (common to all subjects) or Paper 2 (Commerce / Management)."
          >
            Subject
          </FieldLabel>
          <Select
            id="q-subject"
            className="sb-input"
            required
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setUnitId("");
            }}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <FieldLabel
            htmlFor="q-unit"
            optional
            tip="Tagging the official UGC-NET syllabus unit enables unit-wise practice and Google indexing."
          >
            Syllabus Unit
          </FieldLabel>
          <Select
            id="q-unit"
            className="sb-input"
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
          >
            <option value="">Select unit (recommended)</option>
            {(selectedSubject?.units ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                Unit {u.unitNumber}: {u.title}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <FieldLabel htmlFor="q-type">Question Format</FieldLabel>
          <Select
            id="q-type"
            className="sb-input"
            value={questionType}
            onChange={(e) => setQuestionType(e.target.value)}
          >
            <option value="SINGLE_CHOICE">Single Choice</option>
            <option value="MULTI_STATEMENT">Multiple Statements (A, B, C, D only)</option>
            <option value="ASSERTION_REASON">Assertion &amp; Reason</option>
            <option value="MATCH_THE_FOLLOWING">Match LIST-I with LIST-II</option>
            <option value="SEQUENCE_ORDER">Chronological / Sequence Order</option>
            <option value="DATA_INTERPRETATION">Data Interpretation</option>
            <option value="MULTIPLE_ANSWER">Multiple Answer (MSQ)</option>
            <option value="NUMERIC_ENTRY">Numerical Answer (NAT)</option>
          </Select>
        </div>

        <TextField
          id="q-topic"
          name="topic"
          label="Topic"
          optional
          maxLength={MAX_QUESTION_TOPIC}
          value={topic}
          onValueChange={setTopic}
          placeholder="e.g., Mann-Whitney U Test, Modigliani-Miller Hypothesis"
        />
      </div>

      <div className="space-y-1.5" ref={stemFieldRef}>
        <FieldLabel
          tip="Use the editor toolbar for bold, lists, tables (Match LIST-I / LIST-II), or inline images."
        >
          Question Stem
        </FieldLabel>
        <Editor
          value={stem}
          onChange={(value) => {
            setStem(value);
            if (errors.stem) setErrors((prev) => ({ ...prev, stem: undefined }));
          }}
          maxLength={MAX_QUESTION_STEM}
          showCharCount={false}
          className="max-h-80"
          scrollable
          onImageUpload={handleInlineImageUpload}
        />
        <CharacterCounter value={stemCharCount} max={MAX_QUESTION_STEM} />
        {errors.stem ? (
          <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            {errors.stem}
          </p>
        ) : null}
      </div>

      <div className="space-y-3" ref={optionsFieldRef}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldLabel
            optional
            tip="Add MCQ options and click a badge (1–4) to mark the official answer, or leave unmarked/blank to ask the community for an answer."
          >
            Answer Options
          </FieldLabel>
          {correctOptionIds.length > 0 ? (
            <button
              type="button"
              onClick={() => setCorrectOptionIds([])}
              className="text-xs font-semibold text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
            >
              Clear answer key (ask community)
            </button>
          ) : null}
        </div>
        {options.map((opt) => {
          const isCorrect = correctOptionIds.includes(opt.id);
          return (
            <div key={opt.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCorrectOptionIds((prev) =>
                    prev.includes(opt.id) ? [] : [opt.id],
                  );
                  if (errors.correct) {
                    setErrors((prev) => ({ ...prev, correct: undefined }));
                  }
                }}
                aria-label={`Mark option ${opt.label} as correct`}
                aria-pressed={isCorrect}
                className={`h-9 w-9 shrink-0 rounded-xl border text-xs font-bold transition-colors ${
                  isCorrect
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                ({opt.label})
              </button>
              <input
                type="text"
                maxLength={2000}
                value={opt.text}
                onChange={(e) => {
                  const val = e.target.value;
                  setOptions((prev) =>
                    prev.map((item) =>
                      item.id === opt.id ? { ...item, text: val } : item,
                    ),
                  );
                  if (errors.options) {
                    setErrors((prev) => ({ ...prev, options: undefined }));
                  }
                }}
                placeholder={`Option (${opt.label}) text (optional)`}
                className="sb-input min-w-0 flex-1"
              />
            </div>
          );
        })}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {correctOptionIds.length > 0 &&
          options.filter((o) => o.text.trim().length > 0).length >= 2
            ? `Answer key marked: Option (${correctOptionIds.join(", ")}) — eligible for CBT mocks & drills.`
            : "No answer key selected — publishes as “Needs Answer” for peer solutions (excluded from CBT mocks)."}
        </p>
        {errors.options ? (
          <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            {errors.options}
          </p>
        ) : null}
        {errors.correct ? (
          <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            {errors.correct}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <FieldLabel
          optional
          tip="Explain why the right option is correct and briefly why the other options are incorrect."
        >
          Original Explanation
        </FieldLabel>
        <Editor
          value={explanation}
          onChange={setExplanation}
          maxLength={MAX_QUESTION_EXPLANATION}
          showCharCount={false}
          className="max-h-80"
          scrollable
          onImageUpload={handleInlineImageUpload}
        />
        <CharacterCounter
          value={explanationCharCount}
          max={MAX_QUESTION_EXPLANATION}
        />
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <FormCancelButton
          variant="soft"
          href={
            initialQuestion
              ? `/learn/questions/${initialQuestion.slug}`
              : cancelHref ?? "/learn?tab=questions"
          }
        />
        <SubmitBtnWithAuth
          loadingText={isEditing ? "Saving..." : "Publishing..."}
          disabled={submitting}
        >
          {isEditing ? "Save Changes" : "Publish Question"}
        </SubmitBtnWithAuth>
      </div>
    </form>
  );
}
