/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MockResultView } from "@/components/exam-prep/MockResultView";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/content/RichContent", () => ({
  RichContent: ({ content }: { content: string }) => <div>{content}</div>,
}));

vi.mock("@/components/content/MathText", () => ({
  MathText: ({ text }: { text: string }) => <span>{text}</span>,
}));

describe("MockResultView scorecard QA fixes", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders status counts, Marked filter, Try Again link, dark-readable Unattempted badge, and returnTo discussion links", () => {
    act(() => {
      root.render(
        <MockResultView
          rankSummary={null}
          leaderboard={[]}
          attempt={{
            id: "att-1",
            subjectId: "subj-1",
            unitId: "unit-1",
            paper: null,
            score: 2,
            maxScore: 6,
            accuracy: 50,
            attemptedCount: 2,
            correctCount: 1,
            incorrectCount: 1,
            totalQuestions: 3,
            timeTakenSeconds: 120,
            responses: [
              {
                id: "r1",
                selectedOptionIds: ["1"],
                isCorrect: true,
                isMarkedForReview: false,
                question: {
                  id: "q1",
                  slug: "q-one",
                  questionNumber: 1,
                  stem: "Question one",
                  options: [{ id: "1", label: "1", text: "Correct option" }],
                  correctOptionIds: ["1"],
                  answerStatus: "SINGLE",
                  explanation: "Because one.",
                  marks: 2,
                },
              },
              {
                id: "r2",
                selectedOptionIds: ["2"],
                isCorrect: false,
                isMarkedForReview: false,
                question: {
                  id: "q2",
                  slug: "q-two",
                  questionNumber: 2,
                  stem: "Question two",
                  options: [
                    { id: "1", label: "1", text: "Right" },
                    { id: "2", label: "2", text: "Wrong" },
                  ],
                  correctOptionIds: ["1"],
                  answerStatus: "SINGLE",
                  explanation: null,
                  marks: 2,
                },
              },
              {
                id: "r3",
                selectedOptionIds: [],
                isCorrect: null,
                isMarkedForReview: true,
                question: {
                  id: "q3",
                  slug: "q-three",
                  questionNumber: 3,
                  stem: "Question three",
                  options: [{ id: "1", label: "1", text: "Option" }],
                  correctOptionIds: ["1"],
                  answerStatus: "SINGLE",
                  explanation: null,
                  marks: 2,
                },
              },
            ],
          }}
        />,
      );
    });

    const text = (container.textContent ?? "").toLowerCase();
    expect(text).toContain("all (3)");
    expect(text).toContain("incorrect (1)");
    expect(text).toContain("correct (1)");
    expect(text).toContain("unattempted (1)");
    expect(text).toContain("marked (1)");
    expect(text).toContain("unattempted");
    expect(text).toContain("marked for review");
    expect(text).toContain("custom drill");
    expect(text).toContain("try again");

    const html = container.innerHTML;
    expect(html).toContain(
      'href="/learn/mock/practice?subjectId=subj-1&amp;unitId=unit-1&amp;count=5&amp;fresh=1"',
    );
    expect(html).toContain(
      'href="/learn/questions/q-one?returnTo=%2Flearn%2Fmock%2Fattempt%2Fatt-1"',
    );
    expect(html).toContain("dark:bg-slate-800 dark:text-slate-200");
  });
});
