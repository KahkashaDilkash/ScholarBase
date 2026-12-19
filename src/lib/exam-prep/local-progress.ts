export type LocalPracticeStatus = "attempted" | "solved" | "revise";

export function practiceStorageKey(userId?: string | null): string {
  return `sb:exam-prep:practice:${userId ?? "anon"}`;
}

export function readPracticeStatus(
  storageKey: string,
  questionId: string,
): LocalPracticeStatus | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, LocalPracticeStatus>;
    const val = parsed?.[questionId];
    return val === "attempted" || val === "solved" || val === "revise" ? val : null;
  } catch {
    return null;
  }
}

export function writePracticeStatus(
  storageKey: string,
  questionId: string,
  status: LocalPracticeStatus | null,
): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed: Record<string, LocalPracticeStatus> = raw ? JSON.parse(raw) : {};
    if (status === null) {
      delete parsed[questionId];
    } else {
      parsed[questionId] = status;
    }
    window.localStorage.setItem(storageKey, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota / private-mode errors cleanly.
  }
}

