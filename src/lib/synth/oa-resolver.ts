import { installIpv4Dns } from "@/lib/ipv4-dns";
installIpv4Dns();

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { extractText, getDocumentProxy } from "unpdf";
import { validateExternalUrl } from "@/lib/external-url";
import { chunkAcademicSections } from "./sections";

const MAX_OA_PDF_BYTES = 8 * 1024 * 1024; // 8 MB strict memory cap
// Text extraction is CPU-bound on the single event loop, so one thesis-sized
// PDF (hundreds of pages) blocks every other shard for minutes and the health
// probe times out. Real articles are far below this; long documents are books,
// reports and theses that never carry a usable abstract/quote pair anyway.
const MAX_OA_PDF_PAGES = 30;
/**
 * PDF.js text extraction is synchronous CPU work on the one Node event loop, so
 * concurrent parses multiply latency instead of overlapping: 8 shards walking
 * their candidates each stacked up to 6 parses and froze the whole process for
 * minutes (health probe 000, cycles past the 420 s curl timeout). Two at a time
 * keeps the loop responsive while still overlapping the network fetch of the
 * next PDF with the parse of the current one.
 *
 * The counter lives on `globalThis` because Next bundles server code per route
 * and a module-scoped value would not be shared across bundles.
 */
const PARSE_SLOTS = 2;
const PARSE_SLOT_KEY = Symbol.for("scholarbase.synth.parse-slots");
type ParseSlotState = { active: number; queue: Array<() => void> };

async function withParseSlot<T>(run: () => Promise<T>): Promise<T> {
  const host = globalThis as typeof globalThis & {
    [PARSE_SLOT_KEY]?: ParseSlotState;
  };
  const state = (host[PARSE_SLOT_KEY] ??= { active: 0, queue: [] });
  if (state.active >= PARSE_SLOTS) {
    await new Promise<void>((resolve) => state.queue.push(resolve));
  }
  state.active += 1;
  try {
    return await run();
  } finally {
    state.active -= 1;
    state.queue.shift()?.();
  }
}
/**
 * Dead publisher links are the dominant cost of the enrichment walk, and they
 * fail in the connect/TTFB phase (403, HTML landing page, DNS black hole). The
 * old single 20 s ceiling per redirect hop let one bad URL hold the shared web
 * process for up to 80 s, so a run's 45 s PDF budget could be spent by a single
 * link. 10 s is still generous for a 15 MB transfer and fails 2x sooner.
 */
const OA_REQUEST_TIMEOUT_MS = 10_000;
/** Hard ceiling for one OA location, all redirect hops included. */
const OA_TOTAL_TIMEOUT_MS = 25_000;
const MAX_REDIRECT_HOPS = 3;

export class OaFetchError extends Error {
  readonly permanent: boolean;
  /** Whether the refusal reflects the host itself rather than this paper. */
  readonly hostRefusal: boolean;

  constructor(
    message: string,
    options?: { permanent?: boolean; hostRefusal?: boolean; cause?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "OaFetchError";
    this.permanent = options?.permanent ?? false;
    this.hostRefusal = options?.hostRefusal ?? this.permanent;
  }
}

export function isPermanentOaFailure(error: unknown): boolean {
  return error instanceof OaFetchError && error.permanent;
}

export function isHostRefusalOaFailure(error: unknown): boolean {
  return error instanceof OaFetchError && error.hostRefusal;
}

export function isPrivateOrBlockedHost(hostOrIp: string): boolean {
  const lower = hostOrIp.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "0.0.0.0" ||
    lower === "::" ||
    lower === "::1"
  ) {
    return true;
  }

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const ipv4Candidate = lower.startsWith("::ffff:") ? lower.slice(7) : lower;
  const ipVersion = isIP(ipv4Candidate);

  if (ipVersion === 4) {
    const parts = ipv4Candidate.split(".").map(Number);
    if (parts[0] === 0) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] >= 224) return true; // multicast / reserved
  }

  if (ipVersion === 6 || isIP(lower) === 6) {
    if (
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80") ||
      lower.startsWith("ff")
    ) {
      return true;
    }
  }
  return false;
}

export function assertSafeOaUrl(rawUrl: string): URL {
  const validated = validateExternalUrl(rawUrl, "Open Access PDF URL", 1024);
  if (!validated) {
    throw new OaFetchError("Open Access PDF URL is required.", { permanent: true });
  }
  const url = new URL(validated);
  if (isPrivateOrBlockedHost(url.hostname)) {
    throw new OaFetchError("Blocked non-public host.", { permanent: true });
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new OaFetchError("Blocked non-standard port.", { permanent: true });
  }
  return url;
}

/**
 * Full SSRF validation including DNS resolution so hostnames resolving to
 * loopback / RFC1918 / link-local metadata IPs are blocked before fetching.
 */
