import Link from "next/link";
import { buildMetadata } from "@/lib/seo";
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Code2,
  Globe2,
  Search,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";
import { SEO_PAGES } from "@/constants/seo";

export const metadata = buildMetadata({
  title: SEO_PAGES.about.title,
  description: SEO_PAGES.about.description,
  path: SEO_PAGES.about.path,
  keywords: SEO_PAGES.about.keywords,
});

const features = [
  {
    icon: BookOpen,
    title: "Share What Matters",
    description:
      "Publish articles, admission updates, journal calls, academic positions, events, and results — all in one place, visible to scholars everywhere.",
  },
  {
    icon: BookOpenCheck,
    title: "Systematic Reviews in Scholar Synth",
    description:
      "Run PRISMA 2020 literature reviews with journal-tier filters (ABDC, Scopus, WoS), blind dual-screening, local PDF parsing, and grounded extraction to Excel, BibTeX, or RIS.",
  },
  {
    icon: BookMarked,
    title: "Exam Prep in the Learning Zone",
    description:
      "Practice UGC-NET, SET, and BET previous-year questions with peer-reviewed explanations, timed CBT mocks, and leaderboards — free.",
  },
  {
    icon: Users,
    title: "A Community That Votes",
    description:
      "Community-driven voting surfaces the most useful contributions, so good academic work gets the visibility it deserves.",
  },
  {
    icon: Search,
    title: "Journal Finder, Supervisor Suggest & Tools",
    description:
      "Match your abstract to journals in Journal Finder, read honest supervisor experiences, and discover research tools, grants, surveys, and courses.",
  },
  {
    icon: Globe2,
    title: "Borderless Access",
    description:
      "No paywalls, no subscriptions, no gatekeeping. Every scholar — from Mumbai to Nairobi to São Paulo — gets the same free access.",
  },
  {
    icon: Shield,
    title: "Integrity by Design",
    description:
      "Scholar Shield checks AI writing risk right in your browser — your text is never uploaded — and helps you restructure flagged prose before you publish.",
  },
];

