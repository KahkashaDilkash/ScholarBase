import type { ReactNode } from "react";
import { BackLink } from "@/components/ui/BackLink";

const clsx = (...inputs: Array<string | false | null | undefined>) =>
  inputs.filter(Boolean).join(" ");

export type CreateOrEditPageShellProps = {
  title: string;
  description?: string;
  backHref: string;
  backLabel?: string; // includes leading "" if desired
  maxWidth?: "sm" | "md" | "lg" | "xl";
  className?: string;
  children: ReactNode;
};

export default function CreateOrEditPageShell({
  title,
  description,
  backHref,
  backLabel = "Back",
  maxWidth = "md",
  className,
  children,
}: CreateOrEditPageShellProps) {
  const maxWidthClass = {
    sm: "max-w-3xl",
    md: "max-w-4xl",
    lg: "max-w-5xl",
    xl: "max-w-6xl",
  }[maxWidth];

  return (
    <main
      className={clsx(
        // ⚡ The root layout's <main> already carries `.sb-shell`
        // (`w-full px-4 sm:px-6 lg:px-8`, globals.css), so this shell must NOT add
        // horizontal padding again. It previously declared `px-0 sm:px-6 lg:px-8`,
        // which double-padded every breakpoint from `sm` up (16 + 24 = 40px) and
        // left the card bleeding to the viewport edges on mobile. Vertical rhythm
        // only — matching Navbar/Footer, which also pair `.sb-shell` with `py-*`
        // and no horizontal padding of their own.
        `mx-auto w-full ${maxWidthClass} py-8 sm:py-8`,
        className,
      )}
    >
      <div className="mb-8">
        <BackLink href={backHref} label={backLabel} className="-mx-3 mb-6" />
        <h1 className="text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 wrap-break-word text-slate-600 dark:text-slate-400">
            {description}
          </p>
        ) : null}
      </div>

      {children}
    </main>
  );
}
