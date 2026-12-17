import { reportError } from "@/lib/report-error";

// lib/email.ts
import { Resend } from 'resend';
import { requireEnv } from '@/lib/env';

function getResendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY?.trim() || (
    process.env.NODE_ENV === 'production'
      ? requireEnv('RESEND_API_KEY')
      : 'dev-local-resend-key'
  );

  return new Resend(apiKey);
}

const OUTREACH_FROM_ADDRESS = 'ScholarBase Updates <updates@scholarbase.app>';

const OUTREACH_REPLY_TO = 'updates@scholarbase.app';

/**
 * CAN-SPAM requires a physical postal address in every commercial email. This
 * is the address already published on the Terms and Privacy pages. It lives in
 * code because it is not a secret and must never be missing from a send.
 */
const OUTREACH_POSTAL_ADDRESS = 'ScholarBase, New Delhi, India';

function appendOutreachPostalAddress(footerText: string): string {
  return `${footerText}\n\nScholarBase\n${OUTREACH_POSTAL_ADDRESS}`;
}

import type { CommentNotificationProps, ScholarInviteProps } from '@/types/email';
import {
  generateScholarInviteHtml,
  generateScholarInvitePlainText,
  type ScholarInviteEmailProps,
} from '@/lib/emails/scholarInvite';
import { getOutreachUnsubscribeUrl } from '@/lib/emails/outreachUnsubscribe';
import {
  renderScholarBaseCompactHeader,
  renderScholarBaseResponsiveStyles,
} from '@/lib/emails/brand';

export async function sendCommentNotification({
  recipientEmail,
  commenterName,
  paperTitle,
  commentSnippet,
}: CommentNotificationProps) {
  const safeCommenterName = escapeHtml(commenterName);
  const safePaperTitle = escapeHtml(paperTitle);
  const safeCommentSnippet = escapeHtml(commentSnippet);
  const resend = getResendClient();

  try {
    const data = await resend.emails.send({
      from: 'ScholarBase <notifications@scholarbase.app>',
      to: [recipientEmail],
      subject: `${commenterName} commented on your paper`,
      html: `
        ${renderScholarBaseResponsiveStyles()}
        <div class="sb-email-shell" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f8fafc;">
          ${renderScholarBaseCompactHeader("New activity on ScholarBase")}
          <div class="sb-email-panel" style="background-color: #ffffff; padding: 32px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-top: 4px solid #2563eb;">
            <h2 style="margin-top: 0; color: #0f172a; font-size: 20px;">New Comment on "${safePaperTitle}"</h2>
            <p class="sb-email-copy" style="color: #475569; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;"><strong>${safeCommenterName}</strong> left a comment:</p>
            <blockquote class="sb-email-copy" style="border-left: 4px solid #0ea5e9; padding-left: 16px; color: #475569; background: #f8fafc; padding: 12px 0; margin: 16px 0; font-style: italic;">
              "${safeCommentSnippet}"
            </blockquote>
            <div style="text-align: center; margin: 32px 0;">
              <a class="sb-email-button" href="https://scholarbase.app" style="background-color: #2563eb; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">View Comment</a>
            </div>
          </div>
          <div class="sb-email-footer" style="text-align: center; margin-top: 24px;">
            <p style="color: #94a3b8; font-size: 12px; margin: 0;">© 2026 ScholarBase. All rights reserved.</p>
          </div>
        </div>
      `,
    });

    return { success: true, data };
  } catch (error) {
    reportError('Failed to send notification email:', error);
    return { success: false, error };
  }
}

