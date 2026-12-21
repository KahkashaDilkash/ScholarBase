import { describe, expect, it } from "vitest";
import {
  hasMarkdownTable,
  normalizeAssertionReasonText,
  normalizeExamText,
  normalizeMatchListText,
  normalizeWrappedExamLines,
  stripHindiText,
} from "../../src/lib/exam-prep/exam-text.mjs";

describe("stripHindiText", () => {
  it("keeps the English half of a bilingual line", () => {
    expect(stripHindiText("Moderator variable/प रमा◌जक चर")).toBe(
      "Moderator variable",
    );
  });

  it("drops Hindi-only lines and keeps later English", () => {
    const input = "Which is correct?\nयह सही है\nBoth are correct.";
    expect(stripHindiText(input)).toBe("Which is correct?\nBoth are correct.");
  });

  it("returns an empty string for Hindi-only content", () => {
    expect(stripHindiText("केवल िहन्दी")).toBe("");
  });

  it("is applied by normalizeExamText", () => {
    expect(normalizeExamText("Political parties/राजनीितक दल")).toBe(
      "Political parties",
    );
  });
});

describe("stripExamBoilerplate", () => {
  it("drops Topic headers, cover lines and quiz20 footers", () => {
    const input =
      "Topic:‐ 2 Political Science_B\nUGC NET 2022 SOCIOLOGY\n1) Read the passage\nquiz20.in - Free mock tests & more previous year papers";
    expect(normalizeExamText(input)).toBe("1) Read the passage");
  });

  it("removes option and question id markers", () => {
    expect(
      normalizeExamText("[Question ID = 6402] What is the answer? [Option ID = 25071]"),
    ).toBe("What is the answer?");
  });

  it("leaves an interleaved footer detectable instead of silently passing", () => {
    const corrupted =
      "social progress quiz20.incould be- assessedFree mock exactlytests & moreby previousthe socialyearpositionpapers of women.";
    expect(normalizeExamText(corrupted)).toMatch(/quiz20\.in/);
  });
});

describe("normalizeWrappedExamLines", () => {
  it("rejoins wrapped passage lines and drops the blank line between them", () => {
    const input =
      'The study titled, "Monetary Policy Transparency"\nconstructs an\n\nindex of\nmonetary policy transparency.';
    expect(normalizeWrappedExamLines(input)).toBe(
      'The study titled, "Monetary Policy Transparency" constructs an index of monetary policy transparency.',
    );
  });

  it("keeps list items, table rows and captions on their own lines", () => {
    const input = [
      "Which of the following is correct?",
      "A. One",
      "wrapped continuation",
      "B. Two",
      "| a | b |",
      "| --- | --- |",
      "| 1 | 2 |",
      "Choose the correct answer",
    ].join("\n");
    const output = normalizeWrappedExamLines(input);
    expect(output).toContain("A. One wrapped continuation");
    expect(output).toContain("\nB. Two");
    expect(output).toContain("| --- | --- |");
    expect(output.split("\n").at(-1)).toBe("Choose the correct answer");
  });

  it("runs inside normalizeExamText without losing assertion paragraphs", () => {
    expect(
      normalizeExamText("Assertion (A): Left. Reason (R): Right."),
    ).toContain("Assertion (A): Left.\n\nReason (R): Right.");
  });
});

