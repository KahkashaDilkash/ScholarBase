import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  FileCheck2,
  GitBranch,
  Lock,
  Search,
} from "lucide-react";
import { FreeToolsSuite } from "@/components/synth/FreeToolsSuite";
import { SynthDashboard, type DashboardProjectCard } from "@/components/synth/SynthDashboard";
import { SEO_PAGES } from "@/constants/seo";
import prisma from "@/lib/db";
import { buildMetadata } from "@/lib/seo";
import { getUtcDateKey } from "@/lib/synth/extractor";
import { createClient } from "@/utils/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildMetadata({
  title: SEO_PAGES.synth.title,
  description: SEO_PAGES.synth.description,
  path: SEO_PAGES.synth.path,
  section: SEO_PAGES.synth.section,
  keywords: [
    "PRISMA 2020 literature review tool",
    "ABDC journal filter OpenAlex",
    "Scopus Q1 literature matrix",
    "RIS BibTeX journal ranking tagger",
    "systematic literature review software free",
    "Scholar Synth",
  ],
});

const PILLARS = [
  {
    icon: <Search className="h-5 w-5 text-sky-600" />,
    title: "Journal-Quality-Aware Search",
    desc: "Filter OpenAlex works directly by ABDC (A*/A/B), Scopus (Q1–Q4), Web of Science (SSCI/SCIE), and JCR Impact Factor via ScholarBase's verified journal catalog.",
  },
  {
    icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
    title: "PRISMA 2020 & Blind Dual-Screening",
    desc: "Two-stage screening (Title/Abstract → Full-Text) with structured exclusion reasons, Cohen's κ inter-rater agreement, and immutable search audit logs.",
  },
  {
    icon: <Lock className="h-5 w-5 text-amber-600" />,
    title: "Zero-Liability Local PDF Parsing",
    desc: "Drop paywalled university PDFs directly in your browser—parsed 100% locally on your device so copyrighted files never touch our servers.",
  },
  {
    icon: <FileCheck2 className="h-5 w-5 text-purple-600" />,
    title: "Verbatim-Quote Grounded Matrix",
    desc: "Extract Methodology, Tools, Sample Size, Findings, and Research Gaps with deterministic verbatim-quote verification and one-click .xlsx / .bib / .ris exports.",
  },
  {
    icon: <GitBranch className="h-5 w-5 text-rose-600" />,
    title: "Backward & Forward Snowballing",
    desc: "Pull referenced works and citing papers on any record, auto-deduplicated against your review queue and badged with ABDC/Scopus tiers.",
  },
  {
    icon: <BookOpenCheck className="h-5 w-5 text-indigo-600" />,
    title: "100% Free + Unlimited BYOK",
    desc: "Start immediately with free server AI extractions or paste your own Google AI Studio key for high-volume thesis chapters.",
  },
];

export default async function SynthPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};
  const rawJournalId = typeof params.journalId === "string" ? params.journalId.trim() : "";

  const supabase = await createClient();
  const [
    {
      data: { user },
    },
    initialJournal,
  ] = await Promise.all([
    supabase.auth.getUser(),
    rawJournalId
      ? prisma.journal.findFirst({
          where: { id: rawJournalId, isDeleted: false },
          select: { id: true, title: true },
        })
      : Promise.resolve(null),
  ]);

  let cards: DashboardProjectCard[] = [];
  let dailyUsage = 0;

  if (user) {
    const dateKey = getUtcDateKey();
    const [owned, shared, usage] = await Promise.all([
      prisma.reviewProject.findMany({
        where: { userId: user.id },
        include: { _count: { select: { papers: true, collaborators: true } } },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.reviewCollaborator.findMany({
        where: { userId: user.id },
        include: {
          project: {
            include: { _count: { select: { papers: true, collaborators: true } } },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.synthUsage.findUnique({
        where: { userId_dateKey: { userId: user.id, dateKey } },
        select: { extractionsCount: true },
      }),
    ]);

    cards = [
      ...owned.map((p) => ({
        ...p,
        role: "OWNER" as const,
      })),
      ...shared.map((s) => ({
        ...s.project,
        role: s.role,
      })),
    ];
    dailyUsage = usage?.extractionsCount ?? 0;
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-8 px-3 py-6 sm:px-6 sm:py-8">
      <div id="synth-workspace-top">
        <SynthDashboard
          projects={cards}
          dailyUsage={dailyUsage}
          initialJournal={initialJournal}
        />
      </div>

      <div id="free-tools" className="scroll-mt-20">
        <FreeToolsSuite
          initialJournal={initialJournal}
          projects={cards
            .filter((c) => c.role !== "VIEWER")
            .map((c) => ({ id: c.id, title: c.title }))}
        />
      </div>

      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-sky-500/25 bg-sky-500/5 p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-950 sm:text-lg dark:text-white">
            Browse Analyzed Top-Tier Papers
          </h2>
          <p className="text-xs text-slate-600 sm:text-sm dark:text-slate-300">
            Explore full-text verified methodology breakdowns, datasets, tools, and research gaps across ABDC, SJR Q1, JCR Q1, and WoS journals.
          </p>
        </div>
        <Link
          href="/synth/papers"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 sm:text-sm dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          Explore Paper Directory
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-950 sm:text-2xl dark:text-white">
          Why Scholars Switch to Scholar Synth
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PILLARS.map((item) => (
            <div
              key={item.title}
              className="rounded-3xl border border-slate-200/80 bg-white/85 p-5 dark:border-slate-800 dark:bg-slate-900/80"
            >
              <div className="mb-3 inline-flex rounded-2xl bg-slate-100 p-2.5 dark:bg-slate-800">
                {item.icon}
              </div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                {item.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
