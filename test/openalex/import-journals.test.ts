import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Redis } from "@upstash/redis";

import { fakeDb, resetFakeDb } from "../fake-prisma";

vi.mock("@/lib/db", async () => {
  const { fakeDb } = await import("../fake-prisma/instance");
  return { default: fakeDb.client };
});

vi.mock("@/lib/tri-split/modules/registry", () => ({
  revalidateContent: vi.fn(),
}));

import { revalidateContent } from "@/lib/tri-split/modules/registry";
import {
  acceptedSource,
  clampImportLimit,
  normalizeIssn,
  runOpenAlexJournalImport,
} from "@/lib/openalex/import-journals";

const originalFetch = globalThis.fetch;

beforeEach(() => {
  resetFakeDb();
  vi.stubEnv("OPENALEX_IMPORT_AUTHOR_ID", "catalog-user");
  fakeDb.seed("user", { id: "catalog-user", journalCount: 0 });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.unstubAllEnvs();
});

describe("OpenAlex journal import helpers", () => {
  it("normalizes and validates ISSNs", () => {
    expect(normalizeIssn("2049-3630")).toBe("20493630");
    expect(normalizeIssn("2049-3631")).toBeNull();
    expect(normalizeIssn("1234-567X")).toBeNull();
  });

  it("clamps scheduled batches to a safe range", () => {
    expect(clampImportLimit(undefined)).toBe(25);
    expect(clampImportLimit(0)).toBe(25);
    expect(clampImportLimit(1.9)).toBe(1);
    expect(clampImportLimit(500)).toBe(100);
  });

  it("accepts journals with valid ISSNs regardless of age or works count", () => {
    const source = {
      id: "https://openalex.org/S123",
      display_name: "A Journal",
      type: "journal",
      issn_l: "2049-3630",
      works_count: 0,
      last_publication_year: 1950,
    };

    expect(acceptedSource(source)).toBe(true);
    expect(acceptedSource({ ...source, type: "repository" })).toBe(false);
    expect(acceptedSource({ ...source, issn_l: "2049-3631" })).toBe(false);
  });

  it("uses only the OpenAlex API and stores its homepage URL without visiting it", async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({
        meta: { next_cursor: null },
        results: [
          {
            id: "https://openalex.org/S123",
            display_name: "A Journal",
            type: "journal",
            issn_l: "2049-3630",
            homepage_url: "https://journal.example",
            works_count: 100,
            topics: [{ display_name: "Research", field: { display_name: "Science" } }],
          },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const values = new Map<string, unknown>();
    const get = async <TData>(key: string): Promise<TData | null> => {
      const value = values.get(key);
      return value === undefined ? null : value as TData;
    };
    const set: Redis["set"] = async (key, value, options) => {
      if (options?.nx && values.has(key)) return null;
      values.set(key, value);
      return "OK";
    };
    const redis = {
      get,
      set,
      del: async (key: string) => Number(values.delete(key)),
      pexpire: async () => 1,
    };

    const result = await runOpenAlexJournalImport({
      limit: 5,
      redis,
      sourceIndex: new Map([
        [
          "20493630",
          {
            printIssn: "2049-3630",
            electronicIssn: "2049-3631",
            impactFactor: 4.1,
            jcrYear: 2026,
            jcrQuartile: "Q1",
            jcrDisciplines: ["VIROLOGY"],
            jcrCategoryQuartiles: ["VIROLOGY|Q1"],
            jcrTotalCitations: 77299,
            jcrSourceUrl: "https://jcr.clarivate.com/",
            doajListed: true,
            aimsScopeUrl: "https://journal.example/aims",
            scopusStatus: "VERIFIED",
            scopusSourceUrl: "https://www.scopus.com/sourceid/123",
            scopusDataVersion: "Oct 2026",
            abdcRanking: "A_STAR",
            abdcYear: 2025,
            sjrScore: 2.4,
            sjrQuartile: "Q1",
            sjrYear: 2025,
            sjrSourceUrl: "https://www.scimagojr.com/journalsearch.php?q=123&tip=sid",
          },
        ],
      ]),
    });

    expect(result).toMatchObject({ success: true, fetched: 1, imported: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedUrls[0]).toContain("https://api.openalex.org/sources");
    expect(fakeDb.rows("journal")[0]).toMatchObject({
      title: "A Journal",
      printIssn: "2049-3630",
      electronicIssn: "2049-3631",
      jcrImpactFactor: 4.1,
      jcrYear: 2026,
      jcrQuartile: "Q1",
      jcrDisciplines: ["VIROLOGY"],
      jcrCategoryQuartiles: ["VIROLOGY|Q1"],
      jcrTotalCitations: 77299,
      website: "https://journal.example/",
      authorId: "catalog-user",
      openAlexDoajListed: true,
      aboutSourceUrl: "https://journal.example/aims",
      scopusIndexStatus: "VERIFIED",
      scopusDataVersion: "Oct 2026",
      abdcRanking: "A_STAR",
      abdcYear: 2025,
      sjrScore: 2.4,
      sjrQuartile: "Q1",
      sjrYear: 2025,
    });
    expect(fakeDb.rows("user")[0].journalCount).toBe(1);
    expect(fakeDb.rows("userActivity")).toHaveLength(0);
    expect(fakeDb.rows("journal")[0]).not.toHaveProperty("about");
    expect(fakeDb.rows("journal")[0]).toHaveProperty(
      "aboutSourceUrl",
      "https://journal.example/aims",
    );
    expect(revalidateContent).toHaveBeenCalledWith("JOURNAL", "catalog-user");
  });

  it("resets an expired completed scan before fetching the first page", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        requestedUrls.push(String(input));
        return new Response(
          JSON.stringify({ meta: { next_cursor: null }, results: [] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const values = new Map<string, unknown>([
      ["openalex:journals:cursor", "done"],
      ["openalex:journals:done-at", "0"],
    ]);
    const redis = {
      get: async <TData>(key: string): Promise<TData | null> =>
        values.has(key) ? (values.get(key) as TData) : null,
      set: async (key: string, value: unknown, options?: { nx?: boolean }) => {
        if (options?.nx && values.has(key)) return null;
        values.set(key, value);
        return "OK";
      },
      del: async (key: string) => Number(values.delete(key)),
      pexpire: async () => 1,
    };

    const result = await runOpenAlexJournalImport({
      limit: 5,
      redis,
      sourceIndex: new Map(),
    });

    expect(result).toMatchObject({ success: true, fetched: 0 });
    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]).toContain("cursor=*");
    expect(requestedUrls[0]).not.toContain("cursor=done");
  });

  it("imports only journals missing from the catalog and never rewrites one", async () => {
    const page = (displayName: string, publisher: string) =>
      new Response(
        JSON.stringify({
          meta: { next_cursor: null },
          results: [
            {
              id: "https://openalex.org/S123",
              display_name: displayName,
              type: "journal",
              issn_l: "2049-3630",
              host_organization_name: publisher,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(page("A Journal", "First Publisher"))
        .mockResolvedValueOnce(page("Renamed By OpenAlex", "Wrong Publisher")),
    );

    const values = new Map<string, unknown>();
    const redis = {
      get: async <TData>(key: string): Promise<TData | null> =>
        values.has(key) ? (values.get(key) as TData) : null,
      set: async (key: string, value: unknown, options?: { nx?: boolean }) => {
        if (options?.nx && values.has(key)) return null;
        values.set(key, value);
        return "OK";
      },
      del: async (key: string) => Number(values.delete(key)),
      pexpire: async () => 1,
    };

    const first = await runOpenAlexJournalImport({
      limit: 5,
      redis,
      sourceIndex: new Map(),
    });
    expect(first).toMatchObject({ imported: 1, skipped: 0 });
    expect(fakeDb.rows("journal")[0]).toMatchObject({ title: "A Journal" });

    // Force the completed cursor to be rescanned.
    values.set("openalex:journals:cursor", "done");
    values.set("openalex:journals:done-at", "0");

    const second = await runOpenAlexJournalImport({
      limit: 5,
      redis,
      sourceIndex: new Map(),
    });

    // The catalog is curated by hand: OpenAlex may add a journal, never
    // rewrite one, even when it now disagrees about the title and publisher.
    expect(second).toMatchObject({ imported: 0, skipped: 1 });
    expect(fakeDb.rows("journal")[0]).toMatchObject({
      title: "A Journal",
      publisher: "First Publisher",
    });
  });
});
