import { describe, expect, it } from "vitest";
import {
  EXAM_COUNTERS,
  reconcileExamCounters,
} from "../../scripts/exam-prep/exam-counters.mjs";

type CounterRow = { id: string; label: string; stored: number; actual: number };

/**
 * Minimal `pg` stand-in: returns queued stale rows per `Table.column` and
 * records every statement so tests can prove a dry run never writes.
 */
function createFakeClient(stale: Record<string, CounterRow[]> = {}) {
  const selects: string[] = [];
  const updates: string[] = [];
  const pending = new Map(
    Object.entries(stale).map(([key, rows]) => [key, [...rows]]),
  );
  return {
    selects,
    updates,
    async query(sql: string) {
      if (sql.startsWith("SELECT")) {
        selects.push(sql);
        const table = /FROM "(\w+)" t/.exec(sql)?.[1] ?? "";
        const column = /t\."(\w+)" AS stored/.exec(sql)?.[1] ?? "";
        const rows = pending.get(`${table}.${column}`) ?? [];
        return { rows: rows.splice(0) };
      }
      updates.push(sql);
      return { rows: [] };
    },
  };
}

describe("reconcileExamCounters", () => {
  it("reports stale rows without writing on a dry run", async () => {
    const client = createFakeClient({
      "ExamSubject.questionCount": [
        { id: "s1", label: "ugc-net-paper-1", stored: 4300, actual: 12237 },
      ],
      "ExamPaper.questionCount": [
        { id: "p1", label: "paper-a", stored: 0, actual: 50 },
      ],
    });
    const logs: string[] = [];

    const result = await reconcileExamCounters(client, {
      log: (line) => logs.push(line),
    });

    expect(result.stale).toBe(2);
    expect(result.updated).toBe(0);
    expect(client.selects).toHaveLength(EXAM_COUNTERS.length);
    expect(client.updates).toEqual([]);
    expect(logs).toContain("ExamSubject.questionCount: 1 stale");
    expect(logs).toContain("  ugc-net-paper-1: 4300 → 12237");
    expect(logs.join("\n")).toContain("Dry run.");
  });

  it("updates only the counters that are stale", async () => {
    const client = createFakeClient({
      "ExamSubject.paperCount": [
        { id: "s1", label: "ugc-net-paper-1", stored: 22, actual: 243 },
      ],
    });

    const result = await reconcileExamCounters(client, {
      apply: true,
      log: () => {},
    });

    expect(result.stale).toBe(1);
    expect(result.updated).toBe(1);
    expect(client.updates).toHaveLength(1);
    expect(client.updates[0]).toContain('UPDATE "ExamSubject"');
    expect(client.updates[0]).toContain('"paperCount"');
    expect(client.updates[0]).toContain("IS DISTINCT FROM");
  });

  it("counts live content only", async () => {
    const client = createFakeClient();

    await reconcileExamCounters(client, { log: () => {} });

    const [subjectQuestions, subjectPapers, unitQuestions, paperQuestions] =
      client.selects;
    expect(subjectQuestions).toContain('"isDeleted" = false');
    expect(subjectPapers).toContain('"isPublished" = true');
    expect(unitQuestions).toContain('"unitId" IS NOT NULL');
    expect(paperQuestions).toContain('"paperId" IS NOT NULL');
  });

  it("says nothing is stale when every counter matches", async () => {
    const client = createFakeClient();
    const logs: string[] = [];

    const result = await reconcileExamCounters(client, {
      log: (line) => logs.push(line),
    });

    expect(result.stale).toBe(0);
    expect(logs).toEqual(["Exam counters are in sync."]);
  });
});
