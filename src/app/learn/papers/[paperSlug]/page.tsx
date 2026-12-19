import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import prisma from "@/lib/db";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES } from "@/constants/seo";
import { resolveLearnBackLink, withReturnTo } from "@/lib/exam-prep/navigation";
import { plainText } from "@/lib/schema";
import { createCachedValue } from "@/lib/tri-split/cache";

const loadExamPaperBySlugCached = createCachedValue(
  "learn-paper-detail",
  async (paperSlug: string) =>
    prisma.examPaper.findUnique({
      where: { slug: paperSlug, isPublished: true },
      include: {
        subject: { select: { name: true, slug: true } },
        questions: {
          where: { isDeleted: false },
          orderBy: [{ questionNumber: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            slug: true,
            questionNumber: true,
            stem: true,
            topic: true,
            unit: { select: { unitNumber: true, title: true } },
          },
        },
      },
    }),
);

const getExamPaperBySlug = cache(async (paperSlug: string) =>
  loadExamPaperBySlugCached(paperSlug),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ paperSlug: string }>;
}): Promise<Metadata> {
  const { paperSlug } = await params;
  const paper = await getExamPaperBySlug(paperSlug);
  if (!paper) {
    return buildMetadata({
      title: "Solved Paper",
      description: "Previous year solved paper.",
      path: `/learn/papers/${paperSlug}`,
    });
  }
  return buildMetadata({
    title: `${paper.title} — Solved Paper, Answer Key & CBT Mock`,
    description: `Attempt ${paper.title} in NTA CBT mode or review every question with official answers, explanations, and peer discussion.`,
    path: `/learn/papers/${paperSlug}`,
    section: SEO_PAGES.learn.section,
  });
}

export default async function SolvedPaperHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ paperSlug: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const [{ paperSlug }, { returnTo }] = await Promise.all([
    params,
    searchParams,
  ]);
  const paper = await getExamPaperBySlug(paperSlug);

  if (!paper) notFound();

  const backLink = resolveLearnBackLink(
    returnTo,
    `/learn/subjects/${paper.subject.slug}`,
    paper.subject.name,
  );
  const currentPaperUrl = withReturnTo(`/learn/papers/${paper.slug}`, returnTo);

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 py-6 sm:py-8">
      <header className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <Link
          href={backLink.href}
          className="text-xs font-semibold text-slate-500 hover:underline dark:text-slate-400"
          prefetch={false}
        >
          ← {backLink.label}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="wrap-anywhere text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl">
              {paper.title}
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {paper.questionCount || paper.questions.length} Questions · {paper.durationMinutes} Minutes ·{" "}
              {paper.totalMarks} Marks · {paper.attemptCount} Ranked CBT Attempts
            </p>
          </div>
          <Link
            href={`/learn/mock/${paper.id}`}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
            prefetch={false}
          >
            Attempt as Timed CBT Mock
          </Link>
        </div>
      </header>

      <section className="space-y-2.5">
        <h2 className="text-base font-bold text-slate-950 dark:text-white">
          All Questions in This Paper
        </h2>
        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {paper.questions.map((q, idx) => (
            <Link
              key={q.id}
              href={withReturnTo(`/learn/questions/${q.slug}`, currentPaperUrl)}
              className="flex items-start justify-between gap-4 p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
              prefetch={false}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">
                    Q{q.questionNumber ?? idx + 1}
                  </span>
                  {q.unit ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                      Unit {q.unit.unitNumber}: {q.unit.title}
                    </span>
                  ) : null}
                </div>
                <p className="line-clamp-2 text-sm text-slate-700 dark:text-slate-300">
                  {plainText(q.stem, 180)}
                </p>
              </div>
              <span className="shrink-0 text-xs font-semibold text-slate-500">
                Solve →
              </span>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
