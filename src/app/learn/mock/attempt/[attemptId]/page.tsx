import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getMockAttemptResultAndLeaderboard } from "@/app/actions/exam-prep";
import { buildNoindexMetadata } from "@/lib/seo";
import { MockResultView } from "@/components/exam-prep/MockResultView";

export const metadata: Metadata = buildNoindexMetadata("CBT Mock Result & Leaderboard");

export default async function MockAttemptResultPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const { attemptId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=/learn/mock/attempt/${attemptId}`);
  }

  const result = await getMockAttemptResultAndLeaderboard(attemptId).catch(() => null);
  if (!result) {
    notFound();
  }

  return (
    <MockResultView
      attempt={result.attempt}
      rankSummary={result.rankSummary}
      leaderboard={result.leaderboard}
    />
  );
}
