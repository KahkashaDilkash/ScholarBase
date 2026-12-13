"use client";

import { useRouter } from "next/navigation";

export function FormCancelButton({
  href,
  className = "",
  variant = "accent",
}: {
  href?: string;
  className?: string;
  /** `soft` renders a secondary action so the form's primary CTA stands out. */
  variant?: "accent" | "soft";
}) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => (href ? router.push(href) : router.back())}
      className={`${variant === "soft" ? "sb-button-soft" : "sb-button-accent"} ${className}`}
    >
      Cancel
    </button>
  );
}
