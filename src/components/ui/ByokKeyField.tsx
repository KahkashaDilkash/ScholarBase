"use client";

import { useEffect } from "react";
import { TextField } from "@/components/ui/TextField";
import { readLocalByokKey, writeLocalByokKey } from "@/lib/byok";

export interface ByokKeyFieldProps {
  id: string;
  name?: string;
  label: string;
  tip: string;
  placeholder: string;
  maxLength: number;
  value: string;
  onValueChange: (value: string) => void;
  /** Optional `localStorage` key enabling the opt-in "Remember on this device" toggle. */
  storageKey?: string;
  remember?: boolean;
  onRememberChange?: (remember: boolean) => void;
  inputClassName?: string;
}

/**
 * Canonical BYOK API key field shared by NetnoKit, Scholar Synth, and Shield.
 *
 * Keys stay strictly in memory by default. Only when the user explicitly opts
 * in via "Remember on this device" is the value saved to browser-local
 * `localStorage` (with a one-click clear button).
 */
export function ByokKeyField({
  id,
  name,
  label,
  tip,
  placeholder,
  maxLength,
  value,
  onValueChange,
  storageKey,
  remember = false,
  onRememberChange,
  inputClassName = "sb-input text-base",
}: ByokKeyFieldProps) {
  useEffect(() => {
    if (!storageKey || !onRememberChange) return;
    const saved = readLocalByokKey(storageKey);
    if (saved) {
      onValueChange(saved);
      onRememberChange(true);
    }
    // Load once on mount for the configured storage key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const handleValueChange = (next: string) => {
    onValueChange(next);
    if (storageKey && remember) {
      writeLocalByokKey(storageKey, next);
    }
  };

  const handleRememberToggle = (checked: boolean) => {
    onRememberChange?.(checked);
    if (storageKey) {
      writeLocalByokKey(storageKey, checked ? value : "");
    }
  };

  const handleClear = () => {
    onValueChange("");
    onRememberChange?.(false);
    if (storageKey) {
      writeLocalByokKey(storageKey, "");
    }
  };

  return (
    <div>
      <TextField
        id={id}
        name={name ?? id}
        label={label}
        tip={tip}
        maxLength={maxLength}
        type="password"
        autoComplete="off"
        value={value}
        onValueChange={handleValueChange}
        placeholder={placeholder}
        className={inputClassName}
      />
      {storageKey && onRememberChange && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => handleRememberToggle(event.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 dark:border-slate-600 dark:accent-slate-100"
            />
            <span>Remember on this device (stored only in your browser)</span>
          </label>
          {(remember || value) && (
            <button
              type="button"
              onClick={handleClear}
              className="font-medium text-slate-700 underline hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
            >
              Clear key
            </button>
          )}
        </div>
      )}
    </div>
  );
}
