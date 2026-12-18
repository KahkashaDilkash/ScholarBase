#!/usr/bin/env node
/**
 * Backfills flat exam text:
 * - "Match List I with List II" stems (and their explanations / shared group
 *   stimuli) into two-column Markdown tables.
 * - Inline Assertion (A) / Reason (R) labels into separate paragraphs.
 *
 * Dry-run by default: prints what would change and which rows could not be
 * parsed. Pass --apply to write. Uses DIRECT_URL when present (one-off
 * maintenance writes, not the runtime pool) and raw SQL so `updatedAt` and
 * feed ordering are not bumped by a display-only repair.
 *
 * Usage:
 *   node scripts/exam-prep/normalize-exam-text.mjs
 *   node scripts/exam-prep/normalize-exam-text.mjs --apply
 *   node scripts/exam-prep/normalize-exam-text.mjs --slug <substring> --show 20
 */

import "dotenv/config";
import pg from "pg";
import { hasMarkdownTable, normalizeExamText } from "../../src/lib/exam-prep/exam-text.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const slugIdx = args.indexOf("--slug");
const slugFilter = slugIdx >= 0 ? args[slugIdx + 1] : null;
const limitIdx = args.indexOf("--limit");
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : null;
const showIdx = args.indexOf("--show");
const show = showIdx >= 0 ? Number(args[showIdx + 1]) : 10;

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DIRECT_URL or DATABASE_URL must be set.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString, max: 1 });

function preview(value, max = 400) {
  const oneLine = value
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, " ⏎ ")
    .trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

async function main() {
  const params = [];
  let where = `"questionType" IN ('MATCH_THE_FOLLOWING', 'ASSERTION_REASON')`;
  if (slugFilter) {
    params.push(`%${slugFilter}%`);
    where += ` AND slug ILIKE $${params.length}`;
  }
  const limitClause = Number.isFinite(limit) && limit > 0 ? ` LIMIT ${Math.floor(limit)}` : "";

  const { rows: questions } = await pool.query(
    `SELECT id, slug, "questionType", stem, explanation
       FROM "ExamQuestion"
      WHERE ${where}
      ORDER BY slug${limitClause}`,
    params,
  );

  const groupParams = [];
  let groupWhere = "";
  if (slugFilter) {
    groupParams.push(`%${slugFilter}%`);
    groupWhere = ` AND q.slug ILIKE $${groupParams.length}`;
  }
  const { rows: groups } = await pool.query(
    `SELECT DISTINCT g.id, g."stimulusText"
       FROM "QuestionGroup" g
       JOIN "ExamQuestion" q ON q."questionGroupId" = g.id
      WHERE q."questionType" IN ('MATCH_THE_FOLLOWING', 'ASSERTION_REASON')${groupWhere}`,
    groupParams,
  );

  const changes = [];
  const unparsed = { match: [], assertion: [] };
  for (const row of questions) {
    const stem = normalizeExamText(row.stem);
    const explanation = row.explanation
      ? normalizeExamText(row.explanation)
      : row.explanation;
    if (stem === row.stem && explanation === row.explanation) {
      if (row.questionType === "MATCH_THE_FOLLOWING" && !hasMarkdownTable(row.stem)) {
        unparsed.match.push(row.slug);
      }
      if (
        row.questionType === "ASSERTION_REASON" &&
        /Assertion\s*['"‘’]?\(?A\)?['"‘’]?\s*\**\s*:[^\n]*\bReasons?\s*['"‘’]?\(?R\)?['"‘’]?\s*\**\s*:/i.test(row.stem)
      ) {
        unparsed.assertion.push(row.slug);
      }
      continue;
    }
    changes.push({
      table: "ExamQuestion",
      id: row.id,
      slug: row.slug,
      fields: {
        ...(stem !== row.stem ? { stem: { before: row.stem, after: stem } } : {}),
        ...(explanation !== row.explanation
          ? { explanation: { before: row.explanation, after: explanation } }
          : {}),
      },
    });
  }

  for (const row of groups) {
    const stimulusText = normalizeExamText(row.stimulusText);
    if (stimulusText === row.stimulusText) continue;
    changes.push({
      table: "QuestionGroup",
      id: row.id,
      slug: row.id,
      fields: { stimulusText: { before: row.stimulusText, after: stimulusText } },
    });
  }

  console.log(
    `${changes.length} row(s) would change; ${unparsed.match.length} match question(s) without a table; ${unparsed.assertion.length} assertion question(s) still inline.${apply ? "" : " Dry run."}`,
  );
  for (const change of changes.slice(0, show)) {
    console.log(`\n${change.table} ${change.slug}`);
    for (const [field, diff] of Object.entries(change.fields)) {
      console.log(`  ${field} before: ${preview(diff.before ?? "")}`);
      console.log(`  ${field} after:  ${preview(diff.after ?? "")}`);
    }
  }
  if (changes.length > show) {
    console.log(`\n… ${changes.length - show} more change(s) not shown (raise --show).`);
  }
  const unparsedAll = [
    ...unparsed.match.map((slug) => `[match] ${slug}`),
    ...unparsed.assertion.map((slug) => `[assertion] ${slug}`),
  ];
  if (unparsedAll.length > 0) {
    console.log(`\nUnparsed:\n${unparsedAll.slice(0, 50).join("\n")}`);
    if (unparsedAll.length > 50) console.log(`… ${unparsedAll.length - 50} more.`);
  }

  if (!apply || changes.length === 0) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const change of changes) {
      if (change.table === "ExamQuestion") {
        const sets = [];
        const values = [];
        for (const [field, diff] of Object.entries(change.fields)) {
          values.push(diff.after);
          sets.push(`"${field}" = $${values.length}`);
        }
        values.push(change.id);
        await client.query(
          `UPDATE "ExamQuestion" SET ${sets.join(", ")} WHERE id = $${values.length}`,
          values,
        );
      } else {
        await client.query(
          `UPDATE "QuestionGroup" SET "stimulusText" = $1 WHERE id = $2`,
          [change.fields.stimulusText.after, change.id],
        );
      }
    }
    await client.query("COMMIT");
    console.log(`\nApplied ${changes.length} row(s).`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
