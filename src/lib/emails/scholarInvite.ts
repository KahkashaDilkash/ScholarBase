import { escapeHtml } from "@/lib/html";

export interface ScholarInviteEmailProps {
  scholarName: string;
  subject: string;
  greeting: string;
  headline: string;
  body: string;
  ctaLabel: string;
  inviteUrl: string;
  senderName: string;
  senderRole: string;
  footerText: string;
  unsubscribeUrl?: string;
}

export type OutreachVariant = Pick<
  ScholarInviteEmailProps,
  "subject" | "greeting" | "headline" | "body" | "ctaLabel" | "footerText"
>;

export type OutreachVariantField = keyof OutreachVariant;

export const SCHOLAR_OUTREACH_VARIANTS: OutreachVariant[] = [
  {
    subject: "Hello from ScholarBase",
    greeting: "Hello",
    headline: "",
    body: "We're reaching out because we know how much a research week can hold. Recruiting survey participants, an AI detector for your draft, PRISMA reviews. We built ScholarBase to help.\n\nIt puts tools for all of it in one place, plus a community where you can connect with researchers around the world. And when you're looking ahead, there are research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If you would prefer not to receive further notes from ScholarBase, simply reply or use the unsubscribe option in your email app.",
  },
  {
    subject: "Have you seen ScholarBase yet?",
    greeting: "Hello",
    headline: "",
    body: "Research asks a lot of you. Recruiting survey participants, running an AI detector on your draft, following PRISMA for a systematic review. We built ScholarBase to help with all of it.\n\nThe tools are in one place, along with a community where you can connect with researchers around the world. You'll also find research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If these notes are not useful for you, reply anytime or use the unsubscribe option in your email app.",
  },
  {
    subject: "Glad to introduce ScholarBase",
    greeting: "Hello",
    headline: "",
    body: "Finding survey participants, checking a draft with an AI detector, working through a PRISMA review. Each one takes time, and we built ScholarBase to make them easier.\n\nIt brings these tools together in one place, with a community for connecting with researchers around the world. It also gathers research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If you would rather not receive another ScholarBase note, you can reply or use the unsubscribe option in your email app and we will not send further outreach.",
  },
  {
    subject: "Nice to meet you, from ScholarBase",
    greeting: "Hello",
    headline: "",
    body: "We're reaching out about ScholarBase, a place built for researchers. It has tools for recruiting survey participants, running an AI detector on your draft and following PRISMA for a review, plus a community where you can connect with researchers around the world.\n\nAnd for what comes next, there are research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If you do not want further ScholarBase outreach, reply to this email or use the unsubscribe option in your email app.",
  },
  {
    subject: "ScholarBase for the research community",
    greeting: "Hello",
    headline: "",
    body: "Most researchers end up piecing their tools together from different places. We built ScholarBase to put them in one. Survey participants, an AI detector for your draft, PRISMA reviews, and a community to connect with researchers around the world.\n\nYou can also browse research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If ScholarBase outreach is not relevant for you, reply anytime or use the unsubscribe option in your email app.",
  },
  {
    subject: "ScholarBase for academics worldwide",
    greeting: "Hello",
    headline: "",
    body: "Whether you're looking for survey participants, an AI detector for your draft or a way to follow PRISMA in a review, ScholarBase has it. It's also a community where you can connect with researchers around the world.\n\nIf you're looking ahead, there are research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If you would prefer not to receive ScholarBase outreach, reply anytime or use the unsubscribe option in your email app.",
  },
  {
    subject: "Have you been on ScholarBase?",
    greeting: "Hello",
    headline: "",
    body: "Research is easier when the right things are close by. That's why ScholarBase puts survey recruitment, an AI detector for your draft and PRISMA reviews in one place, along with a community where you can connect with researchers around the world.\n\nIt also lists research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If this is not relevant, you can reply or use the unsubscribe option in your email app and we will not send further outreach.",
  },
  {
    subject: "Introducing ScholarBase",
    greeting: "Hello",
    headline: "",
    body: "We built ScholarBase for researchers like you. It has what you need to find survey participants, check your draft with an AI detector and follow PRISMA in a review, and a community where you can connect with researchers around the world.\n\nThere are also research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If you would rather not receive notes like this, reply to this email or use the unsubscribe option in your email app.",
  },
  {
    subject: "A platform for researchers worldwide",
    greeting: "Hello",
    headline: "",
    body: "We made ScholarBase to give researchers a simpler way to do the things that take time. Recruit survey participants, run an AI detector on your draft, follow PRISMA for a review, and connect with researchers around the world, all in one place.\n\nYou'll also find research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If you do not want further ScholarBase emails, reply or use the unsubscribe option in your email app.",
  },
  {
    subject: "ScholarBase for researchers",
    greeting: "Hello",
    headline: "",
    body: "A research week holds a lot, and we know it. Finding survey participants, checking a draft with an AI detector, working through a PRISMA review. We built ScholarBase to make that easier.\n\nIt brings the tools together in one place, along with a community where you can meet researchers from around the world. It also gathers research admissions, grants, calls for papers and academic jobs from universities everywhere.",
    ctaLabel: "Come have a look",
    footerText:
      "If this note is not useful for you, reply anytime or use the unsubscribe option in your email app.",
  },
];