export async function assertSafeOaUrlWithDns(rawUrl: string): Promise<URL> {
  const url = assertSafeOaUrl(rawUrl);
  if (isIP(url.hostname) !== 0) {
    return url;
  }

  let resolved: Array<{ address: string }>;
  try {
    resolved = await lookup(url.hostname, { all: true });
  } catch {
    throw new OaFetchError("Could not resolve Open Access host.");
  }

  if (resolved.length === 0) {
    throw new OaFetchError("Open Access host resolved to no addresses.");
  }
  for (const record of resolved) {
    if (isPrivateOrBlockedHost(record.address)) {
      throw new OaFetchError("Blocked Open Access host resolving to private address.", {
        permanent: true,
      });
    }
  }

  return url;
}

/**
 * Fetch a legal Open Access PDF strictly in memory (up to 15 MB) with manual
 * SSRF-checked redirect hops, extract section-chunked text via `unpdf`, and
 * discard the binary buffer immediately.
 *
 * `deadlineAt` lets the caller share one wall-clock budget across several
 * locations: without it a single slow link can outlive the caller's budget,
 * because the budget was only checked between URLs.
 */
export async function extractOaPdfInMemory(
  rawUrl: string,
  options?: { deadlineAt?: number },
): Promise<{
  cleanedText: string;
  pageCount: number;
  wordCount: number;
  strippedReferences: boolean;
}> {
  const deadlineAt = Math.min(
    options?.deadlineAt ?? Number.POSITIVE_INFINITY,
    Date.now() + OA_TOTAL_TIMEOUT_MS,
  );
  let currentUrl = await assertSafeOaUrlWithDns(rawUrl);
  let response: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      throw new OaFetchError("Open Access PDF fetch exceeded the time budget.");
    }

    try {
      response = await fetch(currentUrl.toString(), {
        method: "GET",
        headers: {
          Accept: "application/pdf,application/octet-stream;q=0.9,*/*;q=0.8",
          "User-Agent": "ScholarBase/1.0 (Scholar Synth; +https://scholarbase.app)",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(
          Math.min(OA_REQUEST_TIMEOUT_MS, remainingMs),
        ),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        throw new OaFetchError("Open Access PDF fetch timed out.");
      }
      throw err;
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new OaFetchError("Open Access redirect missing Location header.", {
          permanent: true,
        });
      }
      const nextAbsolute = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeOaUrlWithDns(nextAbsolute);
      continue;
    }
    break;
  }

  if (!response) {
    throw new OaFetchError("Failed to fetch Open Access PDF.");
  }
  if (response.status >= 300 && response.status < 400) {
    throw new OaFetchError("Too many redirects from Open Access publisher link.", {
      permanent: true,
    });
  }
  if (!response.ok) {
    throw new OaFetchError(
      `Could not retrieve Open Access PDF (HTTP ${response.status}).`,
      {
        permanent:
          response.status === 403 ||
          response.status === 404 ||
          response.status === 405 ||
          response.status === 410,
      },
    );
  }

  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_OA_PDF_BYTES) {
    throw new OaFetchError("Open Access PDF exceeds the 8 MB memory safety limit.", {
      permanent: true,
      hostRefusal: false,
    });
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  // Reject before reading the body: a landing page is worth 0 bytes of download.
  if (contentType.includes("text/html")) {
    throw new OaFetchError(
      "The publisher link returned an HTML landing page instead of a direct PDF. Drop your local PDF directly instead.",
      { permanent: true },
    );
  }
  if (contentType.startsWith("text/") || contentType.includes("json")) {
    throw new OaFetchError(
      "The publisher link returned a web page instead of a direct PDF. Drop your local PDF directly instead.",
      { permanent: true },
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new OaFetchError("Empty response stream from Open Access link.");
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_OA_PDF_BYTES) {
          await reader.cancel().catch(() => {});
          throw new OaFetchError("Open Access PDF exceeds the 8 MB memory safety limit.", {
            permanent: true,
            hostRefusal: false,
          });
        }
        chunks.push(value);
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw new OaFetchError("Open Access PDF download timed out.");
    }
    throw err;
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  // Verify PDF magic header (%PDF-) before invoking PDF.js parser
  const header = new TextDecoder().decode(merged.subarray(0, 5));
  if (header !== "%PDF-") {
    throw new OaFetchError(
      "Downloaded Open Access file is not a valid PDF. Drop your local PDF directly instead.",
      { permanent: true, hostRefusal: false },
    );
  }

  const pdfProxy = await withParseSlot(() => getDocumentProxy(merged));
  const pageCount = pdfProxy.numPages;
  if (pageCount > MAX_OA_PDF_PAGES) {
    throw new OaFetchError(
      `Open Access PDF has ${pageCount} pages (limit ${MAX_OA_PDF_PAGES}); treating as a long-form document.`,
      { permanent: true, hostRefusal: false },
    );
  }
  const extracted = await withParseSlot(() =>
    extractText(pdfProxy, { mergePages: true }),
  );
  const rawText = typeof extracted.text === "string" ? extracted.text : "";

  if (!rawText.trim()) {
    throw new OaFetchError(
      "No extractable text found in Open Access PDF (may be scanned images).",
      { permanent: true, hostRefusal: false },
    );
  }

  const { cleanedText, strippedReferences } = chunkAcademicSections(rawText);
  const wordCount = cleanedText.split(/\s+/).filter(Boolean).length;

  return {
    cleanedText,
    pageCount,
    wordCount,
    strippedReferences,
  };
}
