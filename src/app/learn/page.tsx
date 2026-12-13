import type { Metadata } from "next";
import Link from "next/link";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES } from "@/constants/seo";
import { createClient } from "@/utils/supabase/server";
import ListPageShell from "@/components/layout/ListPageShell";
import { getTrendingExamQuestions } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";
import {
  getExamPrepLeaderboards,
  getExamQuestions,
  getExamSubjectsWithUnits,
  getPublishedExamPapers,
} from "@/app/actions/exam-prep";
import {
  LearningZoneTabs,
  type LearningZoneTab,
} from "@/components/exam-prep/LearningZoneTabs";
import {
  ExamQuestionCard,
  type ExamQuestionCardData,
} from "@/components/exam-prep/ExamQuestionCard";
import { MockLauncherClient } from "@/components/exam-prep/MockLauncherClient";
import { LeaderboardsView } from "@/components/exam-prep/LeaderboardsView";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.learn.title,
  description: SEO_PAGES.learn.description,
  path: SEO_PAGES.learn.path,
  section: SEO_PAGES.learn.section,
});

type TrendingItem = import("@/types/trending").TrendingItem;

function resolveTab(raw?: string): LearningZoneTab {
  if (raw === "mocks" || raw === "leaderboards" || raw === "trending") {
    return raw;
  }
  return "questions";
}

export default async function LearningZonePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    tab?: string;
    subject?: string;
    unit?: string;
    paper?: string;
  }>;
}) {
  const params = await searchParams;
  const activeTab = resolveTab(params.tab);
  const q = params.q ?? "";
  const supabasePromise = createClient();

  const subjects = await getExamSubjectsWithUnits();
  const activeSubject = subjects.find((s) => s.slug === params.subject);

  return (
    <ListPageShell
      title="Learning Zone"
      description="Free UGC-NET, SET & BET preparation hub — attempt timed CBT mocks and practice unit-wise PYQs with peer explanations."
      addHref="/learn/questions/add"
      addLabel="+ Post Question"
      tab={activeTab === "trending" ? "trending" : "all"}
      enableTrending={true}
      allHref="/learn"
      trendingHref="/learn?tab=trending"
      tabBar={
        <div className="mb-6">
          <LearningZoneTabs activeTab={activeTab} />
        </div>
      }
      trending={
        <AsyncListRegion
          fetcher={async () => {
            const supabase = await supabasePromise;
            const {
              data: { user },
            } = await supabase.auth.getUser();
            const qItems = await getTrendingExamQuestions();
            return {
              items: qItems as unknown as TrendingItem[],
              userId: user?.id,
            };
          }}
        >
          {({ items, userId }) => (
            <TrendingList items={items} currentUserId={userId ?? ""} />
          )}
        </AsyncListRegion>
      }
      all={
        activeTab === "leaderboards" ? (
          <AsyncListRegion
            key={`leaderboards-${params.subject ?? ""}-${params.paper ?? ""}`}
            fetcher={async () => {
              const supabase = await supabasePromise;
              const {
                data: { user },
              } = await supabase.auth.getUser();
              const data = await getExamPrepLeaderboards({
                subjectSlug: params.subject,
                paperId: params.paper,
                viewerId: user?.id ?? null,
              });
              return { data, userId: user?.id ?? null };
            }}
          >
            {({ data, userId }) => (
              <LeaderboardsView
                subjects={subjects}
                activeSubjectSlug={params.subject}
                papers={data.papers}
                selectedPaper={data.selectedPaper}
                paperRankings={data.paperRankings}
                totalParticipants={data.totalParticipants}
                viewerRank={data.viewerRank}
                viewerId={userId}
                contributorRankings={data.contributorRankings}
              />
            )}
          </AsyncListRegion>
        ) : activeTab === "mocks" ? (
          <AsyncListRegion
            key={`mocks-${params.subject ?? ""}`}
            fetcher={async () => {
              const papers = await getPublishedExamPapers({
                subjectSlug: params.subject,
              });
              return { papers };
            }}
          >
            {({ papers }) => (
              <MockLauncherClient subjects={subjects} papers={papers} />
            )}
          </AsyncListRegion>
        ) : (
          <div className="space-y-6">
            {/* Subject & Unit Filter Bar */}
            <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <form action="/learn" method="get" className="flex gap-2">
                <input type="hidden" name="tab" value="questions" />
                {params.subject ? (
                  <input type="hidden" name="subject" value={params.subject} />
                ) : null}
                {params.unit ? (
                  <input type="hidden" name="unit" value={params.unit} />
                ) : null}
                <input
                  type="search"
                  name="q"
                  defaultValue={q}
                  placeholder="Search UGC-NET questions, topics, or keywords..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950"
                >
                  Search
                </button>
                {q ? (
                  <Link
                    href={`/learn?tab=questions${
                      params.subject ? `&subject=${params.subject}` : ""
                    }${params.unit ? `&unit=${params.unit}` : ""}`}
                    className="inline-flex items-center rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    aria-label="Clear search"
                  >
                    Clear
                  </Link>
                ) : null}
              </form>

              <div className="flex flex-wrap gap-1.5">
                <Link
                  href="/learn?tab=questions"
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    !params.subject
                      ? "bg-slate-950 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "border border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  All Subjects
                </Link>
                {subjects.map((subj) => {
                  const selected = params.subject === subj.slug;
                  return (
                    <Link
                      key={subj.id}
                      href={`/learn?tab=questions&subject=${subj.slug}`}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        selected
                          ? "bg-slate-950 text-white dark:bg-slate-100 dark:text-slate-950"
                          : "border border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {subj.name} ({subj._count.questions})
                    </Link>
                  );
                })}
              </div>

              {activeSubject ? (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Link
                    href={`/learn/subjects/${activeSubject.slug}`}
                    className="mr-1 text-xs font-semibold text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                  >
                    Syllabus Hub →
                  </Link>
                  {activeSubject.units.map((u) => {
                    const selected = params.unit === u.slug;
                    return (
                      <Link
                        key={u.id}
                        href={`/learn?tab=questions&subject=${activeSubject.slug}&unit=${u.slug}`}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          selected
                            ? "bg-emerald-600 text-white"
                            : "border border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"
                        }`}
                      >
                        Unit {u.unitNumber}: {u.title}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </section>

            <AsyncListRegion
              key={`questions-${q}-${params.subject ?? ""}-${params.unit ?? ""}-${params.paper ?? ""}`}
              fetcher={async () => {
                const supabase = await supabasePromise;
                const {
                  data: { user },
                } = await supabase.auth.getUser();
                const questions = await getExamQuestions({
                  q,
                  subjectSlug: params.subject,
                  unitSlug: params.unit,
                  paperSlug: params.paper,
                  limit: 15,
                });
                return { questions, userId: user?.id };
              }}
            >
              {({ questions, userId }) =>
                questions.length === 0 ? (
                  <div className="rounded-3xl border border-dashed border-slate-200 bg-white/80 p-10 text-center dark:border-slate-800 dark:bg-slate-900/60">
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                      No practice questions match this filter yet.
                    </p>
                    <Link
                      href="/learn/questions/add"
                      className="mt-3 inline-block rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-950"
                    >
                      + Contribute the first question
                    </Link>
                  </div>
                ) : (
                  <div className="flex flex-col gap-5">
                    {questions.map((question) => (
                      <ExamQuestionCard
                        key={question.id}
                        question={question as unknown as ExamQuestionCardData}
                        currentUserId={userId}
                      />
                    ))}
                  </div>
                )
              }
            </AsyncListRegion>
          </div>
        )
      }
    />
  );
}
