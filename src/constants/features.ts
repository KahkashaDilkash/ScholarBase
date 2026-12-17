import type { LucideIcon } from "lucide-react";
import {
  BarChart2,
  BookCopy,
  BookMarked,
  BookOpen,
  Briefcase,
  Calendar,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  HandCoins,
  HelpCircle,
  MessageCircle,
  Newspaper,
  Search,
  Shield,
  Sparkles,
  Star,
  Users,
} from "lucide-react";

import { EXAMS_BASE_PATH } from "@/lib/exams/routes";

/**
 * The single source of truth for public feature navigation and marketing.
 *
 * The homepage feature grid and the sidebar menu used to keep separate lists,
 * so a new module could land in one (Scholar Synth in the sidebar) and never
 * reach the other. Both now render from this catalog; add a feature here and
 * choose which surfaces it appears on (`onHome` / `inSidebar`).
 *
 * Hidden surfaces:
 * - `hiddenWhenComingSoon` follows the Contributions flag in `feature-flags.ts`.
 * - Publishing (journals/conferences) is intentionally absent until that
 *   framework is ready; only the admin workspace icon links to it today.
 */
export type SiteFeature = {
  id: string;
  name: string;
  description: string;
  href: string;
  icon: LucideIcon;
  onHome: boolean;
  inSidebar: boolean;
  /** Menu position in the sidebar; ignored when `inSidebar` is false. */
  sidebarOrder?: number;
  hiddenWhenComingSoon?: boolean;
};

export const SITE_FEATURES: SiteFeature[] = [
  {
    id: "shield",
    name: "Scholar Shield",
    description:
      "Check AI writing risk on-device and restructure flagged prose.",
    href: "/shield",
    icon: Shield,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 4,
  },
  {
    id: "feed",
    name: "Research Feed",
    description:
      "Share research updates, find co-authors, and connect with scholars.",
    href: "/feed",
    icon: Newspaper,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 1,
  },
  {
    id: "scholars",
    name: "Research Scholars",
    description:
      "Explore researchers, collaborators, and peers across the community.",
    href: "/scholars",
    icon: Users,
    onHome: false,
    inSidebar: true,
    sidebarOrder: 2,
  },
  {
    id: "blogs",
    name: "Research Blogs",
    description: "Publish and read research articles and insights.",
    href: "/blogs",
    icon: FileText,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 17,
  },
  {
    id: "research-tools",
    name: "Research Tools",
    description: "Discover tools and software for your research.",
    href: "/research-tools",
    icon: Search,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 15,
  },
  {
    id: "netnokit",
    name: "NetnoKit",
    description: "Export YouTube and Instagram comments for netnography.",
    href: "/research-tools/netnography-exporter",
    icon: Download,
    onHome: true,
    inSidebar: false,
  },
  {
    id: "journal-finder",
    name: "Journal Finder",
    description:
      "Match your paper abstract to journal scopes and compare journal information.",
    href: "/journal-finder",
    icon: BookCopy,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 5,
  },
  {
    id: "synth",
    name: "Scholar Synth",
    description:
      "Run PRISMA 2020 systematic literature reviews with journal-tier filters, blind screening, and grounded extraction.",
    href: "/synth",
    icon: Sparkles,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 6,
  },
  {
    id: "supervisors",
    name: "Supervisor Suggest",
    description: "Find supervisors, add profiles, and share experiences.",
    href: "/supervisor",
    icon: Star,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 14,
  },
  {
    id: "call-for-papers",
    name: "Call for Papers",
    description: "Academic conferences, workshops, and seminars.",
    href: "/call-for-papers",
    icon: Calendar,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 11,
  },
  {
    id: "admissions",
    name: "Admissions",
    description: "PhD and research program admissions worldwide.",
    href: "/admissions",
    icon: GraduationCap,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 10,
  },
  {
    id: "courses",
    name: "Research Courses",
    description: "Access educational courses and research study material.",
    href: "/courses",
    icon: BookOpen,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 16,
  },
  {
    id: "learn",
    name: "Learning Zone",
    description:
      "UGC-NET, SET & BET question bank, CBT mocks, and leaderboards.",
    href: "/learn",
    icon: BookMarked,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 8,
  },
  {
    id: "academic-positions",
    name: "Academic Positions",
    description: "Postdocs, research staff, and faculty openings.",
    href: "/academic-positions",
    icon: Briefcase,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 13,
  },
  {
    id: "surveys",
    name: "Research Survey",
    description: "Participate in or create academic surveys.",
    href: "/surveys",
    icon: ClipboardList,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 7,
  },
  {
    id: "exams",
    name: "Exam Updates",
    description:
      "Exam notifications, admit cards, answer keys, cut-offs, counselling, and results.",
    href: EXAMS_BASE_PATH,
    icon: BarChart2,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 9,
  },
  {
    id: "help",
    name: "Scholar Suggest",
    description: "Get assistance and support from the community.",
    href: "/help",
    icon: HelpCircle,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 19,
  },
  {
    id: "messages",
    name: "Messages",
    description: "Chat with other scholars on the platform.",
    href: "/messages",
    icon: MessageCircle,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 3,
  },
  {
    id: "contributions",
    name: "Contributions",
    description: "Support the platform and track contributions.",
    href: "/contributions",
    icon: CreditCard,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 18,
    hiddenWhenComingSoon: true,
  },
  {
    id: "grants",
    name: "Research Grants",
    description: "Discover and apply for research grants.",
    href: "/grants",
    icon: HandCoins,
    onHome: true,
    inSidebar: true,
    sidebarOrder: 12,
  },
];

/** Features for the homepage grid, respecting the Contributions gate. */
export function homeFeatures(isComingSoon: boolean): SiteFeature[] {
  return SITE_FEATURES.filter(
    (feature) => feature.onHome && (!feature.hiddenWhenComingSoon || !isComingSoon),
  );
}

/** Features for the sidebar menu, respecting the Contributions gate. */
export function sidebarFeatures(isComingSoon: boolean): SiteFeature[] {
  return SITE_FEATURES.filter(
    (feature) =>
      feature.inSidebar && (!feature.hiddenWhenComingSoon || !isComingSoon),
  ).sort((a, b) => (a.sidebarOrder ?? 0) - (b.sidebarOrder ?? 0));
}
