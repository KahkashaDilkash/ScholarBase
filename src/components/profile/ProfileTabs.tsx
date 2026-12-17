"use client";

import { reportError } from "@/lib/report-error";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { useQuery, useIsFetching, useQueryClient } from "@tanstack/react-query";
import {
  FileText,
  GraduationCap,
  Loader2,
  MessageSquare,
  Reply,
  ThumbsUp,
} from "lucide-react";
import Link from "next/link";
import { SafeExternalLink } from "@/components/ui/SafeExternalLink";
import { RichContent } from "@/components/content/RichContent";
import { stripHtmlTags } from "@/lib/html";
import { CacheBackedList } from "@/components/layout/CacheBackedList";
import { LIST_REVALIDATE_MS } from "@/components/layout/listPage";
import {
  getProfileSections,
  getProfileBookmarkSections,
  getProfileBookmarkSection,
  getProfileActivity,
  getProfileSection,
} from "@/app/actions/profile";
import {
  getProfilePublications,
  getProfilePublicationPage,
  getProfilePublicationCount,
} from "@/app/actions/publications";
import { formatTimeAgo } from "@/utils/time-ago";
import { ArticleCard } from "@/components/blogs/ArticleCard";
import { SocialPostCard } from "@/components/feed/SocialPostCard";
import { AcademicPositionCard } from "@/components/academic-positions/AcademicPositionCard";
import { AdmissionCard } from "@/components/admissions/AdmissionCard";
import { CallForPaperCard } from "@/components/call-for-papers/CallForPaperCard";
import { HelpPostCard } from "@/components/help/HelpPostCard";
import { JournalCard } from "@/components/journals/JournalCard";
import { ResearchToolCard } from "@/components/research-tools/ResearchToolCard";
import { ResearchGrantCard } from "@/components/grants/ResearchGrantCard";
import { CourseCard } from "@/components/courses/CourseCard";
import { ExamQuestionCard, type ExamQuestionCardData } from "@/components/exam-prep/ExamQuestionCard";
import { SupervisorCard } from "@/components/supervisor/SupervisorCard";
import { ExamCard } from "@/components/exams/ExamCard";
import { EXAMS_BASE_PATH, examHref } from "@/lib/exams/routes";
import { examActivityLabel } from "@/lib/exams/post-types";
import { ContributionCard } from "@/components/contributions/ContributionCard";
import { PublicationCard } from "@/components/publications/PublicationCard";
import { SurveyCard } from "@/components/surveys/SurveyCard";
import { ActivityItem } from "@/types/activity";
import { ProfileData } from "@/types/profile";
import type {
  PublicationWithAuthor,
  SocialPostWithAuthor,
} from "@/types/cards";
import {
  SectionData,
  SectionKey,
  ArticleType,
  SocialPostType,
  AcademicPositionType,
  AdmissionType,
  CallForPaperType,
  HelpPostType,
  JournalType,
  ResearchToolType,
  SupervisorType,
  ExamType,
  ContributionType,
  SurveyType,
  ResearchGrantType,
  CourseType,
  ExamQuestionType,
  SectionWithCount,
} from "@/types/components";

import { Carousel } from "@/components/ui/Carousel";
import { isComingSoon } from "@/lib/feature-flags";
import { PROFILE_CONTENT_EXCLUDED_SECTIONS } from "@/lib/module-registry";

function GithubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .96-.31 3.15 1.18a11 11 0 0 1 5.74 0c2.19-1.49 3.15-1.18 3.15-1.18.62 1.59.23 2.76.11 3.05.73.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.35.77 1.05.77 2.12 0 1.53-.01 2.76-.01 3.14 0 .3.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
    </svg>
  );
}

function LinkedinIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45z" />
    </svg>
  );
}

function OrcidIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12S18.63 0 12 0zM7.5 4.5h2v15h-2v-15zm4.5 0h1a5.25 5.25 0 0 1 0 10.5h-1V17h-2V4.5h2zm1 2.25v6h-.45a2.75 2.75 0 0 1 0-6h.45z" />
    </svg>
  );
}

