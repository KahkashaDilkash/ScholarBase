import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import prisma from "@/lib/db";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES } from "@/constants/seo";
import { resolveLearnBackLink, withReturnTo } from "@/lib/exam-prep/navigation";
import { EXAM_TYPE_LABELS } from "@/lib/exam-prep/syllabus";
import { createCachedValue } from "@/lib/tri-split/cache";

const loadExamSubjectBySlugCached = createCachedValue(
  "learn-subject-detail",
  async (subjectSlug: string) =>
    prisma.examSubject.findUnique({
      where: { slug: subjectSlug },
      include: {
        // Uses materialized `questionCount` scalars — zero relational `_count`.
        units: {
          orderBy: { unitNumber: "asc" },
        },
        papers: {
          where: { isPublished: true },
          orderBy: [{ year: "desc" }, { createdAt: "desc" }],
          take: 12,
        },
      },
    }),
);

const getExamSubjectBySlug = cache(async (subjectSlug: string) =>
  loadExamSubjectBySlugCached(subjectSlug),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ subjectSlug: string }>;
}): Promise<Metadata> {
  const { subjectSlug } = await params;
  const subject = await getExamSubjectBySlug(subjectSlug);
  if (!subject) {
    return buildMetadata({
      title: "Subject Syllabus",
      description: "Exam syllabus and unit-wise practice.",
      path: `/learn/subjects/${subjectSlug}`,
    });
  }
  const examLabel = EXAM_TYPE_LABELS[subject.examType];
  return buildMetadata({
    title: `${examLabel} ${subject.name} (Code ${subject.code}) — Unit-wise PYQs & Syllabus`,
    description: `Practice unit-wise previous year questions, explanations, and timed CBT mocks for ${examLabel} ${subject.name}.`,
    path: `/learn/subjects/${subjectSlug}`,
    section: SEO_PAGES.learn.section,
  });
}

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export default async function SubjectSyllabusHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ subjectSlug: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const [{ subjectSlug }, { returnTo }] = await Promise.all([
    params,
    searchParams,
  ]);
  const subject = await getExamSubjectBySlug(subjectSlug);

  if (!subject) notFound();

  const backLink = resolveLearnBackLink(
    returnTo,
    `/learn?tab=questions&subject=${subject.slug}`,
    "Back to Learning Zone",
  );
  const currentSubjectUrl = `/learn/subjects/${subject.slug}`;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-8 py-6 sm:py-8">
      <header className="space-y-2">
        <Link
          href={backLink.href}
          className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          prefetch={false}
        >
          ← {backLink.label}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {EXAM_TYPE_LABELS[subject.examType]} · Code {subject.code}
            </p>
            <h1 className="wrap-anywhere text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl">
              {subject.name}
            </h1>
          </div>
          <Link
            href={`/learn/mock/practice?subjectId=${subject.id}&count=25`}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            prefetch={false}
          >
            Start 25Q Timed Drill
          </Link>
        </div>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-950 dark:text-white">
          10 Syllabus Units
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {subject.units.map((unit) => (
            <article
              key={unit.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    Unit {unit.unitNumber}
                  </span>
                  <span>{countLabel(unit.questionCount, "PYQ")}</span>
                </div>
                <h3 className="mt-1 text-base font-semibold text-slate-950 dark:text-white">
                  {unit.title}
                </h3>
                {unit.topics.length > 0 ? (
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                    {unit.topics.join(" · ")}
                  </p>
                ) : null}
              </div>

              <div className="mt-4 flex items-center gap-2">
                <Link
                  href={`/learn?tab=questions&subject=${subject.slug}&unit=${unit.slug}`}
                  className="flex-1 rounded-xl border border-slate-200 py-1.5 text-center text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                  prefetch={false}
                >
                  Browse PYQs ({unit.questionCount})
                </Link>
                <Link
                  href={`/learn/mock/practice?subjectId=${subject.id}&unitId=${unit.id}&count=15`}
                  className="rounded-xl bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                  prefetch={false}
                >
                  Timed Drill
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {subject.papers.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">
            Solved Previous Year Papers
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {subject.papers.map((paper) => (
              <Link
                key={paper.id}
                href={withReturnTo(`/learn/papers/${paper.slug}`, currentSubjectUrl)}
                className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900"
                prefetch={false}
              >
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  {paper.title}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {countLabel(paper.questionCount, "question")} · {paper.durationMinutes} min ·{" "}
                  {countLabel(paper.attemptCount, "CBT attempt")}
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
