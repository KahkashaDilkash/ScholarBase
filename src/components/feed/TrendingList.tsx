import { AcademicPositionCard } from "@/components/academic-positions/AcademicPositionCard";
import { AdmissionCard } from "@/components/admissions/AdmissionCard";
import { CallForPaperCard } from "@/components/call-for-papers/CallForPaperCard";
import { ArticleCard } from "@/components/blogs/ArticleCard";
import { SupervisorCard } from "@/components/supervisor/SupervisorCard";
import { TrendingItem } from "@/types/trending";
import { SocialPostCard } from "./SocialPostCard";
import { ScholarCard } from "@/components/scholars/ScholarCard";

import { JournalCard } from "@/components/journals/JournalCard";
import { ResearchToolCard } from "@/components/research-tools/ResearchToolCard";

import { HelpPostCard } from "@/components/help/HelpPostCard";
import { ContributionCard } from "@/components/contributions/ContributionCard";
import { ExamCard } from "@/components/exams/ExamCard";
import { ExamQuestionCard, type ExamQuestionCardData } from "@/components/exam-prep/ExamQuestionCard";
import { CourseCard } from "@/components/courses/CourseCard";
import { ResearchGrantCard } from "@/components/grants/ResearchGrantCard";
import { SurveyCard } from "@/components/surveys/SurveyCard";
import type { CourseWithAuthor, ResearchGrantWithAuthor, SocialPostWithAuthor } from "@/types/cards";

export function TrendingList({
  items,
  currentUserId,
  returnTo,
}: {
  items: TrendingItem[];
  currentUserId?: string;
  returnTo?: string | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      {items.length === 0 ? (
        <div className="rounded-[24px] border border-dashed border-slate-200 bg-white/80 py-12 text-center">
          <p className="font-medium text-slate-500">
            No trending items right now.
          </p>
        </div>
      ) : (
        items.map((item) => {
          switch (item.type) {
            case "academicPosition":
              return (
                <AcademicPositionCard
                  key={item.id}
                  academicPosition={item}
                  currentUserId={currentUserId}
                />
              );
            case "admission":
              return (
                <AdmissionCard
                  key={item.id}
                  admission={item}
                  currentUserId={currentUserId}
                />
              );
            case "callForPaper":
              return (
                <CallForPaperCard
                  key={item.id}
                  callForPaper={item}
                  currentUserId={currentUserId}
                />
              );
            case "article":
              return (
                <ArticleCard
                  key={item.id}
                  article={item}
                  currentUserId={currentUserId}
                />
              );
            case "journal":
              return (
                <JournalCard
                  key={item.id}
                  journal={item}
                  currentUserId={currentUserId}
                />
              );
            case "researchTool":
              return (
                <ResearchToolCard
                  key={item.id}
                  tool={item}
                  currentUserId={currentUserId}
                />
              );
            case "supervisor":
              return (
                <SupervisorCard
                  key={item.id}
                  supervisor={item}
                  currentUserId={currentUserId}
                />
              );
            case "social-post":
              return (
                <SocialPostCard
                  key={item.id}
                  post={
                    {
                      ...item,
                      mentions: Array.isArray(item.mentions)
                        ? (item.mentions as SocialPostWithAuthor["mentions"])
                        : null,
                    } as SocialPostWithAuthor
                  }
                  currentUserId={currentUserId}
                />
              );
            case "scholar":
              return (
                <ScholarCard
                  key={item.id}
                  scholar={item}
                  currentUserId={currentUserId}
                />
              );
            case "help-post":
              return (
                <HelpPostCard
                  key={item.id}
                  helpPost={item}
                  currentUserId={currentUserId}
                />
              );
            case "contribution":
              return (
                <ContributionCard
                  key={item.id}
                  contribution={item}
                  currentUserId={currentUserId}
                />
              );
            case "exam":
              return (
                <ExamCard
                  key={item.id}
                  exam={item}
                  currentUserId={currentUserId}
                />
              );
            case "examQuestion":
              return (
                <ExamQuestionCard
                  key={item.id}
                  question={item as unknown as ExamQuestionCardData}
                  currentUserId={currentUserId}
                  returnTo={returnTo}
                />
              );
            case "course":
              return (
                <CourseCard
                  key={item.id}
                  course={item as unknown as CourseWithAuthor}
                  currentUserId={currentUserId}
                />
              );
            case "grant":
              return (
                <ResearchGrantCard
                  key={item.id}
                  grant={item as unknown as ResearchGrantWithAuthor}
                  currentUserId={currentUserId}
                />
              );
            case "survey":
              return (
                <SurveyCard
                  key={item.id}
                  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
                  // @ts-ignore - TrendingItem survey counts are partial
                  survey={item}
                  currentUserId={currentUserId}
                />
              );

            default:
              return null;
          }
        })
      )}
    </div>
  );
}
