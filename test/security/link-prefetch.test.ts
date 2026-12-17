import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Route-link prefetch guard.
 *
 * Every internal <Link> must opt out of Next.js automatic prefetching. A
 * default prefetch renders the target route's RSC payload (including the root
 * layout's auth/profile/unread queries) in the background for every link in
 * the viewport, which fan-outs into floods on list pages and can consume
 * rate-limit budgets for pages the user never opened.
 */

const SRC_DIR = join(process.cwd(), "src");

function collectTsx(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectTsx(full));
    } else if (full.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function unprefetchedLinkLines(source: string): number[] {
  const code = stripComments(source);
  const violations: number[] = [];
  let index = 0;

  while (index < code.length) {
    const start = code.indexOf("<Link", index);
    if (start === -1) break;
    const after = start + 5;
    const next = code[after];
    if (!next || !" \t\r\n>/".includes(next)) {
      index = after;
      continue;
    }

    let cursor = after;
    let braceDepth = 0;
    let quote: string | null = null;
    while (cursor < code.length) {
      const char = code[cursor];
      if (quote) {
        if (char === "\\") {
          cursor += 2;
          continue;
        }
        if (char === quote) quote = null;
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === "{") {
        braceDepth += 1;
      } else if (char === "}") {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (char === ">" && braceDepth === 0) {
        break;
      }
      cursor += 1;
    }

    if (cursor >= code.length) break;
    const tag = code.slice(start, cursor);
    if (!/\bprefetch\b/.test(tag)) {
      const line = code.slice(0, start).split("\n").length;
      violations.push(line);
    }
    index = cursor + 1;
  }

  return violations;
}

describe("route link prefetch guard", () => {
  it("sets prefetch={false} on every <Link>", () => {
    const violations: string[] = [];
    for (const file of collectTsx(SRC_DIR)) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("<Link")) continue;
      for (const line of unprefetchedLinkLines(source)) {
        violations.push(`${file.slice(process.cwd().length + 1)}:${line}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