const SECTIONS: SectionWithCount[] = [
  {
    key: "articles",
    title: "Research Blogs",
    emptyMessage: "No Blog posts published yet.",
    renderItems: (items: ArticleType[], currentUserId) =>
      items.map((a) => (
        <ArticleCard key={a.id} article={a} currentUserId={currentUserId} />
      )),
  },
  {
    key: "socialPosts",
    title: "Research Feed",
    emptyMessage: "No feed posts yet.",
    renderItems: (items: SocialPostType[], currentUserId) =>
      items.map((p) => (
        <SocialPostCard
          key={p.id}
          post={
            {
              ...p,
              mentions: Array.isArray(p.mentions)
                ? (p.mentions as SocialPostWithAuthor["mentions"])
                : null,
            } as SocialPostWithAuthor
          }
          currentUserId={currentUserId}
        />
      )),
  },
  {
    key: "academicPositions",
    title: "Academic Positions",
    emptyMessage: "No academic positions posted yet.",
    renderItems: (items: AcademicPositionType[], currentUserId) =>
      items.map((v) => (
        <AcademicPositionCard
          key={v.id}
          academicPosition={v}
          currentUserId={currentUserId}
        />
      )),
  },
  {
    key: "admissions",
    title: "Admissions",
    emptyMessage: "No admissions posted yet.",
    renderItems: (items: AdmissionType[], currentUserId) =>
      items.map((a) => (
        <AdmissionCard key={a.id} admission={a} currentUserId={currentUserId} />
      )),
  },
  {
    key: "callForPapers",
    title: "Call for Papers",
    emptyMessage: "No call for papers posted yet.",
    renderItems: (items: CallForPaperType[], currentUserId) =>
      items.map((e) => (
        <CallForPaperCard
          key={e.id}
          callForPaper={e}
          currentUserId={currentUserId}
        />
      )),
  },
  {
    key: "helpPosts",
    title: "Scholar Suggest",
    emptyMessage: "No help posts yet.",
    renderItems: (items: HelpPostType[], currentUserId) =>
      items.map((h) => (
        <HelpPostCard key={h.id} helpPost={h} currentUserId={currentUserId} />
      )),
  },
  {
    key: "journals",
    title: "Journals",
    emptyMessage: "No journals posted yet.",
    renderItems: (items: JournalType[], currentUserId) =>
      items.map((j) => (
        <JournalCard key={j.id} journal={j} currentUserId={currentUserId} />
      )),
  },
  {
    key: "researchTools",
    title: "Research Tools",
    emptyMessage: "No research tools posted yet.",
    renderItems: (items: ResearchToolType[], currentUserId) =>
      items.map((r) => (
        <ResearchToolCard key={r.id} tool={r} currentUserId={currentUserId} />
      )),
  },

  {
    key: "supervisors",
    title: "Supervisor Suggest",
    emptyMessage: "No supervisor profiles created yet.",
    renderItems: (items: SupervisorType[], currentUserId) =>
      items.map((s) => (
        <SupervisorCard
          key={s.id}
          supervisor={s}
          currentUserId={currentUserId}
        />
      )),
  },
  {
    key: "exams",
    title: "Exam Updates",
    emptyMessage: "No exam updates posted yet.",
    renderItems: (items: ExamType[], currentUserId) =>
      items.map((item) => (
        <ExamCard key={item.id} exam={item} currentUserId={currentUserId} />
      )),
  },
  {
    key: "contributionPosts",
    title: "Contributions",
    emptyMessage: "No contributions made yet.",
    renderItems: (items: ContributionType[], currentUserId) =>
      items.map((c) => (
        <ContributionCard
          key={c.id}
          contribution={c}
          currentUserId={currentUserId}
        />
      )),
  },
  {
    key: "surveys",
    title: "Research Survey",
    emptyMessage: "No research surveys created yet.",
    renderItems: (items: SurveyType[], currentUserId) =>
      items.map((s) => (
        <SurveyCard key={s.id} survey={s} currentUserId={currentUserId} />
      )),
  },
  {
    key: "researchGrants",
    title: "Research Grants",
    emptyMessage: "No research grants added yet.",
    renderItems: (items: ResearchGrantType[], currentUserId) =>
      items.map((g) => (
        <ResearchGrantCard key={g.id} grant={g} currentUserId={currentUserId} />
      )),
  },
  {
    key: "courses",
    title: "Research Courses",
    emptyMessage: "No courses created yet.",
    renderItems: (items: CourseType[], currentUserId) =>
      items.map((c) => (
        <CourseCard key={c.id} course={c} currentUserId={currentUserId} />
      )),
  },
  {
    key: "examQuestions",
    title: "Practice Questions",
    emptyMessage: "No practice questions posted yet.",
    renderItems: (items: ExamQuestionType[], currentUserId) =>
      items.map((q) => (
        <ExamQuestionCard
          key={q.id}
          question={q as unknown as ExamQuestionCardData}
          currentUserId={currentUserId}
        />
      )),
  },
];

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`truncate rounded-xl px-2 py-2 text-sm font-semibold transition-all duration-200 sm:px-4 ${
        active
          ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
      }`}
    >
      {children}
    </button>
  );
}

