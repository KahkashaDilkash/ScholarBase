import { describe, expect, it } from "vitest";
import {
  resolveLearnBackLink,
  sanitizeLearnReturnTo,
  withReturnTo,
} from "@/lib/exam-prep/navigation";

describe("Learning Zone returnTo navigation helpers", () => {
  it("accepts safe /learn subpaths and query strings while blocking open redirects", () => {
    expect(sanitizeLearnReturnTo("/learn?tab=questions&subject=ugc-net-commerce")).toBe(
      "/learn?tab=questions&subject=ugc-net-commerce",
    );
    expect(sanitizeLearnReturnTo("/learn/subjects/ugc-net-commerce")).toBe(
      "/learn/subjects/ugc-net-commerce",
    );
    expect(sanitizeLearnReturnTo("/learn/papers/june-2024")).toBe(
      "/learn/papers/june-2024",
    );
    expect(sanitizeLearnReturnTo("/learn/mock/attempt/att-1")).toBe(
      "/learn/mock/attempt/att-1",
    );

    expect(sanitizeLearnReturnTo("https://evil.example/learn")).toBeNull();
    expect(sanitizeLearnReturnTo("//evil.example/learn")).toBeNull();
    expect(sanitizeLearnReturnTo("/learning-fake")).toBeNull();
    expect(sanitizeLearnReturnTo("/learn\nLocation: https://evil.com")).toBeNull();
    expect(sanitizeLearnReturnTo(null)).toBeNull();
  });

  it("appends encoded returnTo safely with existing or new query string", () => {
    expect(withReturnTo("/learn/questions/q1", "/learn?subject=commerce")).toBe(
      "/learn/questions/q1?returnTo=%2Flearn%3Fsubject%3Dcommerce",
    );
    expect(
      withReturnTo("/learn/add?paperId=p1", "/learn/papers/june-2024"),
    ).toBe("/learn/add?paperId=p1&returnTo=%2Flearn%2Fpapers%2Fjune-2024");
    expect(withReturnTo("/learn/questions/q1", "https://evil.com")).toBe(
      "/learn/questions/q1",
    );
  });

  it("resolves tailored Back labels across all Learning Zone flows", () => {
    expect(
      resolveLearnBackLink("/learn/mock/attempt/att-1", "/learn?tab=questions", "Back"),
    ).toEqual({ href: "/learn/mock/attempt/att-1", label: "Back to Scorecard" });

    expect(
      resolveLearnBackLink("/learn/papers/june-2024", "/learn?tab=questions", "Back"),
    ).toEqual({ href: "/learn/papers/june-2024", label: "Back to Paper" });

    expect(
      resolveLearnBackLink("/learn/subjects/ugc-net-commerce", "/learn?tab=questions", "Back"),
    ).toEqual({ href: "/learn/subjects/ugc-net-commerce", label: "Back to Subject Syllabus" });

    expect(
      resolveLearnBackLink("/learn?tab=mocks", "/learn?tab=questions", "Back"),
    ).toEqual({ href: "/learn?tab=mocks", label: "Back to CBT Mocks" });

    expect(
      resolveLearnBackLink("/learn?tab=questions&unit=u1", "/learn?tab=questions", "Back"),
    ).toEqual({ href: "/learn?tab=questions&unit=u1", label: "Back to Question Bank" });

    expect(
      resolveLearnBackLink("https://evil.com", "/learn?tab=questions", "Fallback"),
    ).toEqual({ href: "/learn?tab=questions", label: "Fallback" });
  });
});