describe("normalizeMatchListText", () => {
  it("turns interleaved List I / List II lines into a two-column table", () => {
    const input = [
      "Match List I with List II",
      "List I (File)",
      "List II (File Format)",
      "(A) Video",
      "(I) .xlsx",
      "(B) Podcast",
      "(II) .jpeg",
      "(C) Photograph",
      "(III) .mp4",
      "(D) Spreadsheet",
      "(IV) .mp3",
      "Choose the correct answer from the options given below:",
    ].join("\n");

    const output = normalizeMatchListText(input);

    expect(output).toContain("| List I (File) | List II (File Format) |");
    expect(output).toContain("| (A) Video | (I) .xlsx |");
    expect(output).toContain("| (D) Spreadsheet | (IV) .mp3 |");
    expect(output).toContain(
      "Choose the correct answer from the options given below:",
    );
  });

  it("turns block List I then List II sections into rows", () => {
    const input = [
      "Match the LIST-I with LIST-II",
      "",
      "**LIST-I – (Nature of Teaching)**",
      "A. Complex social process",
      "B. Interactive process",
      "",
      "**LIST-II – (Characteristics of Teaching)**",
      "I. Student-teacher together attain the objective",
      "II. Student develops as an independent individual after education",
      "",
      "Choose the **correct** answer from the options given below:",
    ].join("\n");

    const output = normalizeMatchListText(input);

    expect(output).toContain(
      "| LIST-I – (Nature of Teaching) | LIST-II – (Characteristics of Teaching) |",
    );
    expect(output).toContain(
      "| A. Complex social process | I. Student-teacher together attain the objective |",
    );
    expect(output).toContain(
      "| B. Interactive process | II. Student develops as an independent individual after education |",
    );
  });

  it("handles lowercase letters and lowercase roman numerals", () => {
    const input = ["List I", "a. One", "b. Two", "List II", "i. First", "ii. Second"].join(
      "\n",
    );

    const output = normalizeMatchListText(input);

    expect(output).toContain("| a. One | i. First |");
    expect(output).toContain("| b. Two | ii. Second |");
  });

  it("strips bullet prefixes before building rows", () => {
    const input = [
      "**List I**",
      "* A. Alpha",
      "* B. Beta",
      "**List II**",
      "* I. Roman one",
      "* II. Roman two",
    ].join("\n");

    const output = normalizeMatchListText(input);

    expect(output).toContain("| A. Alpha | I. Roman one |");
    expect(output).toContain("| B. Beta | II. Roman two |");
  });

  it("leaves an existing Markdown table unchanged", () => {
    const input = ["| LIST-I | LIST-II |", "| --- | --- |", "| A. x | I. y |"].join(
      "\n",
    );

    expect(normalizeMatchListText(input)).toBe(input);
    expect(hasMarkdownTable(input)).toBe(true);
  });

  it("leaves rich HTML untouched", () => {
    const input = "<p>List I</p><p>A. x</p><p>List II</p><p>I. y</p>";

    expect(normalizeMatchListText(input)).toBe(input);
  });

  it("leaves text with only one list untouched", () => {
    const input = ["List I", "A. x", "B. y"].join("\n");

    expect(normalizeMatchListText(input)).toBe(input);
  });

  it("does not rewrite rows containing a pipe", () => {
    const input = [
      "List I",
      "A. |x|",
      "B. y",
      "List II",
      "I. p",
      "II. q",
    ].join("\n");

    expect(normalizeMatchListText(input)).toBe(input);
  });

  it("is idempotent", () => {
    const input = [
      "List I (File)",
      "List II (File Format)",
      "(A) Video",
      "(I) .xlsx",
      "(B) Podcast",
      "(II) .jpeg",
    ].join("\n");

    const once = normalizeMatchListText(input);
    expect(normalizeMatchListText(once)).toBe(once);
  });
});

describe("normalizeAssertionReasonText", () => {
  it("splits an inline Reason label onto its own paragraph", () => {
    const input =
      "Given below are two statements.\nAssertion (A): Green hydrogen matters. Reason (R): Hydrogen has high energy content.";

    const output = normalizeAssertionReasonText(input);

    expect(output).toContain(
      "Assertion (A): Green hydrogen matters.\n\nReason (R): Hydrogen has high energy content.",
    );
  });

  it("splits bold assertion and reason labels", () => {
    const input =
      "Intro. **Assertion 'A':** First statement. **Reasons 'R':** Second statement.";

    const output = normalizeAssertionReasonText(input);

    expect(output).toContain("**Assertion 'A':** First statement.");
    expect(output).toContain("**Reasons 'R':** Second statement.");
    expect(output.indexOf("Reason")).toBeGreaterThan(
      output.indexOf("Assertion"),
    );
    expect(output).toContain("First statement.\n\n");
  });

  it("leaves already separated statements unchanged", () => {
    const input =
      "Assertion (A): One.\nReason (R): Two.";

    expect(normalizeAssertionReasonText(input)).toBe(input);
  });

  it("does not split the intro sentence that mentions both labels", () => {
    const input =
      "Given below are two statements: One is labelled as Assertion (A) and the other is labelled as Reason (R).\nAssertion (A): Left. Reason (R): Right.";

    const output = normalizeAssertionReasonText(input);

    expect(output).toContain("labelled as Reason (R).\nAssertion (A): Left.");
    expect(output).toContain("Assertion (A): Left.\n\nReason (R): Right.");
  });

  it("does not split unlabelled prose about assertion and reason", () => {
    const input = "Assertion (A) is correct but Reason (R) is not correct.";

    expect(normalizeAssertionReasonText(input)).toBe(input);
  });

  it("applies both normalizations through normalizeExamText", () => {
    expect(
      normalizeExamText("List I\nA. First\nB. Second\nList II\nI. One\nII. Two"),
    ).toContain("| List I | List II |");
    expect(
      normalizeExamText("Assertion (A): Left. Reason (R): Right."),
    ).toContain("Assertion (A): Left.\n\nReason (R): Right.");
  });
});
