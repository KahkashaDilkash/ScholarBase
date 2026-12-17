/**
 * Select containment contract.
 *
 * A responsive `grid` without a base column template uses an implicit auto
 * track. On narrow viewports that track is sized by the Select trigger's
 * min-content width, so the control spills past its card even though the
 * trigger truncates its label. Every grid in a file rendering `Select` must
 * declare its base track (`grid-cols-1` or another explicit template).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (full.endsWith(".tsx")) found.push(full);
  }
  return found;
}

const hasGridToken = (line: string) => /(?:^|[\s"'`])grid(?:$|[\s"'`])/.test(line);
const hasBaseColumns = (line: string) =>
  /(?:^|[\s"'`])grid-cols-/.test(line);

describe("Select layout containment", () => {
  it("gives every Select-bearing grid an explicit base column track", () => {
    const offenders: string[] = [];
    for (const file of walk(join(ROOT, "src", "components"))) {
      const source = readFileSync(file, "utf8");
      if (!source.includes('from "@/components/ui/Select"')) continue;
      source.split("\n").forEach((line, index) => {
        if (!line.includes("className=")) return;
        if (hasGridToken(line) && !hasBaseColumns(line)) {
          offenders.push(
            `${relative(ROOT, file).replaceAll("\\", "/")}:${index + 1}`,
          );
        }
      });
    }

    expect(offenders).toEqual([]);
  });
});
