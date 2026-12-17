import Link from "next/link";
import { ClipboardCheck, Flame, HelpCircle, Trophy } from "lucide-react";

export type LearningZoneTab = "questions" | "mocks" | "leaderboards" | "trending";

const TABS: Array<{
  id: LearningZoneTab;
  label: string;
  href: string;
  icon: React.ReactNode;
}> = [
  {
    id: "questions",
    label: "Question Bank",
    href: "/learn?tab=questions",
    icon: <HelpCircle className="h-4 w-4" />,
  },
  {
    id: "mocks",
    label: "CBT Mocks",
    href: "/learn?tab=mocks",
    icon: <ClipboardCheck className="h-4 w-4" />,
  },
  {
    id: "leaderboards",
    label: "Leaderboards",
    href: "/learn?tab=leaderboards",
    icon: <Trophy className="h-4 w-4" />,
  },
  {
    id: "trending",
    label: "Trending",
    href: "/learn?tab=trending",
    icon: <Flame className="h-4 w-4" />,
  },
];

export function LearningZoneTabs({ activeTab }: { activeTab: LearningZoneTab }) {
  return (
    <div
      role="tablist"
      aria-label="Learning Zone sections"
      className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white/80 p-1.5 dark:border-slate-800 dark:bg-slate-900/70"
    >
      {TABS.map((item) => {
        const isActive = item.id === activeTab;
        return (
          <Link
            key={item.id}
            role="tab"
            aria-selected={isActive}
            href={item.href}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
              isActive
                ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            }`}
            prefetch={false}
          >
            {item.icon}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
