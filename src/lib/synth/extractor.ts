import { installIpv4Dns } from "@/lib/ipv4-dns";
installIpv4Dns();

import {
  MAX_GROQ_PAPER_TEXT,
  MAX_SYNTH_PAPER_TEXT,
} from "./constants";
import {
  callWithAiKeyRotation,
  pickAiApiKey,
  type AiKeyScope,
} from "@/lib/ai-keys";
import { chunkAcademicSections } from "./sections";
import { verifyVerbatimQuote } from "./verifier";
import type {
  ExtractedCellPayload,
  ExtractionColumnInput,
  SynthesisPaperInput,
  SynthesisReport,
} from "./types";

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GROQ_MODEL = "openai/gpt-oss-20b";
const AI_TIMEOUT_MS = 45_000;

export type ExtractionAiProvider = "gemini" | "groq";

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string; code?: number };
}

interface GroqChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    } | null;
  }>;
}

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function resolveGeminiApiKey(byokKey?: string | null): {
  apiKey: string;
  isByok: boolean;
} {
  const userKey = byokKey?.trim();
  if (userKey) {
    return { apiKey: userKey, isByok: true };
  }
  // Round-robin over GEMINI_API_KEY + GEMINI_API_KEY_1.._20 so concurrent
  // requests spread over the free-tier quotas instead of all sharing one key.
  const serverKey = pickAiApiKey("gemini");
  if (!serverKey) {
    throw new Error(
      "Shared Gemini quota is not configured on this server. Paste your free Google AI Studio key in BYOK settings to extract.",
    );
  }
  return { apiKey: serverKey, isByok: false };
}

function parseModelJsonPayload(text: string): unknown {
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("AI model returned invalid JSON.");
  }
}

async function requestGeminiJson(prompt: string, apiKey: string): Promise<unknown> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) {
      // Keep the provider body: it is the only place "per day" vs "per minute"
      // appears, and the key rotation parks daily-exhausted keys much longer.
      throw new Error(
        `Gemini rate limit reached (429): ${body.slice(0, 200)}`,
      );
    }
    throw new Error(`Gemini request failed (${res.status}): ${body.slice(0, 220)}`);
  }

  const data = (await res.json()) as GeminiGenerateResponse;
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty extraction payload.");
  }

  return parseModelJsonPayload(text);
}

/**
 * One Gemini call, retried on the other configured keys when this one is out
 * of quota. The request is read-only, so a retry is safe.
 */
function callGeminiJson(
  prompt: string,
  apiKey: string,
  scope: AiKeyScope,
): Promise<unknown> {
  return callWithAiKeyRotation(
    "gemini",
    apiKey,
    (key) => requestGeminiJson(prompt, key),
    scope,
  );
}

async function requestGroqJson(prompt: string, apiKey: string): Promise<unknown> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        {
          role: "system",
          content:
            "You are a rigorous systematic literature review extraction assistant. Return ONLY a valid JSON object matching the schema, with no markdown fences or extra prose.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
      max_completion_tokens: 2048,
      reasoning_effort: "low",
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) {
      throw new Error(`Groq rate limit reached (429): ${body.slice(0, 200)}`);
    }
    throw new Error(`Groq request failed (${res.status}): ${body.slice(0, 220)}`);
  }

  const data = (await res.json()) as GroqChatResponse;
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error("Groq returned an empty extraction payload.");
  }

  return parseModelJsonPayload(text);
}

function callGroqJson(
  prompt: string,
  apiKey: string,
  scope: AiKeyScope,
): Promise<unknown> {
  return callWithAiKeyRotation(
    "groq",
    apiKey,
    (key) => requestGroqJson(prompt, key),
    scope,
  );
}

/**
 * Extract structured literature matrix columns grounded with exact verbatim
 * quotes, then deterministically verify each quote against the source text.
 */
