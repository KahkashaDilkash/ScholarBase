import { describe, expect, it } from "vitest";

import {
  SITE_FEATURES,
  homeFeatures,
  sidebarFeatures,
} from "@/constants/features";

describe("site feature catalog", () => {
  it("keeps flagship features on both the homepage and the sidebar", () => {
    const homeIds = homeFeatures(true).map((feature) => feature.id);
    const sidebarIds = sidebarFeatures(true).map((feature) => feature.id);

    for (const id of ["shield", "synth", "learn", "journal-finder"]) {
      expect(homeIds, `home:${id}`).toContain(id);
      expect(sidebarIds, `sidebar:${id}`).toContain(id);
    }
  });

  it("respects the Contributions coming-soon gate on both surfaces", () => {
    expect(homeFeatures(true).some((feature) => feature.id === "contributions")).toBe(false);
    expect(sidebarFeatures(true).some((feature) => feature.id === "contributions")).toBe(false);
    expect(homeFeatures(false).some((feature) => feature.id === "contributions")).toBe(true);
    expect(sidebarFeatures(false).some((feature) => feature.id === "contributions")).toBe(true);
  });

  it("keeps in-progress publishing surfaces out of the public catalog", () => {
    expect(
      SITE_FEATURES.some(
        (feature) => feature.href === "/sbj" || feature.href === "/sbc",
      ),
    ).toBe(false);
  });

  it("uses unique ids and internal hrefs", () => {
    const ids = SITE_FEATURES.map((feature) => feature.id);
    const hrefs = SITE_FEATURES.map((feature) => feature.href);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs.every((href) => href.startsWith("/"))).toBe(true);
  });

  it("orders sidebar features by sidebarOrder, not by homepage order", () => {
    const sidebarIds = sidebarFeatures(true).map((feature) => feature.id);
    expect(sidebarIds.slice(0, 6)).toEqual([
      "feed",
      "scholars",
      "messages",
      "shield",
      "journal-finder",
      "synth",
    ]);
  });

  it("keeps the original sidebar labels authoritative across the site", () => {
    const labels = Object.fromEntries(
      SITE_FEATURES.map((feature) => [feature.id, feature.name]),
    );

    expect(labels).toMatchObject({
      feed: "Research Feed",
      blogs: "Research Blogs",
      courses: "Research Courses",
      exams: "Exam Updates",
      surveys: "Research Survey",
      supervisors: "Supervisor Suggest",
      shield: "Scholar Shield",
      synth: "Scholar Synth",
      learn: "Learning Zone",
      help: "Scholar Suggest",
      grants: "Research Grants",
    });
  });
});
