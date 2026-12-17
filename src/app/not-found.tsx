import { FileSearch } from "lucide-react";
import Link from "next/link";
import { BackButton } from "@/components/navigation/BackButton";

export default function NotFound() {
  return (
    <main className="flex h-[calc(100vh-120px)] flex-col items-center justify-center px-4">
      <div className="flex w-full max-w-md flex-col items-center rounded-[32px] border border-dashed border-slate-200 bg-white/80 px-6 py-16 text-center shadow-sm dark:border-slate-700 dark:bg-slate-800/80">
        <div className="mb-8 flex h-24 w-24 items-center justify-center rounded-full bg-slate-50 ring-[12px] ring-slate-50/50 dark:bg-slate-800 dark:ring-slate-800/50">
          <FileSearch className="h-12 w-12 text-slate-400 dark:text-slate-500" />
        </div>

        <h1 className="mb-3 text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
          Page Not Found
        </h1>
        <p className="mb-8 text-sm font-medium leading-relaxed text-slate-600 dark:text-slate-400">
          We couldn&apos;t find the page you were looking for. It may have been
          moved, deleted, or never existed.
        </p>

        <div className="flex flex-wrap justify-center gap-3">
          <BackButton className="rounded-xl border border-slate-200 bg-white px-8 py-3.5 font-semibold text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800">
            Go Back
          </BackButton>
          <Link prefetch={false}
            href="/"
            className="rounded-xl bg-slate-950 px-8 py-3.5 font-semibold text-white shadow-sm transition-all hover:bg-slate-800 hover:ring-4 hover:ring-slate-100 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:ring-slate-700"
          >
            Return to Home
          </Link>
        </div>
      </div>
    </main>
  );
}
