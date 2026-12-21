import { getCurrentUser } from "@/lib/auth";
import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { SEO_PAGES } from "@/constants/seo";
import ListPageShell from "@/components/layout/ListPageShell";
import { getTrendingExamQuestions } from "@/lib/trending";
import { TrendingList } from "@/components/feed/TrendingList";
import { AsyncListRegion } from "@/components/cards/AsyncListRegion";
import {
  getExamPaperPage,
  getExamPrepLeaderboards,
  getExamQuestions,
  getExamSubjectsWithUnits,
} from "@/app/actions/exam-prep";
import {
  LearningZoneTabs,
  type LearningZoneTab,
} from "@/components/exam-prep/LearningZoneTabs";
import type { ExamQuestionCardData } from "@/components/exam-prep/ExamQuestionCard";
import { ExamQuestionList } from "@/components/exam-prep/ExamQuestionList";
import { MockLauncherClient } from "@/components/exam-prep/MockLauncherClient";
import { LeaderboardsView } from "@/components/exam-prep/LeaderboardsView";
import {
  buildExamQuestionFilterSpec,
  examSlugToType,
} from "@/lib/exam-prep/filters";
import { withReturnTo } from "@/lib/exam-prep/navigation";
import { EXAM_LIST_PAGE_SIZE } from "@/lib/exam-prep/pagination";
import { parseFilterParams } from "@/lib/list-filters/parse";
import type { FilterValues } from "@/lib/list-filters/types";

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
    exam?: string;
    subject?: string;
    unit?: string;
    paper?: string;
    status?: string;
  }>;
}) {
  const params = await searchParams;
  const activeTab = resolveTab(params.tab);
  const q = params.q ?? "";

  const subjects = await getExamSubjectsWithUnits();

  // Every exam/subject/unit filter value is validated against the syllabus
  // before it reaches a loader: unknown slugs are dropped, and the unit chip
  // only exists for the active subject.
  const subjectParam =
    typeof params.subject === "string" ? params.subject : undefined;
  const activeSubject = subjects.find((s) => s.slug === subjectParam);
  const examParam = typeof params.exam === "string" ? params.exam : undefined;
  const questionFilterSpec = buildExamQuestionFilterSpec(
    subjects,
    activeSubject?.slug,
    examParam,
  );
  const questionFilters = parseFilterParams(questionFilterSpec, params);
  const examSlug = questionFilters.exam?.[0];
  const examType = examSlugToType(examSlug);
  const subjectSlug = questionFilters.subject?.[0];
  const unitSlug = questionFilters.unit?.[0];
  const statusFilter = questionFilters.status?.[0];
  const paperSlug =
    typeof params.paper === "string" ? params.paper : undefined;
  const filterValues: FilterValues = {
    ...(examSlug ? { exam: [examSlug] } : {}),
    ...(subjectSlug ? { subject: [subjectSlug] } : {}),
    ...(unitSlug ? { unit: [unitSlug] } : {}),
    ...(statusFilter ? { status: [statusFilter] } : {}),
  };
  const subjectFilterValues: FilterValues = {
    ...(examSlug ? { exam: [examSlug] } : {}),
    ...(subjectSlug ? { subject: [subjectSlug] } : {}),
  };

  const currentTabParams = new URLSearchParams({ tab: activeTab });
  if (q) currentTabParams.set("q", q);
  if (examSlug) currentTabParams.set("exam", examSlug);
  if (subjectSlug) currentTabParams.set("subject", subjectSlug);
  if (unitSlug && activeTab === "questions") currentTabParams.set("unit", unitSlug);
  if (statusFilter && activeTab === "questions") currentTabParams.set("status", statusFilter);
  if (paperSlug) currentTabParams.set("paper", paperSlug);
  const currentTabUrl = `/learn?${currentTabParams.toString()}`;

  return (
    <ListPageShell
      title="Learning Zone"
      description="Free UGC-NET, SET & BET preparation hub — attempt timed CBT mocks and practice unit-wise PYQs with peer explanations."
      addHref={withReturnTo("/learn/add", currentTabUrl)}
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
            const user = await getCurrentUser();
            const qItems = await getTrendingExamQuestions();
            return {
              items: qItems as unknown as TrendingItem[],
              userId: user?.id,
            };
          }}
        >
          {({ items, userId }) => (
            <TrendingList
              items={items}
              currentUserId={userId ?? ""}
              returnTo="/learn?tab=trending"
            />
          )}
        </AsyncListRegion>
      }
      all={
        activeTab === "leaderboards" ? (
          <AsyncListRegion
            key={`leaderboards-${examSlug ?? ""}-${subjectSlug ?? ""}-${paperSlug ?? ""}`}
            fetcher={async () => {
              const user = await getCurrentUser();
              const data = await getExamPrepLeaderboards({
                examType,
                subjectSlug,
                paperId: paperSlug,
                viewerId: user?.id ?? null,
              });
              return { data, userId: user?.id ?? null };
            }}
          >
            {({ data, userId }) => (
              <LeaderboardsView
                subjects={subjects}
                activeExamSlug={examSlug}
                activeSubjectSlug={subjectSlug}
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
            key={`mocks-${q}-${examSlug ?? ""}-${subjectSlug ?? ""}`}
            fetcher={async () => {
              const { items } = await getExamPaperPage({
                q,
                examType,
                subjectSlug,
                limit: EXAM_LIST_PAGE_SIZE,
              });
              return { papers: items };
            }}
          >
            {({ papers }) => (
              <MockLauncherClient
                subjects={subjects}
                papers={papers}
                initialQuery={q}
                initialFilterValues={subjectFilterValues}
              />
            )}
          </AsyncListRegion>
        ) : (
          <div className="space-y-6">
            <AsyncListRegion
              key={`questions-${q}-${examSlug ?? ""}-${subjectSlug ?? ""}-${unitSlug ?? ""}-${statusFilter ?? ""}-${paperSlug ?? ""}`}
              fetcher={async () => {
                const user = await getCurrentUser();
                const questions = await getExamQuestions({
                  q,
                  examType,
                  subjectSlug,
                  unitSlug,
                  paperSlug,
                  status: statusFilter,
                  limit: EXAM_LIST_PAGE_SIZE,
                });
                return { questions, userId: user?.id };
              }}
            >
              {({ questions, userId }) => (
                <ExamQuestionList
                  questions={questions as unknown as ExamQuestionCardData[]}
                  currentUserId={userId}
                  initialQuery={q}
                  paperSlug={paperSlug}
                  subjects={subjects}
                  initialFilterValues={filterValues}
                />
              )}
            </AsyncListRegion>
          </div>
        )
      }
    />
  );
}
