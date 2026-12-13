const BYOK_STORAGE_KEY = "scholarsynth_byok_gemini_key";

/** Read the user's browser-local Gemini key (never sent anywhere but the API call). */
export function readByokKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(BYOK_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

/** Persist (or clear, when blank) the browser-local Gemini key. */
export function writeByokKey(value: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = value.trim();
    if (trimmed) window.localStorage.setItem(BYOK_STORAGE_KEY, trimmed);
    else window.localStorage.removeItem(BYOK_STORAGE_KEY);
  } catch {
    // Storage disabled (private mode): the key simply is not persisted.
  }
}
