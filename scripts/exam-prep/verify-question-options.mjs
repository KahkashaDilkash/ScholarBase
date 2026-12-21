#!/usr/bin/env node
/**
 * Scan every published/non-deleted ExamQuestion row for option/stem
 * corruption and print a one-line report per corrupted question.
 *
 * Corruption patterns detected (the same guards enforced in
 * src/lib/exam-prep/validation.ts and scripts/exam-prep/import-pyq.mjs):
 *  - an option's text is absurdly long (a question stem dumped into an option),
 *  - the question stem (or a large leading chunk of it) appears inside an
 *    option's text (question merged into an option),
 *  - a single option contains 3+ numbered alternatives (all options merged
 *    into one option, e.g. option 4),
 *  - all options are identical (options collapsed into one).
 *
 * Usage:
 *   DATABASE_URL=... node scripts/exam-prep/verify-question-options.mjs [--fix-summary-only]
 *
 * This is read-only: it never writes to the database. It exists so every
 * existing question can be verified one by one after the guard is in place.
 */

import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";

const MAX_OPTION_TEXT = 400;

function stripOptionNumberPrefix(text) {
  return text.replace(/^(?:\(\s*\d{1,2}\s*\)|\d{1,2}\s*[.)])\s+/, "").trim();
}

function assertOptionsNotCorrupt(questionSlug, stem, options) {
  const cleanStem = (stem ?? "").replace(/\s+/g, " ").trim();
  const stemLead = cleanStem.slice(0, 70);
  const problems = [];

  // Count how many options contain 3+ numbered sequences. If ALL options are
  // numbered sequences, it is a legitimate SEQUENCE_ORDER question, not
  // corruption. Corruption is when ONE option absorbs all alternatives.
  const numberedFlags = options.map((opt) => {
    const clean = stripOptionNumberPrefix((opt.text ?? "").replace(/\s+/g, " ").trim());
    const numbered = clean.match(/(?:^|[.\s-])\d{1,2}\.\s+\S+/g);
    return numbered && numbered.length >= 3;
  });
  const numberedCount = numberedFlags.filter(Boolean).length;

  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const clean = stripOptionNumberPrefix((opt.text ?? "").replace(/\s+/g, " ").trim());
    if (clean.length > MAX_OPTION_TEXT) {
      problems.push(`option "${opt.label}" text too long (${clean.length} chars)`);
    }
    if (cleanStem.length >= 20 && clean.includes(cleanStem)) {
      problems.push(`option "${opt.label}" contains the full question stem`);
    }
    if (stemLead.length >= 40 && clean.includes(stemLead)) {
      problems.push(`option "${opt.label}" contains a large portion of the question stem`);
    }
    // Only flag "multiple merged options" when not all options are sequences.
    if (
      numberedFlags[i] &&
      numberedCount < options.length &&
      numberedCount <= Math.ceil(options.length / 2)
    ) {
      problems.push(`option "${opt.label}" appears to contain multiple merged options`);
    }
  }

  // Assertion-reason detector: stem is "Assertion" and option 1 contains "Reason (R)"
  if (
    cleanStem.toLowerCase() === "assertion" &&
    options.length >= 2 &&
    options[0].text.includes("Reason (R)")
  ) {
    problems.push("option 1 contains the full Assertion+Reason text that belongs in the stem");
  }

  if (options.length >= 3) {
    const normalized = options.map((o) =>
      stripOptionNumberPrefix((o.text ?? "").replace(/\s+/g, " ").trim().toLowerCase()),
    );
    if (new Set(normalized).size === 1 && normalized[0].length > 0) {
      problems.push("all options are identical — options may have been merged into one");
    }
  }

  return problems;
}

function normalizeOptions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx) => {
      if (!item || typeof item !== "object") return null;
      const obj = item;
      const label = String(obj.label ?? idx + 1).trim();
      const id = String(obj.id ?? obj.label ?? idx + 1).trim();
      const text = String(obj.text ?? "").trim();
      if (!id || !text) return null;
      return { id, label, text };
    })
    .filter((item) => item !== null);
}

async function main() {
  const fixSummaryOnly = process.argv.includes("--fix-summary-only");

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const questions = await prisma.examQuestion.findMany({
      where: { isDeleted: false },
      select: {
        id: true,
        slug: true,
        questionNumber: true,
        stem: true,
        options: true,
        answerStatus: true,
        reviewStatus: true,
        isIndexable: true,
        isFrozen: true,
        paper: { select: { id: true, slug: true, title: true } },
        subject: { select: { id: true, slug: true, name: true } },
      },
      orderBy: [{ paperId: "asc" }, { questionNumber: "asc" }, { createdAt: "asc" }],
    });

    let scanned = 0;
    let corrupted = 0;
    const rows = [];

    for (const q of questions) {
      scanned += 1;
      const options = normalizeOptions(q.options);
      const problems = assertOptionsNotCorrupt(q.slug, q.stem, options);
      if (problems.length > 0) {
        corrupted += 1;
        rows.push({
          slug: q.slug,
          number: q.questionNumber,
          paper: q.paper ? `${q.paper.title} (${q.paper.slug})` : null,
          subject: q.subject ? `${q.subject.name} (${q.subject.slug})` : null,
          reviewStatus: q.reviewStatus,
          isIndexable: q.isIndexable,
          isFrozen: q.isFrozen,
          optionCount: options.length,
          problems,
          stem: q.stem.slice(0, 120),
        });
      }
    }

    console.log(`Scanned ${scanned} non-deleted questions; ${corrupted} corrupted.`);
    if (corrupted === 0) {
      console.log("No option/stem corruption detected. All questions verified clean.");
      return;
    }

    console.log("\nCorrupted questions (one per row):");
    for (const r of rows) {
      console.log(
        `- ${r.slug} | Q${r.number ?? "?"} | ${r.paper ?? "no paper"} | ${r.subject ?? "no subject"} | review=${r.reviewStatus} indexable=${r.isIndexable} frozen=${r.isFrozen} options=${r.optionCount}`,
      );
      for (const p of r.problems) {
        console.log(`    • ${p}`);
      }
      console.log(`    stem: ${r.stem}`);
    }

    if (!fixSummaryOnly) {
      console.log(
        `\nReview each row above one by one, correct the source extracted.json or the DB row, then re-run this script until corrupted = 0.`,
      );
    }
    process.exit(corrupted > 0 ? 1 : 0);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