export default function AboutPage() {
  return (
    <main className="min-h-screen py-6 sm:py-16 md:py-20">
      <div className="w-full px-2 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl">
          {/* Hero */}
          <div className="text-center mb-12 sm:mb-16">
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold text-slate-950 dark:text-slate-50 mb-4 sm:mb-6">
              About ScholarBase
            </h1>
            <p className="text-xl sm:text-2xl text-slate-600 dark:text-slate-400">
              A free, community-driven home for the global academic community —
              built by scholars, for scholars.
            </p>
          </div>

          {/* Our Story */}
          <section className="mb-12 sm:mb-16">
            <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Why We Built This
            </h2>
            <div className="space-y-4 text-lg text-slate-600 dark:text-slate-400 leading-relaxed">
              <p>
                Every researcher knows the struggle. Important opportunities —
                Admissions, journal calls, conference deadlines, academic positions
                — are scattered across dozens of websites, WhatsApp
                groups, mailing lists, and screenshots that get lost in the
                noise. Meanwhile, academic social networks that do exist are
                either paywalled, ad-heavy, or designed for institutions rather
                than individuals.
              </p>
              <p>
                ScholarBase started with a simple question:{" "}
                <strong className="text-slate-900 dark:text-slate-200">
                  why should a brilliant student&apos;s access to opportunity
                  depend on being in the right group chat?
                </strong>{" "}
                We decided the answer was to build one open platform where the
                academic community itself shares, discovers, and discusses what
                matters — and where the best contributions rise to the top
                through community votes, not advertising budgets.
              </p>
              <p>
                The AI era made this worse. Writing tools now produce fluent
                academic prose in seconds, so scholars face a double bind:
                professors suspect machine-written text, and honest writers
                struggle to prove their own voice is their own. Scholar Shield
                came out of that gap — an AI writing-risk checker that runs
                entirely in your browser, so you can audit your own drafts
                without handing your unpublished research to anyone else.
              </p>
              <p>
                The same belief shaped our newer tools. Scholar Synth turns a
                chaotic pile of papers into a reproducible PRISMA 2020
                systematic review — journal-tier filtering, blind screening,
                and grounded extraction, with PDFs parsed locally in your
                browser. The Learning Zone opens UGC-NET, SET, and BET exam prep
                to anyone with a browser: previous-year questions, timed CBT
                mocks, and peer-reviewed explanations, free of charge.
              </p>
              <p>
                And we are{" "}
                <strong className="text-slate-900 dark:text-slate-200">
                  open source
                </strong>{" "}
                — built for the community, by the community. There is no company
                behind ScholarBase, no investors, and no revenue engine.
                Everything we write is public, and anyone can read it,
                contribute to it, or build on it. That independence is a
                feature: it means ScholarBase answers only to its users, and
                every feature we ship is chosen because the community asked for
                it — not because it pays.
              </p>
            </div>
          </section>

          {/* What ScholarBase Does */}
          <section className="mb-12 sm:mb-16">
            <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100 mb-6">
              How ScholarBase Helps Academia Globally
            </h2>
            <div className="grid gap-4 sm:gap-6 sm:grid-cols-2">
              {features.map(({ icon: Icon, title, description }) => (
                <div
                  key={title}
                  className="sb-card-flush rounded-xl border p-5 sm:p-6"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/30">
                      <Icon className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {title}
                    </h3>
                  </div>
                  <p className="text-lg text-slate-600 dark:text-slate-400 leading-relaxed">
                    {description}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Our Values */}
          <section className="sb-overlay mb-12 sm:mb-16 rounded-2xl border p-6 sm:p-8 md:p-10">
            <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100 mb-4">
              What We Believe
            </h2>
            <ul className="space-y-3 text-lg text-slate-600 dark:text-slate-400">
              <li className="flex gap-3">
                <Code2 className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-slate-200">
                    We are open source.
                  </strong>{" "}
                  Built for the community, by the community — every line of code
                  is public and Everyone can contribute.
                </span>
              </li>
              <li className="flex gap-3">
                <Sparkles className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-slate-200">
                    Knowledge should be free.
                  </strong>{" "}
                  No paywalls, no premium tiers for core features, ever.
                </span>
              </li>
              <li className="flex gap-3">
                <Users className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-slate-200">
                    Reputation is earned, not bought.
                  </strong>{" "}
                  Community votes decide what deserves attention.
                </span>
              </li>
              <li className="flex gap-3">
                <Globe2 className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-slate-200">
                    Opportunity should not depend on geography.
                  </strong>{" "}
                  A scholar anywhere deserves access to everything.
                </span>
              </li>
              <li className="flex gap-3">
                <Shield className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-slate-200">
                    Privacy is a feature.
                  </strong>{" "}
                  Scholar Shield analyses your drafts on your own device —
                  your unpublished work never leaves it.
                </span>
              </li>
            </ul>
          </section>

          {/* CTA */}
          <section className="text-center">
            <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Join the Community
            </h2>
            <p className="text-lg text-slate-600 dark:text-slate-400 mb-6 max-w-xl mx-auto">
              Whether you&apos;re a PhD aspirant, a professor, a journal editor,
              or simply curious — there&apos;s a place for you here.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                prefetch={false}
                href="/"
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-base font-semibold text-white transition hover:bg-blue-700"
              >
                Explore ScholarBase
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                prefetch={false}
                href="/contact"
                className="inline-flex items-center gap-2 rounded-xl border sb-soft px-6 py-3 text-base font-semibold text-slate-700 transition hover:bg-(--surface-strong) dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Get in Touch
              </Link>
            </div>
          </section>

          {/* Asterisk note */}
          <p className="mt-12 text-center text-sm text-slate-400 dark:text-slate-500 italic">
            * Yes, every em dash on this page was placed by a human with great
            care and questionable restraint — not by AI. If you find an em dash
            you don&apos;t like, that&apos;s on us, personally.
          </p>
        </div>
      </div>
    </main>
  );
}
