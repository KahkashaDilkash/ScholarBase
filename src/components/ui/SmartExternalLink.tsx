import type { AnchorHTMLAttributes, ReactNode } from "react";
import {
  FALLBACK_DASH,
  SafeEmailLink,
  SafeExternalLink,
  getSafeHttpUrl,
} from "./SafeExternalLink";
import { stripMailtoPrefix, validateEmailFormat } from "@/lib/email-normalizer";

type SmartExternalLinkProps = Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href" | "target" | "rel"
> & {
  url: string | null | undefined;
  children?: ReactNode;
  fallback?: ReactNode;
  emailLabel?: string;
  urlLabel?: string;
};

export function SmartExternalLink({
  url,
  children,
  fallback = FALLBACK_DASH,
  emailLabel = "Contact",
  urlLabel = "Visit",
  ...rest
}: SmartExternalLinkProps) {
  const safeUrl = getSafeHttpUrl(url);
  if (safeUrl) {
    return (
      <SafeExternalLink url={safeUrl} {...rest}>
        {children ?? urlLabel}
      </SafeExternalLink>
    );
  }

  if (typeof url === "string") {
    // Defensive: DB rows written before the bare-email fix may still carry
    // `mailto:` (or chained `mailto:mailto:...`). Strip before validating so
    // legacy rows still render a working single-`mailto:` anchor.
    const bare = stripMailtoPrefix(url);
    if (validateEmailFormat(bare)) {
      return (
        <SafeEmailLink email={bare} {...rest}>
          {children ?? emailLabel}
        </SafeEmailLink>
      );
    }
  }

  return <>{fallback}</>;
}