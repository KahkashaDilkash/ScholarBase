import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { extractText, getDocumentProxy } from "unpdf";
import { validateExternalUrl } from "@/lib/external-url";
import { chunkAcademicSections } from "./sections";

const MAX_OA_PDF_BYTES = 15 * 1024 * 1024; // 15 MB strict memory cap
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
    throw new Error("Open Access PDF URL is required.");
  }
  const url = new URL(validated);
  if (isPrivateOrBlockedHost(url.hostname)) {
    throw new Error("Blocked non-public host.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error("Blocked non-standard port.");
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
    throw new Error("Could not resolve Open Access host.");
  }

  if (resolved.length === 0) {
    throw new Error("Open Access host resolved to no addresses.");
  }
  for (const record of resolved) {
    if (isPrivateOrBlockedHost(record.address)) {
      throw new Error("Blocked Open Access host resolving to private address.");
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
      throw new Error("Open Access PDF fetch exceeded the time budget.");
    }

    try {
      response = await fetch(currentUrl.toString(), {
        method: "GET",
        headers: {
          Accept: "application/pdf,application/octet-stream;q=0.9,*/*;q=0.8",
          "User-Agent": "ScholarBase-ScholarSynth/1.0 (+https://scholarbase.app)",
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
        throw new Error("Open Access PDF fetch timed out.");
      }
      throw err;
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error("Open Access redirect missing Location header.");
      }
      const nextAbsolute = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeOaUrlWithDns(nextAbsolute);
      continue;
    }
    break;
  }

  if (!response) {
    throw new Error("Failed to fetch Open Access PDF.");
  }
  if (response.status >= 300 && response.status < 400) {
    throw new Error("Too many redirects from Open Access publisher link.");
  }
  if (!response.ok) {
    throw new Error(`Could not retrieve Open Access PDF (HTTP ${response.status}).`);
  }

  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_OA_PDF_BYTES) {
    throw new Error("Open Access PDF exceeds the 15 MB memory safety limit.");
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  // Reject before reading the body: a landing page is worth 0 bytes of download.
  if (contentType.includes("text/html")) {
    throw new Error(
      "The publisher link returned an HTML landing page instead of a direct PDF. Drop your local PDF directly instead.",
    );
  }
  if (contentType.startsWith("text/") || contentType.includes("json")) {
    throw new Error(
      "The publisher link returned a web page instead of a direct PDF. Drop your local PDF directly instead.",
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Empty response stream from Open Access link.");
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
          throw new Error("Open Access PDF exceeds the 15 MB memory safety limit.");
        }
        chunks.push(value);
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw new Error("Open Access PDF download timed out.");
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
    throw new Error(
      "Downloaded Open Access file is not a valid PDF. Drop your local PDF directly instead.",
    );
  }

  const pdfProxy = await getDocumentProxy(merged);
  const pageCount = pdfProxy.numPages;
  const extracted = await extractText(pdfProxy, { mergePages: true });
  const rawText = typeof extracted.text === "string" ? extracted.text : "";

  if (!rawText.trim()) {
    throw new Error("No extractable text found in Open Access PDF (may be scanned images).");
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