function ProfileSectionList({
  sections,
  counts,
  sectionHasMore,
  loadingMore,
  onLoadMore,
  emptyLabel,
  currentUserId,
  hiddenKeys,
}: {
  sections: SectionData | null;
  counts: Record<string, number> | undefined;
  sectionHasMore: Record<string, boolean>;
  loadingMore: string | null;
  onLoadMore: (sectionKey: SectionKey) => void;
  emptyLabel?: string;
  currentUserId?: string;
  /** Sections this tab does not render at all (e.g. parent-scoped content). */
  hiddenKeys?: ReadonlySet<SectionKey>;
}) {
  if (!sections) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-slate-400 dark:text-slate-500" />
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {SECTIONS.filter(
        (section) =>
          !(isComingSoon && section.key === "contributionPosts") &&
          !hiddenKeys?.has(section.key),
      ).map((section) => {
        const items = sections[section.key] ?? [];
        const count = counts?.[section.key] ?? items.length;
        const sectionHasMoreItems =
          sectionHasMore[section.key] !== false && items.length < count;

        return (
          <section key={section.key}>
            <h2 className="mb-4 text-xl font-semibold text-slate-950">
              {section.title} ({count})
            </h2>
            {items.length > 0 ? (
              <div className="relative px-1">
                <Carousel
                  onLoadMore={
                    sectionHasMoreItems
                      ? () => onLoadMore(section.key)
                      : undefined
                  }
                  hasMore={sectionHasMoreItems}
                >
                  {/* TypeScript cannot correlate the dynamic section.key with the items type */}
                  {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                  {section.renderItems(items as any, currentUserId)}
                </Carousel>
                {loadingMore === section.key && (
                  <div className="pointer-callForPapers-none absolute inset-0 z-10 flex items-center justify-center">
                    <div className="flex items-center gap-2 rounded-full bg-slate-900/80 px-4 py-2 text-sm font-medium text-white shadow-lg">
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      Loading more...
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-200 bg-white/70 p-8 text-center">
                <p className="text-sm font-medium text-slate-400">
                  {emptyLabel ?? section.emptyMessage}
                </p>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

export default function ProfileTabs({
  profile,
  profileId,
  currentUserId,
  relatedContent,
}: {
  profile: ProfileData;
  profileId: string;
  currentUserId?: string;
  relatedContent?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<
    "about" | "content" | "bookmarks" | "activity"
  >(
    searchParams.get("tab") === "content"
      ? "content"
      : searchParams.get("tab") === "bookmarks"
        ? "bookmarks"
        : searchParams.get("tab") === "activity"
          ? "activity"
          : "about",
  );
  const isOwnProfile = currentUserId === profileId;
  const queryClient = useQueryClient();
  const [loadingMore, setLoadingMore] = useState<string | null>(null);
  const [bookmarkLoadingMore, setBookmarkLoadingMore] = useState<string | null>(
    null,
  );
  const [sectionHasMore, setSectionHasMore] = useState<Record<string, boolean>>(
    {},
  );
  const [bookmarkSectionHasMore, setBookmarkSectionHasMore] = useState<
    Record<string, boolean>
  >({});
  const [publicationCount, setPublicationCount] = useState<number | undefined>(
    undefined,
  );
  const [publications, setPublications] = useState<
    Array<PublicationWithAuthor>
  >([]);

  // The Content and Bookmarks tabs are owned by the React Query cache, exactly
  // like the list pages: a 5-minute `staleTime`, and a server cache beneath it
  // that the content / bookmark mutations purge. The queries stay mounted even
  // while their tab is closed, so switching About -> Content -> About -> Content
  // costs no round trip, and appended carousel pages survive the round trip.
  const contentQueryKey = useMemo(
    () => ["profile-content", profileId] as const,
    [profileId],
  );
  const bookmarkQueryKey = useMemo(
    () => ["profile-bookmarks", profileId] as const,
    [profileId],
  );
  const activityQueryKey = useMemo(
    () => ["profile-activity", profileId] as const,
    [profileId],
  );

  // The Activity tab is owned by `CacheBackedList` below, which is already the
  // single writer for this key — a second `useQuery` on it would mean two
  // queryFns racing for one entry. `useIsFetching` reads that same cache to drive
  // the first-load spinner without owning anything.
  const isActivityFetching = useIsFetching({ queryKey: activityQueryKey }) > 0;
  const hasActivity = (
    queryClient.getQueryData(activityQueryKey) as ActivityItem[] | undefined
  )?.length;

  const { data: sections = null, isPending: isContentPending } = useQuery({
    queryKey: contentQueryKey,
    queryFn: () => getProfileSections(profileId, 1),
    enabled: activeTab === "content",
    staleTime: LIST_REVALIDATE_MS,
  });

  const { data: bookmarkSections = null, isPending: isBookmarksPending } =
    useQuery({
      queryKey: bookmarkQueryKey,
      // Viewer identity — and whose bookmarks these are — is resolved inside the
      // action, so this tab cannot be pointed at another scholar.
      queryFn: () => getProfileBookmarkSections(profileId, 1),
      enabled: activeTab === "bookmarks" && isOwnProfile,
      staleTime: LIST_REVALIDATE_MS,
    });

  // Publications for the About tab — submitter-only, one at a time.
  const { data: profilePublications, isPending: isPublicationsPending } =
    useQuery({
      queryKey: ["profile-publications", profileId],
      queryFn: () => getProfilePublications(profileId, 1),
      enabled: activeTab === "about",
      staleTime: LIST_REVALIDATE_MS,
    });

  const { data: profilePublicationTotal } = useQuery({
    queryKey: ["profile-publication-count", profileId],
    queryFn: () => getProfilePublicationCount(profileId),
    enabled: activeTab === "about",
    staleTime: LIST_REVALIDATE_MS,
  });

  useEffect(() => {
    setPublicationCount(
      typeof profilePublicationTotal === "number"
        ? profilePublicationTotal
        : (profilePublications?.length ?? 0),
    );
    setPublications(profilePublications ?? []);
  }, [profilePublications, profilePublicationTotal]);

  useEffect(() => {
    // Redirect from bookmarks tab if not own profile
    if (activeTab === "bookmarks" && !isOwnProfile) {
      const params = new URLSearchParams(searchParams);
      params.set("tab", "about");
      router.replace(`${pathname}?${params.toString()}`);
      setActiveTab("about");
    }
  }, [activeTab, isOwnProfile, searchParams, pathname, router]);

  // Publications load-more for the About tab — one item per click.
  const loadMorePublications = useCallback(async () => {
    const page = await getProfilePublicationPage(
      profileId,
      publications.length,
      1,
    );
    setPublications((prev) => [...prev, ...page]);
  }, [profileId, publications.length]);

  const hasMorePublications =
    publications.length < (publicationCount ?? publications.length);

  const setTab = (tab: "about" | "content" | "bookmarks" | "activity") => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`);
    setActiveTab(tab);
  };

  const loadMore = useCallback(
    async (sectionKey: SectionKey) => {
      if (loadingMore) return;

      setLoadingMore(sectionKey);
      try {
        const currentItems = sections?.[sectionKey] ?? [];
        const totalCount =
          sections?.counts?.[sectionKey] ?? currentItems.length;

        if (currentItems.length >= totalCount) {
          setSectionHasMore((prev) => ({ ...prev, [sectionKey]: false }));
          return;
        }

        // Viewer identity is resolved inside the action.
        const result = await getProfileSection(
          profileId,
          sectionKey,
          currentItems.length,
          1,
        );

        if (result.length > 0) {
          // Written into the query cache rather than local state, so the
          // appended rows outlive a tab switch — the same contract
          // `CacheBackedList` gives the paginated list pages.
          queryClient.setQueryData<SectionData>(contentQueryKey, (prev) => {
            if (!prev) return prev;
            const merged = prev as NonNullable<SectionData>;
            return {
              ...merged,
              [sectionKey]: [...currentItems, ...result],
            };
          });
        } else {
          setSectionHasMore((prev) => ({ ...prev, [sectionKey]: false }));
        }
      } catch (err) {
        reportError(`Failed to load more ${sectionKey}:`, err);
      } finally {
        setLoadingMore(null);
      }
    },
    [sections, profileId, loadingMore, queryClient, contentQueryKey],
  );

  const loadMoreBookmark = useCallback(
    async (sectionKey: SectionKey) => {
      if (bookmarkLoadingMore) return;

      setBookmarkLoadingMore(sectionKey);
      try {
        const currentItems = bookmarkSections?.[sectionKey] ?? [];
        const totalCount =
          bookmarkSections?.counts?.[sectionKey] ?? currentItems.length;

        if (currentItems.length >= totalCount) {
          setBookmarkSectionHasMore((prev) => ({
            ...prev,
            [sectionKey]: false,
          }));
          return;
        }

        // Viewer identity is resolved inside the action.
        const result = await getProfileBookmarkSection(
          profileId,
          sectionKey,
          currentItems.length,
          1,
        );

        if (result.length > 0) {
          queryClient.setQueryData<SectionData>(bookmarkQueryKey, (prev) => {
            if (!prev) return prev;
            const merged = prev as NonNullable<SectionData>;
            return {
              ...merged,
              [sectionKey]: [...currentItems, ...result],
            };
          });
        } else {
          setBookmarkSectionHasMore((prev) => ({
            ...prev,
            [sectionKey]: false,
          }));
        }
      } catch (err) {
        reportError(`Failed to load more bookmarked ${sectionKey}:`, err);
      } finally {
        setBookmarkLoadingMore(null);
      }
    },
    [
      bookmarkSections,
      profileId,
      bookmarkLoadingMore,
      queryClient,
      bookmarkQueryKey,
    ],
  );

  const handleContentTabClick = () => setTab("content");
  const handleActivityTabClick = () => setTab("activity");
  const handleBookmarksTabClick = () => setTab("bookmarks");

  return (
    <div className="mt-8">
      {/* Tab Buttons */}
      <div
        className={`mb-8 grid w-full gap-1 rounded-2xl border border-slate-200/70 bg-white/80 p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-950/80 sm:w-fit sm:min-w-[30rem] ${
          isOwnProfile ? "grid-cols-4" : "grid-cols-3"
        }`}
      >
        <TabButton
          active={activeTab === "about"}
          onClick={() => setTab("about")}
        >
          About
        </TabButton>
        <TabButton
          active={activeTab === "content"}
          onClick={handleContentTabClick}
        >
          Content
        </TabButton>
        {isOwnProfile && (
          <TabButton
            active={activeTab === "bookmarks"}
            onClick={handleBookmarksTabClick}
          >
            Bookmarks
          </TabButton>
        )}
        <TabButton
          active={activeTab === "activity"}
          onClick={handleActivityTabClick}
        >
          Activity
        </TabButton>
      </div>

      {/* Tab Content */}
      {activeTab === "about" && (
        <div className="space-y-8">
          {/* Bio */}
          {profile.bio && (
            <div>
              <h2 className="mb-3 text-lg font-semibold text-slate-950">
                About
              </h2>
              <RichContent
                content={profile.bio}
                className="sb-card leading-relaxed text-slate-700 p-5"
              />
            </div>
          )}

          {/* Research Interests */}
          {profile.interests && (
            <div>
              <h2 className="mb-3 text-lg font-semibold text-slate-950">
                Research Interests
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {profile.interests
                  .split(",")
                  .map((interest) => interest.trim())
                  .filter(Boolean)
                  .map((interest) => (
                    <span
                      key={interest.toLowerCase()}
                      className="inline-flex items-center rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/15 dark:text-violet-300"
                    >
                      {interest}
                    </span>
                  ))}
              </div>
            </div>
          )}

          {/* Links & Identity */}
          <div>
            <h2 className="mb-3 text-lg font-semibold text-slate-950">
              Links &amp; Identity
            </h2>
            <div className="flex flex-wrap gap-3">
              <SafeExternalLink
                url={profile.githubUrl}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600"
              >
                <GithubIcon className="h-4 w-4" />
                GitHub
              </SafeExternalLink>
              <SafeExternalLink
                url={profile.orcidUrl}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600"
              >
                <OrcidIcon />
                ORCID
              </SafeExternalLink>
              <SafeExternalLink
                url={profile.linkedinUrl}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600"
              >
                <LinkedinIcon className="h-4 w-4" />
                LinkedIn
              </SafeExternalLink>
              <SafeExternalLink
                url={profile.googleScholarUrl}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600"
              >
                <span className="flex h-4 w-4 items-center justify-center">
                  <GraduationCap className="h-4 w-4" />
                </span>
                Google Scholar
              </SafeExternalLink>
              {!profile.githubUrl &&
                !profile.orcidUrl &&
                !profile.linkedinUrl &&
                !profile.googleScholarUrl && (
                  <div className="w-full rounded-3xl border border-dashed border-slate-200 bg-white/70 p-8 text-center">
                    <p className="text-sm font-medium text-slate-400">
                      No profile links added yet.
                    </p>
                  </div>
                )}
            </div>
          </div>

          {/* Publications */}
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-950">
                Publications
                <span className="ml-2 text-sm text-slate-500">
                  ({publicationCount ?? 0})
                </span>
              </h2>
              {isOwnProfile && (
                <Link
                  href="/publications/add"
                  className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  prefetch={false}
                >
                  Add publication
                </Link>
              )}
            </div>
            {publications.length > 0 ? (
              <Carousel
                hasMore={hasMorePublications}
                onLoadMore={loadMorePublications}
              >
                {publications.map((publication) => (
                  <PublicationCard
                    key={publication.id}
                    publication={publication}
                    currentUserId={currentUserId}
                  />
                ))}
              </Carousel>
            ) : isPublicationsPending ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-slate-400 dark:text-slate-500" />
              </div>
            ) : isOwnProfile ? (
              <div className="w-full rounded-3xl border border-dashed border-slate-200 bg-white/70 p-8 text-center">
                <p className="text-sm font-medium text-slate-400">
                  No publications added yet.{" "}
                  <a
                    href={`/publications/add`}
                    className="underline text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    Add your first publication
                  </a>
                </p>
              </div>
            ) : (
              <div className="w-full rounded-3xl border border-dashed border-slate-200 bg-white/70 p-8 text-center">
                <p className="text-sm font-medium text-slate-400">
                  No publications added yet.
                </p>
              </div>
            )}
          </div>

          {/* Similar Scholars */}
          {relatedContent}
        </div>
      )}

      {activeTab === "content" &&
        (isContentPending ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-slate-400 dark:text-slate-500" />
          </div>
        ) : (
          <ProfileSectionList
            sections={sections}
            counts={sections?.counts}
            sectionHasMore={sectionHasMore}
            loadingMore={loadingMore}
            onLoadMore={loadMore}
            currentUserId={currentUserId}
            hiddenKeys={PROFILE_CONTENT_EXCLUDED_SECTIONS}
          />
        ))}

      {activeTab === "bookmarks" &&
        (isBookmarksPending ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-slate-400 dark:text-slate-500" />
          </div>
        ) : (
          <ProfileSectionList
            sections={bookmarkSections}
            counts={bookmarkSections?.counts}
            sectionHasMore={bookmarkSectionHasMore}
            loadingMore={bookmarkLoadingMore}
            onLoadMore={loadMoreBookmark}
            emptyLabel="No bookmarks yet."
            currentUserId={currentUserId}
          />
        ))}

      {activeTab === "activity" &&
        (isActivityFetching && !hasActivity ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-slate-400 dark:text-slate-500" />
          </div>
        ) : (
          <CacheBackedList<ActivityItem>
            queryKey={activityQueryKey}
            // `CacheBackedList` is the only writer for this key, and its own
            // `queryFn` loads the first page — so no `initialItems` is needed,
            // and passing a stale snapshot would only be ignored.
            chunkSize={10}
            fetchPage={(cursor) => getProfileActivity(profileId, 10, cursor)}
            renderItem={(item, index) => (
              <ActivityItemCard
                key={`${item.id}-${item.action}-${index}`}
                item={item}
              />
            )}
            className="space-y-4"
            emptyState={
              <div className="rounded-3xl border border-dashed border-slate-200 bg-white/70 p-8 text-center">
                <p className="text-sm font-medium text-slate-400">
                  No activity to show yet.
                </p>
              </div>
            }
            loadingIndicator={
              <div className="flex items-center justify-center py-4 text-sm text-slate-500">
                <Loader2 className="mr-2 h-8 w-8 animate-spin text-slate-400 dark:text-slate-500" />
                Loading more...
              </div>
            }
            onLoadError={(error) => {
              reportError("Failed to load more activity:", error);
            }}
          />
        ))}
    </div>
  );
}

// Human-readable metadata for each UserActivity module key, so the profile
// activity tab renders the global activity log without any DB JOINs.
const ACTIVITY_META: Record<
  string,
  { label: string; href?: (entityId: string) => string | undefined }
> = {
  SOCIAL_POST: { label: "feed post", href: (id) => `/feed/${id}` },
  ARTICLE: { label: "blog", href: (id) => `/blogs/${id}` },
  PUBLICATION: { label: "publication", href: (id) => `/publications/${id}` },
  JOURNAL: { label: "journal", href: (id) => `/journal-finder/${id}` },
  // A review vote writes the nested `journalId/reviewId` id (see
  // handleVoteTransaction). Reviews have no page of their own, so the entry
  // links to the journal's review section.
  JOURNAL_REVIEW: {
    label: "journal review",
    href: (id) => {
      const [journalId] = id.split("/");
      return journalId ? `/journal-finder/${journalId}` : undefined;
    },
  },
  RESEARCH_TOOL: {
    label: "research tool",
    href: (id) => `/research-tools/${id}`,
  },
  ADMISSION: { label: "Admission", href: (id) => `/admissions/${id}` },
  CALL_FOR_PAPER: {
    label: "call for papers",
    href: (id) => `/call-for-papers/${id}`,
  },
  ACADEMIC_POSITION: {
    label: "academic position",
    href: (id) => `/academic-positions/${id}`,
  },
  HELP_POST: { label: "help post", href: (id) => `/help/${id}` },
  EXAM: { label: "exam update", href: examHref },
  CONTRIBUTION: { label: "contribution", href: (id) => `/contributions/${id}` },
  SUPERVISOR: { label: "supervisor", href: (id) => `/supervisor/${id}` },
  RECOMMENDATION: {
    label: "recommendation",
    href: (id) => {
      const [supervisorId] = id.split("/");
      return supervisorId ? `/supervisor/${supervisorId}` : undefined;
    },
  },
  RESEARCH_SURVEY: { label: "survey", href: (id) => `/surveys/${id}` },
  COURSE: { label: "course", href: (id) => `/courses/${id}` },
  EXAM_QUESTION: { label: "practice question", href: (id) => `/learn/questions/${id}` },
  EXAM_QUESTION_ANSWER: {
    label: "community answer",
    href: (id) => {
      const [qSlug, answerId] = id.split("/");
      return qSlug
        ? `/learn/questions/${qSlug}${answerId ? `#answer-${answerId}` : ""}`
        : undefined;
    },
  },
  RESEARCH_GRANT: { label: "research grant", href: (id) => `/grants/${id}` },
  USER: { label: "scholar", href: (id) => `/scholars/${id}` },
  SOCIAL_POST_COMMENT: { label: "comment" },
  ARTICLE_COMMENT: { label: "comment" },
  ACADEMIC_POSITION_COMMENT: { label: "comment" },
  ADMISSION_COMMENT: { label: "comment" },
  CALL_FOR_PAPER_COMMENT: { label: "comment" },
  SUPERVISOR_COMMENT: { label: "comment" },
  RECOMMENDATION_COMMENT: { label: "comment" },
  HELP_POST_COMMENT: { label: "comment" },
  JOURNAL_COMMENT: { label: "comment" },
  RESEARCH_TOOL_COMMENT: { label: "comment" },
  RESEARCH_GRANT_COMMENT: { label: "comment" },
  COURSE_COMMENT: { label: "comment" },
  EXAM_QUESTION_COMMENT: { label: "comment" },
  EXAM_COMMENT: { label: "comment" },
  CONTRIBUTION_COMMENT: { label: "comment" },
  PUBLICATION_COMMENT: { label: "comment" },
  RESEARCH_SURVEY_COMMENT: { label: "comment" },
};

const ACTIVITY_ACTION: Record<string, string> = {
  VOTED: "voted on",
  COMMENTED: "commented",
  REPLIED: "replied",
  FOLLOWED: "followed",
  PUBLISHED: "published",
  PARTICIPATED: "participated in",
};

/** Route prefix used to build a clickable link from an activity row's module. */
const MODULE_ROUTE: Record<string, string> = {
  SOCIAL_POST: "/feed",
  ARTICLE: "/blogs",
  PUBLICATION: "/publications",
  JOURNAL: "/journal-finder",
  RESEARCH_TOOL: "/research-tools",
  RESEARCH_GRANT: "/grants",
  COURSE: "/courses",
  EXAM_QUESTION: "/learn/questions",
  EXAM_QUESTION_ANSWER: "/learn/questions",
  ADMISSION: "/admissions",
  CALL_FOR_PAPER: "/call-for-papers",
  ACADEMIC_POSITION: "/academic-positions",
  HELP_POST: "/help",
  EXAM: EXAMS_BASE_PATH,
  CONTRIBUTION: "/contributions",
  SUPERVISOR: "/supervisor",
  RECOMMENDATION: "/supervisor",
  RESEARCH_SURVEY: "/surveys",
};

function baseModule(moduleType: string): string {
  return moduleType.replace(/_COMMENT$/, "");
}

/** Build the route-ready href for a comment / comment-vote activity row. */
function commentHref(item: ActivityItem): string | undefined {
  const parent = item.parentEntityId;
  if (!parent) return undefined;
  const prefix = MODULE_ROUTE[baseModule(item.moduleType)];
  const base = prefix ? `${prefix}/${parent}` : parent;
  const child = item.entityChildId ? `#comment-${item.entityChildId}` : "";
  return `${base}${child}`;
}

export function ActivityItemCard({ item }: { item: ActivityItem }) {
  const meta = ACTIVITY_META[item.moduleType] ?? { label: "content" };
  const DELIM = "|||";
  const parts = item.entityTitle.split(DELIM);
  const isExamActivity =
    item.moduleType === "EXAM" || item.moduleType === "RESULT";
  const examPostType = isExamActivity ? parts[1] : undefined;
  const label =
    isExamActivity && examPostType
      ? examActivityLabel(examPostType)
      : meta.label;

  // Comments/replies jump straight to the post's comment section. The base
  // href comes from ACTIVITY_META; we append the `#comments` anchor the post
  // pages already expose (see DetailPageCardShell footerCommentsHref).
  const baseHref = meta.href?.(item.entityId);
  const isCommentAction =
    item.action === "COMMENTED" ||
    item.action === "REPLIED" ||
    item.moduleType.endsWith("_COMMENT");
  // Comment / comment-vote rows link straight to the comment anchor on the
  // parent page; everything else links to the content page as before.
  const href = isCommentAction ? commentHref(item) : baseHref;

  const Icon =
    item.action === "COMMENTED"
      ? MessageSquare
      : item.action === "REPLIED"
        ? Reply
        : item.action === "PUBLISHED"
          ? FileText
          : ThumbsUp;

  // Structured entityTitle delimiter used by formatCommentActivityTitle
  // (transactions.ts) and the recommendation activity builder
  // (actions/recommendations.ts). Keep in sync with those.
  const displayEntityTitle = isExamActivity ? parts[0] : item.entityTitle;

  // Publish + Recommendation is rendered as "recommended ..." instead of "published".
  const actionText =
    item.action === "PUBLISHED" && item.moduleType === "RECOMMENDATION"
      ? "recommended"
      : (ACTIVITY_ACTION[item.action] ?? "interacted with");

  const linkCls =
    "wrap-anywhere font-semibold text-blue-600 hover:underline dark:text-blue-400";
  const plainCls =
    "wrap-anywhere font-semibold text-slate-700";
  const boldCls = "font-semibold text-slate-800 dark:text-slate-100";

  // Render the main related-entity title as a link (when a route exists) or plain bold text.
  // Titles are plain text (post titles, names) — strip any HTML so tags never leak.
  // (Recommendation feedback is rich HTML and gets its own RichContent branch below.)
  const renderEntityTitle = (title: string) => {
    const plain = stripHtmlTags(title ?? "");
    return plain ? (
      href ? (
        <Link prefetch={false} href={href} className={linkCls}>
          &ldquo;{plain}&rdquo;
        </Link>
      ) : (
        <span className={plainCls}>&ldquo;{plain}&rdquo;</span>
      )
    ) : null;
  };

  // Render user-supplied content (comments, replies) prominently.
  // Comments/replies are plain text — strip any HTML so tags never leak.
  const renderSnippet = (text: string) => {
    const plain = stripHtmlTags(text ?? "");
    return plain ? (
      <span className={plainCls}>&ldquo;{plain}&rdquo;</span>
    ) : null;
  };

  // Render rich-text HTML (recommendation feedback) with full formatting,
  // exactly like RecommendationCard does — never as raw tag soup.
  // NOTE: must be a <div> (not <span>/<p>): RichContent itself renders a
  // <div>, and <div> cannot be a descendant of <p> or <span> — that breaks
  // hydration ("In HTML, <div> cannot be a descendant of <p>").
  const renderRichSnippet = (html: string | undefined) =>
    html?.trim() ? (
      <div className="mt-2 font-normal">
        <RichContent
          content={html}
          className="text-slate-600 dark:text-slate-300 text-sm [&_p]:my-0"
        />
      </div>
    ) : null;

  const renderDescription = () => {
    // Recommendation feedback is rich-text HTML, so it needs special handling
    // everywhere it can surface (publish, vote, comment, reply).
    const isRecommendation =
      item.moduleType === "RECOMMENDATION" ||
      item.moduleType === "RECOMMENDATION_COMMENT";
    switch (item.action) {
      case "COMMENTED": {
        // Format: postTitle ||| commentContent
        const [postTitle, commentContent] = parts;
        // On a recommendation, postTitle is rich-text feedback HTML — link a
        // plain-text excerpt so tags never leak (feedback itself lives on the
        // recommendation page behind the link).
        if (isRecommendation) {
          const plainTitle = stripHtmlTags(postTitle || item.entityTitle);
          const excerpt = plainTitle ? plainTitle.substring(0, 120) : "";
          return (
            <>
              {" "}
              {renderSnippet(commentContent)} on the{" "}
              <span className={boldCls}>{label}</span>{" "}
              {excerpt ? (
                href ? (
                  <Link prefetch={false} href={href} className={linkCls}>
                    &ldquo;{excerpt}&rdquo;
                  </Link>
                ) : (
                  <span className={plainCls}>&ldquo;{excerpt}&rdquo;</span>
                )
              ) : null}
            </>
          );
        }
        return (
          <>
            {" "}
            {renderSnippet(commentContent)} on the{" "}
            <span className={boldCls}>{label}</span>{" "}
            {renderEntityTitle(postTitle || item.entityTitle)}
          </>
        );
      }
      case "REPLIED": {
        // Format: postTitle ||| replyContent ||| parentCommentContent
        const [postTitle, replyContent, parentCommentContent] = parts;
        if (isRecommendation) {
          const plainTitle = stripHtmlTags(postTitle || item.entityTitle);
          const excerpt = plainTitle ? plainTitle.substring(0, 120) : "";
          const titleNode = excerpt ? (
            href ? (
              <Link prefetch={false} href={href} className={linkCls}>
                &ldquo;{excerpt}&rdquo;
              </Link>
            ) : (
              <span className={plainCls}>&ldquo;{excerpt}&rdquo;</span>
            )
          ) : null;
          if (parentCommentContent) {
            return (
              <>
                {" "}
                {renderSnippet(replyContent)} on the comment{" "}
                {renderSnippet(parentCommentContent)} for the{" "}
                <span className={boldCls}>{label}</span> {titleNode}
              </>
            );
          }
          // Fallback when the parent comment isn't present (legacy data).
          return (
            <>
              {" "}
              {renderSnippet(replyContent)} on the{" "}
              <span className={boldCls}>{label}</span> {titleNode}
            </>
          );
        }
        if (parentCommentContent) {
          return (
            <>
              {" "}
              {renderSnippet(replyContent)} on the comment{" "}
              {renderSnippet(parentCommentContent)} for the{" "}
              <span className={boldCls}>{label}</span>{" "}
              {renderEntityTitle(postTitle || item.entityTitle)}
            </>
          );
        }
        // Fallback when the parent comment isn't present (legacy data).
        return (
          <>
            {" "}
            {renderSnippet(replyContent)} on the{" "}
            <span className={boldCls}>{label}</span>{" "}
            {renderEntityTitle(postTitle || item.entityTitle)}
          </>
        );
      }
      case "VOTED":
        // A vote on a recommendation stores the rich-text feedback HTML as the
        // title — the formatted body renders as a sibling block below (see
        // renderRichBlock), never nested inside this inline headline.
        if (item.moduleType === "RECOMMENDATION") {
          return (
            <>
              {" "}
              the <span className={boldCls}>{label}</span>{" "}
              {href ? (
                <Link prefetch={false} href={href} className={linkCls}>
                  view recommendation
                </Link>
              ) : (
                <span className={boldCls}>recommendation</span>
              )}
            </>
          );
        }
        return (
          <>
            {" "}
            the <span className={boldCls}>{label}</span>{" "}
            {renderEntityTitle(displayEntityTitle)}
          </>
        );
      case "FOLLOWED":
        return (
          <>
            {" "}
            {renderEntityTitle(displayEntityTitle) ?? (
              <span className={plainCls}>a scholar</span>
            )}
          </>
        );
      case "PUBLISHED": {
        if (item.moduleType === "RECOMMENDATION") {
          // Format: supervisorName ||| feedback (rich-text HTML) — the
          // formatted body renders as a sibling block below (see
          // renderRichBlock), never nested inside this inline headline.
          const [supervisorName] = parts;
          return (
            <>
              {" "}
              <span className={boldCls}>a recommendation</span> for supervisor{" "}
              {href ? (
                <Link prefetch={false} href={href} className={linkCls}>
                  {supervisorName || "scholar"}
                </Link>
              ) : (
                <span className={boldCls}>{supervisorName || "scholar"}</span>
              )}
            </>
          );
        }
        if (item.moduleType === "JOURNAL_REVIEW") {
          // Format: journalTitle ||| feedback (rich-text HTML). A review has
          // no title of its own, so link a plain-text excerpt of the feedback
          // and name the journal it belongs to instead of leaking the raw
          // delimiter into the headline.
          const [journalTitle, feedback] = parts;
          const [journalId] = item.entityId.split("/");
          const excerpt = stripHtmlTags(feedback || "").substring(0, 120);
          const journalName = stripHtmlTags(journalTitle || "");
          return (
            <>
              {" "}
              <span className={boldCls}>a journal review</span>{" "}
              {excerpt ? (
                href ? (
                  <Link prefetch={false} href={href} className={linkCls}>
                    &ldquo;{excerpt}&rdquo;
                  </Link>
                ) : (
                  <span className={plainCls}>&ldquo;{excerpt}&rdquo;</span>
                )
              ) : null}
              {journalName ? (
                <>
                  {" "}
                  in the journal{" "}
                  {journalId ? (
                    <Link
                      prefetch={false}
                      href={`/journal-finder/${journalId}`}
                      className={linkCls}
                    >
                      &ldquo;{journalName}&rdquo;
                    </Link>
                  ) : (
                    <span className={plainCls}>
                      &ldquo;{journalName}&rdquo;
                    </span>
                  )}
                </>
              ) : null}
            </>
          );
        }
        return (
          <>
            {" "}
            <span className={boldCls}>{label}</span>{" "}
            {renderEntityTitle(displayEntityTitle)}
          </>
        );
      }
      default:
        return <> {renderEntityTitle(displayEntityTitle)}</>;
    }
  };

  // Sibling block for rich-text bodies (recommendation feedback HTML).
  // Rendered OUTSIDE the inline headline <p> — RichContent renders a <div>
  // and <div> cannot be a descendant of <p> (hydration error).
  const renderRichBlock = () => {
    if (item.moduleType !== "RECOMMENDATION") return null;
    const html =
      item.action === "PUBLISHED"
        ? parts[1] || item.entityTitle
        : item.action === "VOTED"
          ? item.entityTitle
          : null;
    return renderRichSnippet(html ?? undefined);
  };

  return (
    <div className="sb-card p-4">
      <div className="flex items-start gap-3">
        <Icon className="mt-1 h-5 w-5 flex-shrink-0 text-slate-400" />
        <div className="flex-1 min-w-0">
          <p className="text-slate-600 dark:text-slate-300 min-w-0 w-full">
            <span className={boldCls}>{actionText}</span>
            {renderDescription()}
          </p>
          {renderRichBlock()}
          <p className="mt-1 wrap-break-word text-sm text-slate-500 dark:text-slate-400">
            {formatTimeAgo(new Date(item.createdAt))}
          </p>
        </div>
      </div>
    </div>
  );
}
