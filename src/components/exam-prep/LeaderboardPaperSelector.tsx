"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/Select";
import { FieldLabel } from "@/components/ui/FieldLabel";

interface PaperOption {
  id: string;
  title: string;
  attemptCount: number;
  subject: { name: string };
}

export function LeaderboardPaperSelector({
  papers,
  selectedPaperId,
  subjectSlug,
}: {
  papers: PaperOption[];
  selectedPaperId: string;
  subjectSlug?: string;
}) {
  const router = useRouter();

  const handleChange = (paperId: string) => {
    const qs = new URLSearchParams();
    qs.set("tab", "leaderboards");
    if (subjectSlug) qs.set("subject", subjectSlug);
    if (paperId) qs.set("paper", paperId);
    router.push(`/learn?${qs.toString()}`);
  };

  return (
    <div className="min-w-0 flex-1">
      <FieldLabel
        htmlFor="leaderboard-paper"
        tip="Ranks reflect each scholar's best submitted timed CBT attempt for the selected paper (tie-broken by fastest completion time)."
      >
        Select Ranked Paper
      </FieldLabel>
      <Select
        id="leaderboard-paper"
        value={selectedPaperId}
        disabled={papers.length === 0}
        onChange={(e) => handleChange(e.target.value)}
      >
        {papers.length === 0 ? (
          <option value="">No published papers yet</option>
        ) : (
          papers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.subject.name})
              {p.attemptCount > 0 ? ` — ${p.attemptCount} attempts` : ""}
            </option>
          ))
        )}
      </Select>
    </div>
  );
}
