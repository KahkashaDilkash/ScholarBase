#!/usr/bin/env node
/**
 * Directly fix assertion-reason corrupted questions in the production database.
 *
 * Reads all production ExamQuestion rows where stem === "Assertion" and option 1
 * contains "Reason (R)", parses option 1 to extract Assertion + Reason text,
 * and updates the stem + options directly in the DB.
 *
 * Requires DATABASE_URL to point at the production DB via SSH tunnel.
 */

import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

function cleanGarbage(text) {
  return text
    .replace(/\s*www\.examrace\.com\s*/g, " ")
    .replace(/\s*Paper-III\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strip leading option-number prefix from option text so the UI's own
 * option label badge (1, 2, 3, 4) is not duplicated:
 *  "(1) text" → "text"
 *  "1. text" → "text"
 *  "2) text" → "text"
 */
function stripOptionNumberPrefix(text) {
  return text.replace(/^(?:\(\s*\d{1,2}\s*\)|\d{1,2}\s*[.)])\s+/, "").trim();
}

function splitAssertionReason(opt1Text) {
  let t = opt1Text.trim();
  if (t.startsWith(": ")) t = t.slice(2);

  const reasonMarker = "Reason (R) :";
  const idx = t.indexOf(reasonMarker);
  if (idx === -1) return null;

  const assertion = t.slice(0, idx).trim();
  let rest = t.slice(idx + reasonMarker.length).trim();

  const cutMarkers = [
    "In the context of the two statements",
    "In the context of",
    "Codes :",
    "which one of the following is correct",
    "which one of the following",
  ];
  let cutAt = rest.length;
  for (const m of cutMarkers) {
    const j = rest.indexOf(m);
    if (j !== -1 && j < cutAt) cutAt = j;
  }
  const reason = rest.slice(0, cutAt).trim();

  return { assertion, reason };
}

function determineOption1Text(options) {
  const opt2 = (options[1] && options[1].text) || "";
  const lower = opt2.toLowerCase();

  if (lower.includes("assertion (a) is correct")) {
    return "Assertion (A) is correct and Reason (R) is correct and (R) is the correct explanation of (A).";
  }
  if (lower.includes("true")) {
    return "Both (A) and (R) are true and (R) is the correct explanation of (A).";
  }
  return "Both (A) and (R) are correct and (R) is the correct explanation of (A).";
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  // Find all non-deleted questions where stem is exactly "Assertion"
  const corrupted = await prisma.examQuestion.findMany({
    where: {
      isDeleted: false,
      stem: "Assertion",
    },
    select: { id: true, slug: true, questionNumber: true, stem: true, options: true, answerStatus: true },
    orderBy: [{ paperId: "asc" }, { questionNumber: "asc" }],
  });

  console.log(`Found ${corrupted.length} questions with stem "Assertion" in production.`);

  let fixed = 0;
  let skipped = 0;
  let unparseable = 0;

  for (const q of corrupted) {
    const opts = q.options ?? [];
    const opt1 = opts[0];
    if (!opt1 || !String(opt1.text || "").includes("Reason (R)")) {
      skipped += 1;
      continue;
    }

    const parsed = splitAssertionReason(opt1.text);
    if (!parsed) {
      unparseable += 1;
      console.log(`  UNPARSEABLE: ${q.slug} (Q${q.questionNumber})`);
      continue;
    }

    const { assertion, reason } = parsed;
    const newStem = `Assertion: ${assertion}\nReason: ${reason}`;
    const newOptions = [
      { id: "1", label: "1", text: determineOption1Text(opts), imageUrl: null, externalOptionId: null },
      ...opts.slice(1).map((o, i) => ({
        id: String(i + 2),
        label: String(i + 2),
        text: stripOptionNumberPrefix(cleanGarbage(String(o.text || ""))),
        imageUrl: null,
        externalOptionId: null,
      })),
    ];

    await prisma.examQuestion.update({
      where: { id: q.id },
      data: {
        stem: newStem,
        options: newOptions,
      },
    });
    fixed += 1;
    console.log(`  FIXED: ${q.slug} (Q${q.questionNumber})`);
  }

  // General pass: strip leading option-number prefixes from ALL options of
  // ALL questions so the UI's own label badge is never duplicated.
  const allQuestions = await prisma.examQuestion.findMany({
    where: { isDeleted: false },
    select: { id: true, slug: true, options: true },
  });
  let stripped = 0;
  for (const q of allQuestions) {
    const opts = q.options ?? [];
    let changed = false;
    const newOpts = opts.map((o) => {
      const cleaned = stripOptionNumberPrefix(String(o.text || ""));
      if (cleaned !== String(o.text || "")) changed = true;
      return { ...o, text: cleaned };
    });
    if (changed) {
      await prisma.examQuestion.update({
        where: { id: q.id },
        data: { options: newOpts },
      });
      stripped += 1;
    }
  }
  if (stripped > 0) {
    console.log(`  Stripped option-number prefixes from ${stripped} question(s).`);
  }

  await prisma.$disconnect();
  await pool.end();

  console.log(
    `\n==============================\nFixed: ${fixed} | Skipped (already fixed): ${skipped} | Unparseable: ${unparseable} | Total: ${corrupted.length}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
