import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { startMockAttempt } from "@/app/actions/exam-prep";
import { buildNoindexMetadata } from "@/lib/seo";
import { CbtMockEngine } from "@/components/exam-prep/CbtMockEngine";

export const metadata: Metadata = buildNoindexMetadata("Timed CBT Mock");

export default async function CbtMockPaperPage({
  params,
}: {
  params: Promise<{ paperId: string }>;
}) {
  const { paperId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/login?next=/learn/mock/${paperId}`);
  }

  const started = await startMockAttempt({
    paperId,
    mode: "PYQ_PAPER",
  });

  if (!started.success || !started.data) {
    return (
      <main className="mx-auto max-w-xl py-12 text-center">
        <h1 className="text-xl font-bold">Unable to start CBT Mock</h1>
        <p className="mt-2 text-sm text-slate-600">{started.error}</p>
        <Link
          href="/learn?tab=mocks"
          className="mt-4 inline-block rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white"
        >
          Back to CBT Mocks
        </Link>
      </main>
    );
  }

  return (
    <main className="px-2 py-4 sm:px-4">
      <CbtMockEngine
        attemptId={started.data.attemptId}
        title={started.data.title}
        durationLimitSeconds={started.data.durationLimitSeconds}
        questions={started.data.questions}
        sessionKey={`paper-${paperId}`}
      />
    </main>
  );
}
