#!/usr/bin/env node
/**
 * Reconciles the materialized exam counters the Learning Zone reads
 * (`ExamSubject.questionCount`, `ExamSubject.paperCount`,
 * `ExamSyllabusUnit.questionCount`, `ExamPaper.questionCount`) against the
 * rows they summarize.
 *
 * The read path never runs a relational `_count`; it trusts these scalars. A
 * partial import or a write path that forgets a counter therefore shows a
 * stale total forever, so this module is the single recomputation used by both
 * `recompute-exam-counters.mjs` and `import-pyq.mjs`.
 *
 * Only mismatched rows are touched, and raw SQL avoids bumping `updatedAt`
 * (Prisma's `@updatedAt` is applied by the client, not a database trigger).
 */

const AGGREGATES = {
  subjectQuestions: `SELECT "subjectId" AS fk, COUNT(*)::int AS n
                       FROM "ExamQuestion"
                      WHERE "isDeleted" = false
                      GROUP BY "subjectId"`,
  subjectPapers: `SELECT "subjectId" AS fk, COUNT(*)::int AS n
                    FROM "ExamPaper"
                   WHERE "isPublished" = true
                   GROUP BY "subjectId"`,
  unitQuestions: `SELECT "unitId" AS fk, COUNT(*)::int AS n
                    FROM "ExamQuestion"
                   WHERE "isDeleted" = false AND "unitId" IS NOT NULL
                   GROUP BY "unitId"`,
  paperQuestions: `SELECT "paperId" AS fk, COUNT(*)::int AS n
                     FROM "ExamQuestion"
                    WHERE "isDeleted" = false AND "paperId" IS NOT NULL
                    GROUP BY "paperId"`,
};

/** Every materialized counter that summarizes exam content. */
export const EXAM_COUNTERS = [
  {
    key: "subjectQuestions",
    table: "ExamSubject",
    column: "questionCount",
    label: "slug",
    aggregate: "subjectQuestions",
  },
  {
    key: "subjectPapers",
    table: "ExamSubject",
    column: "paperCount",
    label: "slug",
    aggregate: "subjectPapers",
  },
  {
    key: "unitQuestions",
    table: "ExamSyllabusUnit",
    column: "questionCount",
    label: "slug",
    aggregate: "unitQuestions",
  },
  {
    key: "paperQuestions",
    table: "ExamPaper",
    column: "questionCount",
    label: "slug",
    aggregate: "paperQuestions",
  },
];

function selectSql(counter) {
  return `SELECT t.id, t."${counter.label}" AS label,
                 t."${counter.column}" AS stored,
                 COALESCE(a.n, 0)::int AS actual
            FROM "${counter.table}" t
            LEFT JOIN (${AGGREGATES[counter.aggregate]}) a ON a.fk = t.id
           WHERE t."${counter.column}" IS DISTINCT FROM COALESCE(a.n, 0)
        ORDER BY t."${counter.label}"`;
}

function updateSql(counter) {
  return `WITH actual AS (
            SELECT t.id, COALESCE(a.n, 0)::int AS n
              FROM "${counter.table}" t
              LEFT JOIN (${AGGREGATES[counter.aggregate]}) a ON a.fk = t.id
          )
          UPDATE "${counter.table}" t
             SET "${counter.column}" = actual.n
            FROM actual
           WHERE t.id = actual.id
             AND t."${counter.column}" IS DISTINCT FROM actual.n`;
}

/**
 * Recompute every exam counter, writing only rows that disagree.
 *
 * @param {{ query: (sql: string) => Promise<{ rows: any[] }> }} client
 *   A `pg` Pool/Client (or compatible stub).
 * @param {{ apply?: boolean, log?: (line: string) => void }} [options]
 * @returns {Promise<{ scopes: Array<{ key: string, table: string, column: string, rows: any[] }>, stale: number, updated: number }>}
 */
export async function reconcileExamCounters(client, options = {}) {
  const { apply = false, log = console.log } = options;
  const scopes = [];
  let stale = 0;
  let updated = 0;

  for (const counter of EXAM_COUNTERS) {
    const { rows } = await client.query(selectSql(counter));
    scopes.push({ ...counter, rows });
    stale += rows.length;
    if (rows.length === 0) continue;

    log(`${counter.table}.${counter.column}: ${rows.length} stale`);
    for (const row of rows.slice(0, 20)) {
      log(`  ${row.label}: ${row.stored} → ${row.actual}`);
    }
    if (rows.length > 20) log(`  … ${rows.length - 20} more`);

    if (apply) {
      await client.query(updateSql(counter));
      updated += rows.length;
    }
  }

  log(
    stale === 0
      ? "Exam counters are in sync."
      : `${stale} counter row(s) ${apply ? `updated (${updated})` : "would change"}.${apply ? "" : " Dry run."}`,
  );

  return { scopes, stale, updated };
}
