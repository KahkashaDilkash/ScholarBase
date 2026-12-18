import { describe, expect, it } from "vitest";
import { formatPaperSessionLabel } from "@/lib/format";

describe("formatPaperSessionLabel", () => {
  it("shows the session and the year together", () => {
    expect(
      formatPaperSessionLabel({ title: "UGC NET Paper 1", year: 2022, session: "9 July" }),
    ).toBe("9 July 2022");
  });

  it("does not repeat a year already present in the session", () => {
    expect(
      formatPaperSessionLabel({
        title: "UGC NET Paper 1",
        year: 2022,
        session: "9 July 2022",
      }),
    ).toBe("9 July 2022");
  });

  it("falls back to the year when there is no session", () => {
    expect(formatPaperSessionLabel({ title: "UGC NET Paper 1", year: 2022 })).toBe(
      "2022",
    );
  });

  it("falls back to the title when there is neither", () => {
    expect(formatPaperSessionLabel({ title: "UGC NET Paper 1" })).toBe(
      "UGC NET Paper 1",
    );
  });
});
