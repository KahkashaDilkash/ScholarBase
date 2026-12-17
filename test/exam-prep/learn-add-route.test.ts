import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("Learning Zone add-question route", () => {
  it("uses /learn/add like every other module add route", () => {
    expect(existsSync(join(ROOT, "src/app/learn/add/page.tsx"))).toBe(true);
    expect(
      existsSync(join(ROOT, "src/app/learn/questions/add/page.tsx")),
    ).toBe(false);

    expect(read("src/app/learn/add/page.tsx")).toContain(
      'withReturnTo("/learn/add", returnTo)',
    );
    expect(read("src/app/learn/page.tsx")).toContain(
      'addHref={withReturnTo("/learn/add", currentTabUrl)}',
    );
    expect(read("src/components/exam-prep/LeaderboardsView.tsx")).toContain(
      'href={withReturnTo("/learn/add", currentLeaderboardUrl)}',
    );
  });

  it("keeps the old URL redirected before the dynamic question route", () => {
    expect(read("next.config.ts")).toMatch(
      /source:\s*"\/learn\/questions\/add",\s*destination:\s*"\/learn\/add"/,
    );
  });
});
