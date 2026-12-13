"use client";

import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { useState } from "react";

import { CharacterCounter } from "@/components/ui/CharacterCounter";
import { FieldLabel } from "@/components/ui/FieldLabel";

type SharedProps = {
  label: string;
  /** Marks the field as optional in the visible label. */
  optional?: boolean;
  /** Explains the field in a tooltip. Omit when the label is self-explanatory. */
  tip?: string;
  /** Hard limit. The counter only renders when this is set. */
  maxLength?: number;
  /** Validation message shown under the field. */
  error?: string;
  id: string;
  name: string;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
};

type InputProps = SharedProps & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "value" | "defaultValue" | "maxLength" | "onChange"> & { as?: "input" };
type TextareaProps = SharedProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "name" | "value" | "defaultValue" | "maxLength" | "onChange"> & { as: "textarea" };

export function TextField(props: InputProps | TextareaProps) {
  const { label, optional, tip, maxLength, error, id, name, defaultValue = "", value, onValueChange, as = "input", className = "", ...fieldProps } = props;
  const isRequired = "required" in fieldProps && Boolean(fieldProps.required);
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const currentValue = value ?? uncontrolledValue;
  const handleChange = (nextValue: string) => {
    if (value === undefined) setUncontrolledValue(nextValue);
    onValueChange?.(nextValue);
  };

  return (
    <div>
      <FieldLabel htmlFor={id} optional={optional} required={isRequired} tip={tip}>
        {label}
      </FieldLabel>
      {as === "textarea" ? (
        <textarea
          {...(fieldProps as Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "name" | "value" | "defaultValue" | "maxLength" | "onChange">)}
          id={id}
          name={name}
          className={["sb-textarea", className].filter(Boolean).join(" ")}
          value={value}
          defaultValue={value === undefined ? defaultValue : undefined}
          maxLength={maxLength}
          aria-invalid={error ? true : fieldProps["aria-invalid"]}
          onChange={(event) => handleChange(event.target.value)}
        />
      ) : (
        <input
          {...(fieldProps as Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "value" | "defaultValue" | "maxLength" | "onChange">)}
          id={id}
          name={name}
          className={["sb-input", className].filter(Boolean).join(" ")}
          value={value}
          defaultValue={value === undefined ? defaultValue : undefined}
          maxLength={maxLength}
          aria-invalid={error ? true : fieldProps["aria-invalid"]}
          onChange={(event) => handleChange(event.target.value)}
        />
      )}
      {maxLength !== undefined ? (
        <CharacterCounter value={currentValue.length} max={maxLength} />
      ) : null}
      {error ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
