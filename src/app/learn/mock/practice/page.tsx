import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { startMockAttempt } from "@/app/actions/exam-prep";
import { buildNoindexMetadata } from "@/lib/seo";
import { CbtMockEngine } from "@/components/exam-prep/CbtMockEngine";

export const metadata: Metadata = buildNoindexMetadata("Custom Timed CBT Drill");

export default async function CustomPracticeMockPage({
  searchParams,
}: {
  searchParams: Promise<{
    subjectId?: string;
    unitId?: string;
    count?: string;
    fresh?: string;
  }>;
}) {
  const qs = await searchParams;
  const user = await getCurrentUser();

  const nextParams = new URLSearchParams();
  if (qs.subjectId) nextParams.set("subjectId", qs.subjectId);
  if (qs.unitId) nextParams.set("unitId", qs.unitId);
  if (qs.count) nextParams.set("count", qs.count);

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/learn/mock/practice?${nextParams.toString()}`)}`);
  }

  const count = Math.min(Math.max(Number(qs.count) || 25, 5), 100);
  const started = await startMockAttempt({
    subjectId: qs.subjectId || null,
    unitId: qs.unitId || null,
    mode: "UNIT_PRACTICE",
    questionCount: count,
    fresh: qs.fresh === "1",
  });

  if (!started.success || !started.data) {
    return (
      <main className="mx-auto max-w-xl py-12 text-center">
        <h1 className="text-xl font-bold">No Questions Found</h1>
        <p className="mt-2 text-sm text-slate-600">{started.error}</p>
        <Link
          href="/learn?tab=mocks"
          className="mt-4 inline-block rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white"
          prefetch={false}
        >
          Back to CBT Mocks
        </Link>
      </main>
    );
  }

  const sessionKey = `practice-${qs.subjectId ?? "all"}-${qs.unitId ?? "all"}-${count}`;

  return (
    <main className="px-2 py-4 sm:px-4">
      <CbtMockEngine
        attemptId={started.data.attemptId}
        title={started.data.title}
        durationLimitSeconds={started.data.durationLimitSeconds}
        questions={started.data.questions}
        sessionKey={sessionKey}
      />
    </main>
  );
}