export async function extractGroundedMatrixCells(params: {
  title: string;
  sourceText: string;
  sourceBasis: "OA_URL" | "LOCAL_BROWSER_PDF" | "ABSTRACT_ONLY";
  columns: ExtractionColumnInput[];
  apiKey: string;
  provider?: ExtractionAiProvider;
  /**
   * Which key pool the retry may draw from. Scheduled callers pass
   * `"background"` so a retry never spends the primary key reserved for users;
   * user-facing callers keep the default and may rotate onto every key.
   */
  keyScope?: AiKeyScope;
}): Promise<ExtractedCellPayload[]> {
  const provider: ExtractionAiProvider = params.provider ?? "gemini";
  const maxChars = provider === "groq" ? MAX_GROQ_PAPER_TEXT : MAX_SYNTH_PAPER_TEXT;
  const { cleanedText } = chunkAcademicSections(params.sourceText);
  const boundedText = (cleanedText || params.sourceText).slice(0, maxChars);

  const columnList = params.columns
    .map(
      (c) =>
        `- key: "${c.key}" | label: "${c.label}" | type: ${c.dataType} | instruction: ${c.promptInstruction}`,
    )
    .join("\n");

  const prompt = `You are a rigorous systematic literature review extraction assistant.
Extract ONLY facts explicitly stated in the provided academic paper text below (${params.sourceBasis === "ABSTRACT_ONLY" ? "ABSTRACT ONLY" : "FULL TEXT"}).
Never invent sample sizes, software tools, p-values, or findings. If a field is not stated in the text, set value to "Not reported in provided text" and verbatimQuote to null.
verbatimQuote must be ONE contiguous span copied exactly from the Paper Text below: no ellipses ("..."), no bracketed edits, no paraphrase, and no joining of sentences from different sections. When the supporting text is spread across the paper, quote the single most specific span.

Paper Title: ${params.title}

Columns to extract:
${columnList}

Return a strict JSON object with this exact shape:
{
  "cells": [
    {
      "columnKey": "<matching key>",
      "value": "<concise synthesized answer>",
      "verbatimQuote": "<exact verbatim substring copied word-for-word from the paper text supporting the value, or null>",
      "sectionHint": "<section name such as Abstract, Methodology, Results, or Discussion, or null>"
    }
  ]
}

Paper Text:
"""
${boundedText}
"""`;

  const scope = params.keyScope ?? "all";
  const parsed = (
    provider === "groq"
      ? await callGroqJson(prompt, params.apiKey, scope)
      : await callGeminiJson(prompt, params.apiKey, scope)
  ) as {
    cells?: Array<{
      columnKey?: unknown;
      value?: unknown;
      verbatimQuote?: unknown;
      sectionHint?: unknown;
    }>;
  };

  const rawCells = Array.isArray(parsed?.cells) ? parsed.cells : [];
  const normalizeKey = (s: string) =>
    s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const byExact = new Map<string, (typeof rawCells)[number]>();
  const byNormalized = new Map<string, (typeof rawCells)[number]>();
  for (const c of rawCells) {
    if (typeof c?.columnKey !== "string" || !c.columnKey.trim()) continue;
    byExact.set(c.columnKey, c);
    byNormalized.set(normalizeKey(c.columnKey), c);
  }

  return params.columns.map((col) => {
    const raw =
      byExact.get(col.key) ??
      byNormalized.get(normalizeKey(col.key)) ??
      byNormalized.get(normalizeKey(col.label));
    const value =
      typeof raw?.value === "string" && raw.value.trim()
        ? raw.value.trim()
        : "Not reported in provided text";
    const quote =
      typeof raw?.verbatimQuote === "string" && raw.verbatimQuote.trim()
        ? raw.verbatimQuote.trim()
        : null;
    const sectionHint =
      typeof raw?.sectionHint === "string" && raw.sectionHint.trim()
        ? raw.sectionHint.trim()
        : null;

    const verification = verifyVerbatimQuote(quote, params.sourceText);

    return {
      columnKey: col.key,
      value,
      verbatimQuote: quote,
      sectionHint,
      isQuoteVerified: verification.isVerified,
    };
  });
}

/**
 * Cross-paper Contradiction, Consensus, and Research Gap synthesis across 2-15
 * selected studies.
 */
export async function synthesizeAcrossPapers(params: {
  researchQuestion?: string | null;
  papers: SynthesisPaperInput[];
  apiKey: string;
}): Promise<SynthesisReport> {
  const dossier = params.papers
    .map((p) => {
      const cellsText = p.cells
        .map(
          (c) =>
            `  - ${c.label}: ${c.value}${c.verbatimQuote ? ` [Quote: "${c.verbatimQuote.slice(0, 220)}"]` : ""}`,
        )
        .join("\n");
      return `[${p.citationLabel}] ${p.title}${p.journalTierLabel ? ` (${p.journalTierLabel})` : ""}
Abstract: ${(p.abstract || "No abstract").slice(0, 900)}
Extracted Matrix:
${cellsText || "  (No extracted columns yet)"}`;
    })
    .join("\n\n---\n\n");

  const prompt = `You are a PhD-level systematic literature review synthesizer.
Analyze the following ${params.papers.length} studies${params.researchQuestion ? ` for the research question: "${params.researchQuestion}"` : ""}.
Cite papers strictly by their bracketed [citationLabel] (e.g., [Smith, 2023]). Do not invent any paper or result.

Return a strict JSON object with this exact shape:
{
  "executiveSummary": "<2-3 sentence synthesis of the field state>",
  "themes": [
    {
      "theme": "<thematic cluster name>",
      "consensus": "<where studies agree, citing [Label]>",
      "contradictions": "<where findings conflict and why: sample, country, method, or period>",
      "researchGaps": "<specific unresolved gap>",
      "supportingPapers": ["<citationLabel>"]
    }
  ],
  "methodologicalGaps": ["<concrete methodological or dataset gap across the set>"],
  "recommendedNextStudies": ["<specific publishable research question / empirical test>"]
}

Studies Dossier:
${dossier}`;

  const parsed = (await callGeminiJson(prompt, params.apiKey, "all")) as Partial<SynthesisReport>;

  return {
    executiveSummary:
      typeof parsed.executiveSummary === "string"
        ? parsed.executiveSummary.trim()
        : "Synthesis generated across selected studies.",
    themes: Array.isArray(parsed.themes)
      ? parsed.themes
          .filter((t) => t && typeof t.theme === "string")
          .map((t) => ({
            theme: String(t.theme),
            consensus: String(t.consensus ?? ""),
            contradictions: String(t.contradictions ?? ""),
            researchGaps: String(t.researchGaps ?? ""),
            supportingPapers: Array.isArray(t.supportingPapers)
              ? t.supportingPapers.map(String)
              : [],
          }))
      : [],
    methodologicalGaps: Array.isArray(parsed.methodologicalGaps)
      ? parsed.methodologicalGaps.map(String)
      : [],
    recommendedNextStudies: Array.isArray(parsed.recommendedNextStudies)
      ? parsed.recommendedNextStudies.map(String)
      : [],
  };
}
