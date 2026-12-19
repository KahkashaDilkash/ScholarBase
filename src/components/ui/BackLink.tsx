import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/**
 * Canonical Back navigation link shared across detail, create/edit, and
 * Learning Zone hub pages.
 */
export function BackLink({
  href,
  label,
  className = "mb-6",
}: {
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <Link
      prefetch={false}
      href={href}
      className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:text-slate-300 dark:hover:bg-slate-800 ${className}`.trim()}
    >
      <ChevronLeft className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </Link>
  );
}

