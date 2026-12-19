/**
 * Theme token parity gate.
 *
 * `globals.css` keeps every surface colour in two hand-maintained blocks: the
 * light defaults on `:root` and the dark overrides on `html.dark,
 * html[data-theme="dark"]`. Nothing links them, so adding a token to `:root`
 * and forgetting the dark block ships a light value into dark mode — a white
 * card, an unreadable border — and only a human looking at that one screen
 * notices. `--border-strong` and `--surface-soft` drifted exactly that way.
 *
 * This test makes the second block mandatory. Tokens that legitimately have no
 * dark value must say so, with a reason, in `THEME_INDEPENDENT`; anything else
 * fails the suite with the token name in the message.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(
  join(process.cwd(), "src/app/globals.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

interface Rule {
  selector: string;
  body: string;
}

/** Split stylesheet text into top-level rules. Nested at-rules stay whole. */
function topLevelRules(source: string): Rule[] {
  const rules: Rule[] = [];
  let depth = 0;
  let start = 0;
  let selector = "";

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === "{") {
      if (depth === 0) selector = source.slice(start, i).trim();
      depth++;
    } else if (char === "}") {
      depth--;
      if (depth === 0) {
        rules.push({ selector, body: source.slice(source.indexOf("{", start) + 1, i) });
        start = i + 1;
      }
    }
  }

  return rules;
}

function customProperties(body: string): string[] {
  return Array.from(body.matchAll(/(--[A-Za-z0-9-]+)\s*:/g), (m) => m[1]).sort();
}

const rules = topLevelRules(css);

function rule(match: (selector: string) => boolean, label: string): Rule {
  const found = rules.find((candidate) => match(candidate.selector));
  if (!found) throw new Error(`globals.css has no top-level ${label} block`);
  return found;
}

const lightTokens = customProperties(
  rule((s) => s === ":root" || /(?:^|[;\s]):root$/.test(s), "`:root`").body,
);
const darkTokens = customProperties(
  rule(
    (s) => s.includes("html.dark") && s.includes('html[data-theme="dark"]'),
    "`html.dark`",
  ).body,
);

/**
 * Tokens that are deliberately identical in both themes. Every entry needs a
 * reason; a stale entry fails the suite.
 */
const THEME_INDEPENDENT = new Map<string, string>([
  ["--sb-min-viewport-width", "layout geometry (340px), not a colour"],
  ["--surface-grad", "derived by color-mix() from the overridden --surface-stop-*"],
  ["--surface-grad-strong", "derived by color-mix() from the overridden --surface-stop-*"],
]);

describe("theme tokens", () => {
  it("gives every :root colour a dark value or a documented exemption", () => {
    const dark = new Set(darkTokens);
    const missing = lightTokens.filter(
      (token) => !dark.has(token) && !THEME_INDEPENDENT.has(token),
    );

    expect(missing).toEqual([]);
  });

  it("never paints a token in dark mode that light mode does not define", () => {
    const light = new Set(lightTokens);
    const orphaned = darkTokens.filter((token) => !light.has(token));

    expect(orphaned).toEqual([]);
  });

  it("keeps the exemption list honest", () => {
    const light = new Set(lightTokens);
    const dark = new Set(darkTokens);

    for (const [token, reason] of THEME_INDEPENDENT) {
      expect(light.has(token), `${token} is exempted but no longer exists`).toBe(true);
      expect(dark.has(token), `${token} is exempted but now has a dark value`).toBe(false);
      expect(reason.trim().length, `${token} needs an exemption reason`).toBeGreaterThan(0);
    }
  });
});