export const DEFAULT_SCHOLAR_OUTREACH_VARIANT = SCHOLAR_OUTREACH_VARIANTS[0]!;

const LEGACY_TEMPLATE_VALUES = {
  subject: ["Only For Scholars: A Transparent Introduction to ScholarBase"],
  greeting: [],
  headline: ["A Quiet Workspace for the Noisy Academic Life"],
  body: [
    "We're writing to introduce ScholarBase, an academic community we're building for doctoral researchers and faculty.\n\nIt includes research surveys designed specifically for scholars, spaces to discuss research and supervisor experiences, and a growing collection of research tools and academic resources. If that sounds relevant to your work, you're welcome to take a look.",
  ],
  ctaLabel: [],
  footerText: [
    "If you would prefer not to receive further notes, simply reply and let us know.",
  ],
} satisfies Record<keyof OutreachVariant, string[]>;

function humanizeOutreachCopy(value: string): string {
  return value
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\b100%\b/g, "fully");
}

function formatBody(value: string): string {
  return escapeHtml(humanizeOutreachCopy(value)).replace(/\r?\n/g, "<br />");
}

function normalizeFooter(value: string): string {
  const trimmed = value.trim();
  const rightsText = "(c) 2026 ScholarBase. All rights reserved.";

  if (!trimmed) return rightsText;
  if (trimmed.toLowerCase().includes("all rights reserved")) return trimmed;

  return `${trimmed}\n\n${rightsText}`;
}

function pickVariant(key: string, offset = 0): OutreachVariant {
  let hash = 0;

  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
  }

  const variantIndex =
    (hash + Math.max(0, Math.trunc(offset))) % SCHOLAR_OUTREACH_VARIANTS.length;

  return (
    SCHOLAR_OUTREACH_VARIANTS[variantIndex] ??
    DEFAULT_SCHOLAR_OUTREACH_VARIANT
  );
}

/**
 * Deterministic template choice for a recipient. The same email + offset always
 * yields the same variant, so a contact gets a stable copy while `offset`
 * (typically `sendCount`) rotates it on a resend.
 */
export function pickScholarOutreachVariant(
  key: string,
  offset = 0,
): OutreachVariant {
  return pickVariant(key, offset);
}

function shuffleVariants(random: () => number): OutreachVariant[] {
  const pool = [...SCHOLAR_OUTREACH_VARIANTS];

  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap]!, pool[index]!];
  }

  return pool;
}

/**
 * Give a batch of recipients a shuffled, non-repeating set of templates.
 *
 * A per-recipient random pick still collides: 10 templates for 10 recipients
 * produces roughly 3-4 duplicates. Shuffling the pool instead means every
 * recipient in the batch gets different copy until the library is exhausted,
 * then the pool is reshuffled (with the round boundary swapped away from a
 * repeat).
 */
