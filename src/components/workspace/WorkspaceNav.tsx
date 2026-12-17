"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenCheck, Plus } from "lucide-react";

const AUTHOR_LINKS = [{ href: "/workspace/submissions", label: "My submissions" }] as const;
const EDITOR_LINKS = [
  { href: "/workspace/editorial", label: "Editorial desk" },
  { href: "/workspace/editorial/board", label: "Decision board" },
  { href: "/workspace/editorial/settings", label: "Venue settings" },
] as const;

/**
 * Workspace navigation.
 *
 * Only routes that exist are listed. `Administration` is added for a platform
 * administrator; venue settings explain when a user holds no editor-in-chief
 * seat. The primary action is always visible: a new submission is the one thing
 * a signed-in author or editor most often comes here to do.
 *
 * "Publishing workspace" is a non-clickable brand element for now; nav pills
 * remain as the navigation.
 */
export function WorkspaceNav({ isAdmin, hasEditorialAccess }: { isAdmin: boolean; hasEditorialAccess: boolean }) {
  const pathname = usePathname();

  const links = [
    ...AUTHOR_LINKS,
    ...(hasEditorialAccess ? EDITOR_LINKS : []),
    ...(isAdmin ? [{ href: "/workspace/admin", label: "Administration" } as const] : []),
  ];
  const activeHref = links
    .toSorted((a, b) => b.href.length - a.href.length)
    .find((link) => pathname === link.href || pathname.startsWith(`${link.href}/`))?.href;

  return (
    <nav aria-label="Workspace" className="border-b border-slate-200/80 pb-4 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950">
            <BookOpenCheck
              className="h-5 w-5"
              aria-hidden="true"
            />
          </span>
          <div>
            <span className="block text-base font-semibold text-slate-950 dark:text-slate-50">
              Publishing workspace
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Submit research, follow decisions, and manage your editorial work.
            </span>
          </div>
        </div>
        <Link
          href="/workspace/submissions/new"
          className="sb-button-primary inline-flex items-center gap-1.5"
          prefetch={false}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New submission
        </Link>
      </div>

      <div className="mt-4 overflow-x-auto">
        <ul className="flex w-max min-w-full gap-1.5 rounded-2xl border border-slate-200/80 bg-white/80 p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-950/80 sm:min-w-0">
          {links.map((link) => {
            const active = activeHref === link.href;

            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "block whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition",
                    active
                      ? "bg-slate-950 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-50",
                  ].join(" ")}
                  prefetch={false}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
