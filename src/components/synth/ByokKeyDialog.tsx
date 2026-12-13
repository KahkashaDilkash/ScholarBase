"use client";

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { MAX_SYNTH_GEMINI_KEY } from "@/lib/synth/constants";
import { readByokKey, writeByokKey } from "@/lib/synth/byok";

/**
 * The one Gemini BYOK editor, shared by the `/synth` dashboard quota badge and
 * the extraction matrix. Mirrors the Shield AI rewriter: choose ScholarBase's
 * shared key or your own, and the key lives only in this browser.
 */
export function ByokKeyDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (key: string) => void;
}) {
  const [mode, setMode] = useState<"shared" | "byok">("shared");
  const [key, setKey] = useState("");

  useEffect(() => {
    if (!open) return;
    const saved = readByokKey();
    setKey(saved);
    setMode(saved ? "byok" : "shared");
  }, [open]);

  const save = () => {
    if (mode === "shared") {
      writeByokKey("");
      onSaved?.("");
    } else {
      writeByokKey(key);
      onSaved?.(key.trim());
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      label="Gemini API key"
      className="m-auto w-[calc(100%-1.5rem)] max-w-md rounded-3xl border border-slate-200 p-0 dark:border-slate-800"
    >
      <div className="space-y-3 bg-white p-5 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-amber-500" />
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Gemini Key for AI Extraction
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("shared")}
            aria-pressed={mode === "shared"}
            className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold sm:text-sm ${
              mode === "shared"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            ScholarBase key
          </button>
          <button
            type="button"
            onClick={() => setMode("byok")}
            aria-pressed={mode === "byok"}
            className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold sm:text-sm ${
              mode === "byok"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            My own key
          </button>
        </div>

        {mode === "byok" ? (
          <>
            <label
              htmlFor="synth-gemini-api-key"
              className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-100"
            >
              Gemini API key
              <InfoTooltip message="Your key is sent to ScholarBase only to proxy this extraction request to Gemini. It is not stored in your account or review project. Google applies your account's own limits and billing." />
            </label>
            <input
              id="synth-gemini-api-key"
              type="password"
              autoComplete="off"
              maxLength={MAX_SYNTH_GEMINI_KEY}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="AIza..."
              className="sb-input text-sm!"
            />
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {key.length}/{MAX_SYNTH_GEMINI_KEY} characters
            </div>
            <details className="text-xs leading-5 text-slate-600 dark:text-slate-300">
              <summary className="cursor-pointer font-semibold">
                How to get a Gemini API key
              </summary>
              <p className="mt-1">
                Sign in to{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  Google AI Studio
                </a>
                , create an API key, then paste it here. Check your Google plan,
                usage limits, and billing first: free access can vary by region,
                and charges may apply.
              </p>
            </details>
          </>
        ) : (
          <p className="text-xs leading-5 text-slate-600 dark:text-slate-300 sm:text-sm">
            Uses ScholarBase&apos;s shared Gemini quota. Choose your own key to
            use your Google AI Studio account instead.
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 sm:text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white dark:bg-sky-600 sm:text-sm"
          >
            Save Key
          </button>
        </div>
      </div>
    </Dialog>
  );
}