export function assignOutreachVariants(
  count: number,
  random: () => number = Math.random,
): OutreachVariant[] {
  const assignments: OutreachVariant[] = [];
  let pool: OutreachVariant[] = [];

  for (let index = 0; index < Math.max(0, Math.trunc(count)); index += 1) {
    if (pool.length === 0) {
      pool = shuffleVariants(random);
      const previous = assignments[assignments.length - 1];

      if (previous && pool.length > 1 && pool[0] === previous) {
        [pool[0], pool[1]] = [pool[1]!, pool[0]!];
      }
    }

    const variant = pool.shift();
    if (variant) assignments.push(variant);
  }

  return assignments;
}

function normalizeForTemplateMatch(value: string): string {
  return value
    .trim()
    .replace(/\r\n/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function shouldRotateTemplateField(
  field: keyof OutreachVariant,
  value: string,
): boolean {
  const normalized = normalizeForTemplateMatch(value);
  if (!normalized) return true;

  const knownTemplateValues = [
    ...SCHOLAR_OUTREACH_VARIANTS.map((variant) => variant[field]),
    ...LEGACY_TEMPLATE_VALUES[field],
  ];

  return knownTemplateValues
    .map(normalizeForTemplateMatch)
    .includes(normalized);
}

export function getNextScholarOutreachVariant(
  currentSubject: string,
): OutreachVariant {
  const normalizedSubject = normalizeForTemplateMatch(currentSubject);
  const currentIndex = SCHOLAR_OUTREACH_VARIANTS.findIndex(
    (variant) => normalizeForTemplateMatch(variant.subject) === normalizedSubject,
  );
  const nextIndex =
    currentIndex >= 0
      ? (currentIndex + 1) % SCHOLAR_OUTREACH_VARIANTS.length
      : Math.floor(Math.random() * SCHOLAR_OUTREACH_VARIANTS.length);

  return SCHOLAR_OUTREACH_VARIANTS[nextIndex] ?? DEFAULT_SCHOLAR_OUTREACH_VARIANT;
}

export function getNextScholarOutreachFieldValue(
  field: OutreachVariantField,
  currentValue: string,
): string {
  const normalizedValue = normalizeForTemplateMatch(currentValue);
  const currentIndex = SCHOLAR_OUTREACH_VARIANTS.findIndex(
    (variant) => normalizeForTemplateMatch(variant[field]) === normalizedValue,
  );
  const nextIndex =
    currentIndex >= 0
      ? (currentIndex + 1) % SCHOLAR_OUTREACH_VARIANTS.length
      : Math.floor(Math.random() * SCHOLAR_OUTREACH_VARIANTS.length);

  return (
    SCHOLAR_OUTREACH_VARIANTS[nextIndex]?.[field] ??
    DEFAULT_SCHOLAR_OUTREACH_VARIANT[field]
  );
}

export function applyScholarOutreachVariant<T extends OutreachVariant>(
  values: T,
  key: string,
): T {
  const variant = pickVariant(key);

  return {
    ...values,
    subject: shouldRotateTemplateField("subject", values.subject)
      ? variant.subject
      : values.subject,
    greeting: shouldRotateTemplateField("greeting", values.greeting)
      ? variant.greeting
      : values.greeting,
    headline: shouldRotateTemplateField("headline", values.headline)
      ? variant.headline
      : values.headline,
    body: shouldRotateTemplateField("body", values.body)
      ? variant.body
      : values.body,
    ctaLabel: shouldRotateTemplateField("ctaLabel", values.ctaLabel)
      ? variant.ctaLabel
      : values.ctaLabel,
    footerText: shouldRotateTemplateField("footerText", values.footerText)
      ? variant.footerText
      : values.footerText,
  };
}

export const SCHOLAR_INVITE_CONTEXT_LINES: string[] = [
  "ScholarBase is currently opening registrations gradually, so we are sharing it directly with a small number of researchers.",
  "We are opening ScholarBase gradually while we improve the community and its research resources.",
  "Registrations are currently invite only while we continue working on the first version of the community.",
  "We are introducing ScholarBase carefully to researchers who may find the discussions and resources useful.",
];

export function getNextScholarInviteContextLine(
  current?: string,
): string {
  const normalized = current?.trim();
  if (!normalized) return SCHOLAR_INVITE_CONTEXT_LINES[0];

  const currentIndex = SCHOLAR_INVITE_CONTEXT_LINES.findIndex(
    (line) => line === normalized,
  );

  const nextIndex =
    currentIndex >= 0
      ? (currentIndex + 1) % SCHOLAR_INVITE_CONTEXT_LINES.length
      : Math.floor(Math.random() * SCHOLAR_INVITE_CONTEXT_LINES.length);

  return SCHOLAR_INVITE_CONTEXT_LINES[nextIndex] ?? SCHOLAR_INVITE_CONTEXT_LINES[0];
}

export function getScholarInvitationContextLine(
  inviteContext?: string,
): string {
  const trimmed = inviteContext?.trim();
  if (trimmed) return trimmed;

  return SCHOLAR_INVITE_CONTEXT_LINES[0];
}

export function buildScholarOutreachBody({
  body,
  inviteContext,
}: {
  body: string;
  inviteContext?: string;
}): string {
  const contextLine = getScholarInvitationContextLine(inviteContext);
  return `${humanizeOutreachCopy(body.trim())}\n\n${humanizeOutreachCopy(contextLine)}`;
}

export function generateScholarInvitePlainText({
  scholarName,
  greeting,
  body,
  ctaLabel,
  inviteUrl,
  footerText,
  unsubscribeUrl,
}: ScholarInviteEmailProps): string {
  const displayName = scholarName.trim() || "Scholar";
  const normalizedFooter = normalizeFooter(footerText);
  const unsubscribeLine = unsubscribeUrl
    ? `\n\nUnsubscribe: ${unsubscribeUrl}`
    : "";

  return `${humanizeOutreachCopy(greeting)} ${displayName},

${humanizeOutreachCopy(body)}

${humanizeOutreachCopy(ctaLabel)}: ${inviteUrl}

Cheers,

ScholarBase
updates@scholarbase.app

${humanizeOutreachCopy(normalizedFooter)}${unsubscribeLine}`;
}

export function generateScholarInviteHtml({
  scholarName,
  subject,
  greeting,
  body,
  ctaLabel,
  inviteUrl,
  footerText,
  unsubscribeUrl,
}: ScholarInviteEmailProps): string {
  const displayName = scholarName.trim() || "Scholar";
  const safeSubject = escapeHtml(humanizeOutreachCopy(subject));
  const safeName = escapeHtml(displayName);
  const safeGreeting = escapeHtml(humanizeOutreachCopy(greeting));
  const safeBody = formatBody(body);
  const safeCtaLabel = escapeHtml(humanizeOutreachCopy(ctaLabel));
  const safeInviteUrl = escapeHtml(inviteUrl);
  const safeFooterText = formatBody(humanizeOutreachCopy(normalizeFooter(footerText)));
  const safeUnsubscribeUrl = unsubscribeUrl ? escapeHtml(unsubscribeUrl) : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${safeSubject}</title>
  </head>
  <body style="margin:0;padding:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#111827;line-height:1.6;">
    <div style="max-width:640px;margin:0 auto;padding:24px 20px;font-size:15px;">
      <p style="margin:0 0 16px;">${safeGreeting} ${safeName},</p>
      <div style="margin:0 0 18px;">${safeBody}</div>
      <p style="margin:0 0 18px;">${safeCtaLabel}: <a href="${safeInviteUrl}" target="_blank" rel="noreferrer" style="color:#1d4ed8;overflow-wrap:anywhere;word-break:break-word;">${safeInviteUrl}</a></p>
      <p style="margin:0 0 2px;">Cheers,</p>
      <p style="margin:0;">ScholarBase</p>
      <p style="margin:0 0 24px;"><a href="mailto:updates@scholarbase.app" style="color:#1d4ed8;text-decoration:none;">updates@scholarbase.app</a></p>
      <p style="margin:0;border-top:1px solid #e5e7eb;padding-top:14px;font-size:12px;color:#6b7280;">${safeFooterText}</p>
      ${safeUnsubscribeUrl ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;"><a href="${safeUnsubscribeUrl}" target="_blank" rel="noreferrer" style="color:#6b7280;text-decoration:underline;">Unsubscribe from ScholarBase outreach</a></p>` : ""}
    </div>
  </body>
</html>`;
}
