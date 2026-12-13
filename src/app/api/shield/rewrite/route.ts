import { NextResponse } from "next/server";
import { z } from "zod";

import { checkRateLimit, RATE_LIMIT_DEGRADED_ERROR, RATE_LIMIT_ERROR } from "@/lib/rate-limit";
import { callWithAiKeyRotation, pickAiApiKey } from "@/lib/ai-keys";
import { MAX_GROQ_API_KEY } from "@/lib/constants";
import { lockAcademicEntities, unlockAcademicEntities } from "@/lib/shield/masking";
import { normalizeRewriteOutput } from "@/lib/shield/rewrite-output";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";

const MIN_REWRITE_WORDS = 40;
const PROMPT = `Rewrite academic prose for clarity, coherence, and the author's natural scholarly voice. Preserve the meaning, claims, uncertainty, citations, numbers, equations, names, and paragraph structure. Do not invent evidence, remove caveats, or attempt to conceal authorship or evade AI detection. Preserve masked tokens like __REF_0__ exactly. Return ONLY plain text: do not use Markdown, bold markers, headings, bullet formatting, or code fences.`;

const requestSchema = z.object({
  paragraph: z
    .string()
    .trim()
    .min(1)
    .max(30_000)
    .refine(
      (value) => value.split(/\s+/).filter(Boolean).length >= MIN_REWRITE_WORDS,
      {
        message: `Provide at least ${MIN_REWRITE_WORDS} words to rewrite.`,
      },
    ),
  provider: z.enum(["shared", "byok"]).default("shared"),
  apiKey: z.string().trim().max(MAX_GROQ_API_KEY).optional(),
});

async function groq(prompt: string, apiKey: string): Promise<string> {
  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages: [
          { role: "system", content: PROMPT },
          { role: "user", content: prompt },
        ],
        temperature: 0.82,
      }),
      signal: AbortSignal.timeout(60_000),
    },
  );
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Groq error (${response.status}): ${body.slice(0, 400)}`);
  }
  const data: unknown = await response.json();
  if (
    typeof data !== "object" ||
    data === null ||
    !("choices" in data) ||
    !Array.isArray(data.choices)
  ) {
    throw new Error("Groq returned an invalid response");
  }
  const firstChoice = data.choices[0];
  if (
    typeof firstChoice !== "object" ||
    firstChoice === null ||
    !("message" in firstChoice) ||
    typeof firstChoice.message !== "object" ||
    firstChoice.message === null ||
    !("content" in firstChoice.message) ||
    typeof firstChoice.message.content !== "string" ||
    !firstChoice.message.content.trim()
  ) {
    throw new Error("Groq returned an empty response");
  }
  return firstChoice.message.content.trim();
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limit = await checkRateLimit({
    namespace: "shield:rewrite",
    key: user.id,
    limit: 10,
    window: "10 m",
    onDegraded: "closed",
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: limit.degraded ? RATE_LIMIT_DEGRADED_ERROR : RATE_LIMIT_ERROR },
      { status: limit.degraded ? 503 : 429 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Malformed JSON" }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: `Provide at least ${MIN_REWRITE_WORDS} words, no more than 30,000 characters, and a valid Groq key if using your own.`,
      },
      { status: 400 },
    );
  }

  const { paragraph, provider } = parsed.data;
  const apiKey =
    provider === "byok" ? parsed.data.apiKey : pickAiApiKey("groq");
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          provider === "byok"
            ? "Enter your Groq API key or switch to the ScholarBase key."
            : "Groq is not configured. Switch to your own Groq API key.",
      },
      { status: 400 },
    );
  }

  try {
    const { maskedText, restoreMap } = lockAcademicEntities(paragraph);
    const raw = await callWithAiKeyRotation("groq", apiKey, (key) =>
      groq(maskedText, key),
    );
    const finalText = normalizeRewriteOutput(
      unlockAcademicEntities(raw, restoreMap),
    );
    return NextResponse.json({
      originalText: paragraph,
      rewrittenText: finalText,
      providerUsed: provider === "byok" ? "Groq Cloud (your key)" : "Groq Cloud",
      modelUsed: "openai/gpt-oss-120b",
      attemptsUsed: 1,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Rewrite failed",
      },
      { status: 502 },
    );
  }
}
