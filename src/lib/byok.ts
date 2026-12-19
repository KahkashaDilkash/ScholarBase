/**
 * Opt-in browser-local storage helpers for user-supplied BYOK API keys.
 * Keys stored here remain solely in `window.localStorage` on the user's device
 * and are only attached to requests the user explicitly triggers.
 */
export function readLocalByokKey(storageKey: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(storageKey)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function writeLocalByokKey(storageKey: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = value.trim();
    if (trimmed) window.localStorage.setItem(storageKey, trimmed);
    else window.localStorage.removeItem(storageKey);
  } catch {
    // Storage disabled (private mode): key stays in memory only.
  }
}