export async function sendScholarInviteEmail({
  recipientEmail,
  inviterName,
  message,
  inviteUrl,
}: ScholarInviteProps) {
  const safeInviterName = escapeHtml(inviterName);
  const safeMessage = escapeHtml(message);
  const safeInviteUrl = escapeHtml(inviteUrl);
  const resend = getResendClient();

  try {
    const { data, error } = await resend.emails.send({
      from: OUTREACH_FROM_ADDRESS,
      to: [recipientEmail],
      subject: `${inviterName} invited you to join ScholarBase`,
      html: `
        ${renderScholarBaseResponsiveStyles()}
        <div class="sb-email-shell" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f8fafc;">
          ${renderScholarBaseCompactHeader("Collaboration Invitation")}
          <div class="sb-email-panel" style="background-color: #ffffff; padding: 32px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-top: 4px solid #2563eb;">
            <h2 style="margin-top: 0; color: #0f172a; font-size: 20px;">Collaboration Invitation</h2>
            <p class="sb-email-copy" style="color: #475569; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">${safeInviterName} wants to collaborate with you on ScholarBase.</p>
            <p class="sb-email-copy" style="color: #475569; font-size: 16px; line-height: 1.6; white-space: pre-wrap; margin: 0 0 16px 0;">${safeMessage}</p>
            <div style="text-align: center; margin: 32px 0;">
              <a class="sb-email-button" href="${safeInviteUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">Accept Invitation</a>
            </div>
            <p style="color: #64748b; font-size: 14px; margin-bottom: 0;">If you are not expecting this invitation, you can simply delete this email.</p>
          </div>
          <div class="sb-email-footer" style="text-align: center; margin-top: 24px;">
            <p style="color: #94a3b8; font-size: 12px; margin: 0;">© 2026 ScholarBase. All rights reserved.</p>
          </div>
        </div>
      `,
    });

    if (error) {
      reportError('Failed to send scholar invite email:', error);
      return { success: false, error };
    }

    return { success: true, data };
  } catch (error) {
    reportError('Failed to send scholar invite email:', error);
    return { success: false, error };
  }
}

