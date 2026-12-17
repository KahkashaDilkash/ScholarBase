"use server";

import { reportError } from "@/lib/report-error";

import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { headers } from "next/headers";

import prisma from "@/lib/db";
import { getActiveUser } from "@/lib/auth";
import { getBaseUrl } from "@/lib/url";
import { sendInstitutionVerificationEmail } from "@/lib/email";
import {
  MAX_INSTITUTION_VERIFICATION_EMAIL,
} from "@/lib/constants";
import {
  getEmailDomain,
  isInstitutionalEmailDomainAsync,
} from "@/lib/email-domain-allowlist";
import { normalizeEmail, validateEmailFormat } from "@/lib/email-normalizer";
import {
  checkRateLimit,
  getRequestFingerprint,
  hashRateLimitKey,
  RATE_LIMIT_DEGRADED_ERROR,
  RATE_LIMIT_ERROR,
} from "@/lib/rate-limit";

const VERIFICATION_TTL_MS = 20 * 60 * 1000;
const VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;

type InstitutionVerificationResult =
  | { success: true; message: string }
  | {
      success: false;
      error: string;
      message?: string;
      code?: "EMAIL_DOMAIN_NOT_ALLOWED";
    };

function readField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function requestInstitutionVerification(
  formData: FormData,
): Promise<InstitutionVerificationResult> {
  const auth = await getActiveUser(
    "You must be logged in to verify an institutional email.",
  );
  if (auth.frozen) {
    return { success: false, error: auth.message, message: auth.message };
  }
  const supabaseUser = auth.user;
  const institutionEmail = normalizeEmail(readField(formData, "institutionEmail"));

  if (
    institutionEmail.length > MAX_INSTITUTION_VERIFICATION_EMAIL ||
    !validateEmailFormat(institutionEmail)
  ) {
    return { success: false, error: "Please enter a valid institutional email." };
  }

  if (!(await isInstitutionalEmailDomainAsync(institutionEmail))) {
    return {
      success: false,
      code: "EMAIL_DOMAIN_NOT_ALLOWED",
      error: "This email domain is not recognized as an institutional domain yet.",
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: supabaseUser.id },
    select: {
      name: true,
      institutionEmail: true,
      institutionVerifiedAt: true,
      pendingInstitutionEmail: true,
      institutionVerificationExpiresAt: true,
    },
  });

  if (!user) {
    return { success: false, error: "Your ScholarBase profile was not found." };
  }

  if (
    user.institutionVerifiedAt &&
    user.institutionEmail === institutionEmail
  ) {
    return {
      success: true,
      message: "This institutional email is already verified.",
    };
  }

  if (
    user.pendingInstitutionEmail === institutionEmail &&
    user.institutionVerificationExpiresAt &&
    user.institutionVerificationExpiresAt > new Date()
  ) {
    const sentAt =
      user.institutionVerificationExpiresAt.getTime() - VERIFICATION_TTL_MS;
    const resendAt = sentAt + VERIFICATION_RESEND_COOLDOWN_MS;
    const secondsRemaining = Math.ceil((resendAt - Date.now()) / 1000);

    if (secondsRemaining > 0) {
      return {
        success: true,
        message: `Verification email was sent recently. Check your inbox and spam folder, or try again in ${secondsRemaining} seconds.`,
      };
    }
  }

  const existingOwner = await prisma.user.findUnique({
    where: { institutionEmail },
    select: { id: true },
  });

  if (existingOwner && existingOwner.id !== supabaseUser.id) {
    return {
      success: false,
      error: "This institutional email has already been verified on another account.",
    };
  }

  const headersList = await headers();
  const [userRateLimit, ipRateLimit] = await Promise.all([
    checkRateLimit({
      namespace: "profile:institution-verification:user",
      key: hashRateLimitKey(supabaseUser.id),
      limit: 3,
      window: "1 h",
    onDegraded: "closed",
  }),
    checkRateLimit({
      namespace: "profile:institution-verification:ip",
      key: getRequestFingerprint(headersList),
      limit: 10,
      window: "1 h",
    onDegraded: "closed",
  }),
  ]);

  if (!userRateLimit.allowed || !ipRateLimit.allowed) {
    if (userRateLimit.degraded || ipRateLimit.degraded) {
      return { success: false, error: RATE_LIMIT_DEGRADED_ERROR };
    }
    return { success: false, error: RATE_LIMIT_ERROR };
  }

  // Resolve the link origin BEFORE persisting the token. A misconfigured
  // deployment must not leave a pending verification (and its resend cooldown)
  // behind after failing to build the link.
  let baseUrl: string;
  try {
    baseUrl = await getBaseUrl();
  } catch (error) {
    reportError("Cannot build institution verification link:", error);
    return {
      success: false,
      error:
        "We could not create the verification link right now. Please try again later or contact support.",
    };
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);

  try {
    await prisma.user.update({
      where: { id: supabaseUser.id },
      data: {
        pendingInstitutionEmail: institutionEmail,
        pendingInstitutionDomain: getEmailDomain(institutionEmail),
        institutionVerificationTokenHash: tokenHash,
        institutionVerificationExpiresAt: expiresAt,
      },
    });

    const verificationUrl = `${baseUrl}/auth/verify-institution?token=${encodeURIComponent(token)}`;
    const emailResult = await sendInstitutionVerificationEmail({
      recipientEmail: institutionEmail,
      recipientName: user.name,
      verificationUrl,
    });

    if (!emailResult.success) {
      await prisma.user.updateMany({
        where: {
          id: supabaseUser.id,
          institutionVerificationTokenHash: tokenHash,
        },
        data: {
          pendingInstitutionEmail: null,
          pendingInstitutionDomain: null,
          institutionVerificationTokenHash: null,
          institutionVerificationExpiresAt: null,
        },
      });
      return {
        success: false,
        error: "We could not send the verification email. Please try again later.",
      };
    }

    return {
      success: true,
      message:
        "Verification email sent. The link expires in 20 minutes. Check your inbox and spam folder.",
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        success: false,
        error: "This institutional email has already been verified on another account.",
      };
    }

    reportError("Failed to request institutional email verification:", error);
    return {
      success: false,
      error: "We could not start verification. Please try again later.",
    };
  }
}
