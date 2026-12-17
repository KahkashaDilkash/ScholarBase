"use server";

import { reportError } from "@/lib/report-error";

import { headers } from "next/headers";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/db";
import {
  MAX_INSTITUTION_NAME,
  MAX_INSTITUTION_REQUEST_DETAILS,
  MAX_INSTITUTION_REQUEST_EMAIL,
  MAX_INSTITUTION_WEBSITE,
} from "@/lib/constants";
import {
  getEmailDomain,
  isAllowedEmailDomainAsync,
} from "@/lib/email-domain-allowlist";
import { normalizeEmail, validateEmailFormat } from "@/lib/email-normalizer";
import { verifyInstitutionRequestTurnstile } from "@/lib/turnstile";
import { validateExternalUrl } from "@/lib/external-url";
import {
  checkRateLimit,
  getRequestFingerprint,
  hashRateLimitKey,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";

type InstitutionRequestResult =
  | { success: true; message: string; data?: unknown }
  | { success: false; error: string };

function readField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function requestInstitutionDomain(
  formData: FormData,
): Promise<InstitutionRequestResult> {
  const requesterEmail = normalizeEmail(readField(formData, "institutionEmail"));
  const confirmationEmail = normalizeEmail(readField(formData, "confirmationEmail"));
  const institutionName = readField(formData, "institutionName");
  const websiteInput = readField(formData, "website");
  const details = readField(formData, "details");
  const turnstileToken = readField(formData, "turnstileToken");

  if (
    requesterEmail.length > MAX_INSTITUTION_REQUEST_EMAIL ||
    !validateEmailFormat(requesterEmail)
  ) {
    return { success: false, error: "Please enter a valid institutional email." };
  }
  if (
    confirmationEmail.length > MAX_INSTITUTION_REQUEST_EMAIL ||
    !validateEmailFormat(confirmationEmail)
  ) {
    return { success: false, error: "Please enter a valid confirmation email." };
  }
  if (!institutionName || institutionName.length > MAX_INSTITUTION_NAME) {
    return { success: false, error: "Please enter a valid institution name." };
  }
  if (details.length > MAX_INSTITUTION_REQUEST_DETAILS) {
    return { success: false, error: "Your details are too long." };
  }

  const domain = getEmailDomain(requesterEmail);
  if (await isAllowedEmailDomainAsync(domain)) {
    return {
      success: false,
      error: "This email domain is already approved for ScholarBase.",
    };
  }

  let website: string | null;
  try {
    website = validateExternalUrl(
      websiteInput,
      "Institution website",
      MAX_INSTITUTION_WEBSITE,
    );
  } catch {
    return { success: false, error: "Please enter a valid institution website." };
  }

  if (!(await verifyInstitutionRequestTurnstile(turnstileToken))) {
    return {
      success: false,
      error: "Please complete the security check and try again.",
    };
  }

  const headersList = await headers();
  const requestFingerprint = getRequestFingerprint(headersList);
  const [emailRateLimit, ipRateLimit] = await Promise.all([
    checkRateLimit({
      namespace: "auth:institution-domain-request:email",
      key: hashRateLimitKey(requesterEmail),
      limit: 2,
      window: "1 h",
    onDegraded: "closed",
  }),
    checkRateLimit({
      namespace: "auth:institution-domain-request:ip",
      key: requestFingerprint,
      limit: 5,
      window: "1 h",
    onDegraded: "closed",
  }),
  ]);

  if (
    !emailRateLimit.allowed ||
    !ipRateLimit.allowed ||
    emailRateLimit.degraded ||
    ipRateLimit.degraded
  ) {
    if (emailRateLimit.degraded || ipRateLimit.degraded) {
      return {
        success: false,
        error: "Request protection is temporarily unavailable. Please try again later.",
      };
    }
    return { success: false, error: RATE_LIMIT_ERROR };
  }

  try {
    const existing = await prisma.institutionDomainRequest.findUnique({
      where: { domain },
      select: { status: true },
    });

    const request = existing
      ? existing.status === "REJECTED"
        ? await prisma.institutionDomainRequest.update({
            where: { domain },
            data: {
              institutionName,
              requesterEmail,
              confirmationEmail,
              website,
              details: details || null,
              status: "PENDING",
              reviewNote: null,
              reviewedById: null,
              reviewedAt: null,
            },
          })
        : await prisma.institutionDomainRequest.findUniqueOrThrow({
            where: { domain },
          })
      : await prisma.institutionDomainRequest.create({
          data: {
            domain,
            institutionName,
            requesterEmail,
            confirmationEmail,
            website,
            details: details || null,
          },
        });

    return {
      success: true,
      message:
        request.status === "PENDING"
          ? "Your institution request was submitted for review."
          : "This institution domain has already been reviewed.",
      data: request,
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        success: true,
        message: "This institution domain is already under review.",
      };
    }

    reportError("Failed to submit institution domain request:", error);
    return {
      success: false,
      error: "We could not submit your request. Please try again later.",
    };
  }
}
