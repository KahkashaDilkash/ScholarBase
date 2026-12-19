import { readLocalByokKey, writeLocalByokKey } from "@/lib/byok";

const BYOK_STORAGE_KEY = "scholarsynth_byok_gemini_key";

/** Read the user's browser-local Gemini key (never sent anywhere but the API call). */
export function readByokKey(): string {
  return readLocalByokKey(BYOK_STORAGE_KEY);
}

/** Persist (or clear, when blank) the browser-local Gemini key. */
export function writeByokKey(value: string): void {
  writeLocalByokKey(BYOK_STORAGE_KEY, value);
}
