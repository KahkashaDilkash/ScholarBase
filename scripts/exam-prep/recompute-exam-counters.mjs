#!/usr/bin/env node
/**
 * Repairs the materialized exam counters the Learning Zone reads after a
 * partial import or a missed increment:
 *   - ExamSubject.questionCount / paperCount
 *   - ExamSyllabusUnit.questionCount
 *   - ExamPaper.questionCount
 *
 * Dry-run by default: prints every mismatched row. Pass --apply to write.
 * Uses DIRECT_URL when present (one-off maintenance writes, not the runtime
 * pool). Only stale rows are updated and `updatedAt` is left alone.
 *
 * Usage:
 *   node scripts/exam-prep/recompute-exam-counters.mjs
 *   node scripts/exam-prep/recompute-exam-counters.mjs --apply
 */

import "dotenv/config";
import pg from "pg";
import { reconcileExamCounters } from "./exam-counters.mjs";

const apply = process.argv.slice(2).includes("--apply");
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DIRECT_URL or DATABASE_URL must be set.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString, max: 1 });

reconcileExamCounters(pool, { apply })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