export async function sendScholarOutreachEmail({
  recipientEmail,
  isTestSend,
  ...emailProps
}: ScholarInviteEmailProps & {
  recipientEmail: string;
  isTestSend?: boolean;
}) {
  const unsubscribeUrl = getOutreachUnsubscribeUrl(recipientEmail);
  const resend = getResendClient();
  const footerText = appendOutreachPostalAddress(emailProps.footerText);

  try {
    const { data, error } = await resend.emails.send({
      from: OUTREACH_FROM_ADDRESS,
      to: [recipientEmail],
      replyTo: OUTREACH_REPLY_TO,
      subject: isTestSend
        ? `[TEST] ${emailProps.subject}`
        : emailProps.subject,
      html: generateScholarInviteHtml({ ...emailProps, footerText, unsubscribeUrl }),
      text: generateScholarInvitePlainText({ ...emailProps, footerText, unsubscribeUrl }),
      headers: {
        // Keep one-click unsubscribe for recipient control and deliverability.
        'List-Unsubscribe': `<${unsubscribeUrl}>, <mailto:${OUTREACH_REPLY_TO}?subject=Unsubscribe>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });

    if (error) {
      reportError('Failed to send scholar outreach email:', error);
      return { success: false as const, error: error.message };
    }

    return { success: true as const, id: data?.id ?? null };
  } catch (error) {
    reportError('Failed to send scholar outreach email:', error);
    return { success: false as const, error: 'Email provider unavailable.' };
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };
    return entities[character];
  });
}

export async function sendInstitutionVerificationEmail({
  recipientEmail,
  recipientName,
  verificationUrl,
}: {
  recipientEmail: string;
  recipientName: string | null;
  verificationUrl: string;
}) {
  const safeName = escapeHtml(recipientName || "Scholar");
  const safeUrl = escapeHtml(verificationUrl);
  const resend = getResendClient();

  try {
    const { data, error } = await resend.emails.send({
      from: "ScholarBase <system@scholarbase.app>",
      to: [recipientEmail],
      subject: "Verify your institutional email on ScholarBase",
      html: `
        ${renderScholarBaseResponsiveStyles()}
        <div class="sb-email-shell" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f8fafc;">
          ${renderScholarBaseCompactHeader("Institutional verification")}
          <div class="sb-email-panel" style="background-color: #ffffff; padding: 32px; border-radius: 8px; border-top: 4px solid #2563eb;">
            <h1 style="margin-top: 0; color: #0f172a; font-size: 22px;">Verify your institutional email</h1>
            <p class="sb-email-copy" style="color: #475569; font-size: 16px; line-height: 1.6;">Hi ${safeName},</p>
            <p class="sb-email-copy" style="color: #475569; font-size: 16px; line-height: 1.6;">Click the button below to verify that you control this institutional email address and receive the ScholarBase institutional badge.</p>
            <div style="text-align: center; margin: 32px 0;">
              <a class="sb-email-button" href="${safeUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">Verify institutional email</a>
            </div>
            <p class="sb-email-copy" style="color: #64748b; font-size: 14px; line-height: 1.5;">This link expires in 20 minutes and can be used only once. If you did not request this, you can ignore the email.</p>
          </div>
        </div>
      `,
    });

    if (error) {
      reportError("Failed to send institution verification email:", error);
      return { success: false, error };
    }

    return { success: true, data };
  } catch (error) {
    reportError("Failed to send institution verification email:", error);
    return { success: false, error };
  }
}

export async function sendAccountRecoveredEmail({
    recipientEmail,
    recipientName,
  }: {
    recipientEmail: string;
    recipientName?: string | null;
  }) {
    const safeName = escapeHtml(recipientName?.trim() || "Scholar");
    const resend = getResendClient();

    try {
      const data = await resend.emails.send({
        from: "ScholarBase <notifications@scholarbase.app>",
        to: [recipientEmail],
        subject: "Your ScholarBase account was recovered",
        html: `
          ${renderScholarBaseResponsiveStyles()}
          <div class="sb-email-shell" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f8fafc;">
            ${renderScholarBaseCompactHeader("Account recovered")}
            <div class="sb-email-panel" style="background-color: #ffffff; padding: 32px; border-radius: 8px; border-top: 4px solid #2563eb;">
              <h2 style="margin-top: 0; color: #0f172a; font-size: 20px;">Welcome back, ${safeName}</h2>
              <p class="sb-email-copy" style="color: #475569; font-size: 16px; line-height: 1.6;">Your ScholarBase account was recovered successfully when you signed in. Your profile and content are available again.</p>
              <div style="text-align: center; margin: 32px 0;">
                <a class="sb-email-button" href="https://scholarbase.app" style="background-color: #2563eb; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">Open ScholarBase</a>
              </div>
            </div>
          </div>
        `,
      });

      return { success: true, data };
    } catch (error) {
      reportError("Failed to send account recovery email:", error);
      return { success: false, error };
  }
}

/** Sends the final decision for an institutional-domain review to the submitter's chosen contact. */
export async function sendInstitutionDomainDecisionEmail({
  recipientEmail,
  institutionName,
  status,
  reviewNote,
}: {
  recipientEmail: string;
  institutionName: string;
  status: "APPROVED" | "REJECTED";
  reviewNote?: string | null;
}) {
  const approved = status === "APPROVED";
  const safeInstitution = escapeHtml(institutionName);
  const safeNote = escapeHtml(reviewNote || (approved
    ? "Your institution domain is now approved. You can use an email from this domain to register and receive the ScholarBase verification badge."
    : "We could not approve this request. You may update the request details and submit it again."));
  const resend = getResendClient();

  try {
    const { error } = await resend.emails.send({
      from: "ScholarBase <system@scholarbase.app>",
      to: [recipientEmail],
      subject: `${institutionName} institution request ${approved ? "approved" : "not approved"}`,
      html: `${renderScholarBaseResponsiveStyles()}
        <div class="sb-email-shell" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f8fafc;">
          ${renderScholarBaseCompactHeader("Institution domain request")}
          <div class="sb-email-panel" style="background-color: #ffffff; padding: 32px; border-radius: 8px; border-top: 4px solid #2563eb;">
            <h2 style="margin-top: 0; color: #0f172a; font-size: 20px;">${safeInstitution} was ${approved ? "approved" : "not approved"}</h2>
            <p style="color: #475569; line-height: 1.6;">${safeNote}</p>
          </div>
        </div>`,
    });
    if (error) {
      reportError("Failed to send institution domain decision email:", error);
      return { success: false as const };
    }
    return { success: true as const };
  } catch (error) {
    reportError("Failed to send institution domain decision email:", error);
    return { success: false as const };
  }
}
