#!/usr/bin/env node
/**
 * Seeds the canonical UGC-NET Paper 1, Commerce (08), and Management (17)
 * syllabus units into PostgreSQL, and optionally imports an `extracted.json`
 * payload produced by `scripts/exam-prep/extract_pyq.py`.
 *
 * Automatically uploads cropped `.webp` visuals referenced by `imageRelPath`
 * to Supabase Storage (`content-images` bucket) when `SUPABASE_SERVICE_ROLE_KEY`
 * and `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL` are present (disable with `--no-upload`).
 *
 * Usage:
 *   node scripts/exam-prep/import-pyq.mjs --seed-syllabus
 *   node scripts/exam-prep/import-pyq.mjs --file out/paper/extracted.json [--publish]
 *   Add --allow-incomplete only when intentionally importing a partial QA draft.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import "dotenv/config";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { hasMarkdownTable, normalizeExamText } from "../../src/lib/exam-prep/exam-text.mjs";
import { reconcileExamCounters } from "./exam-counters.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TAXONOMY_PATH = path.join(__dirname, "syllabus_taxonomy.json");
const CONTENT_IMAGE_BUCKET = "content-images";

function createPrisma() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const adapter = new PrismaPg(pool);
  return { prisma: new PrismaClient({ adapter }), pool };
}

function createStorageClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false } });
}

function isIndexableQuestion(q, unitId) {
  if (!unitId) return false;
  if (!q.stem || q.stem.trim().length < 20) return false;
  if (!Array.isArray(q.options) || q.options.length < 2) return false;
  if (q.answerStatus !== "DROPPED" && (!q.correctOptionIds || q.correctOptionIds.length === 0)) {
    return false;
  }
  return Boolean(q.explanation && q.explanation.trim().length >= 80);
}

function words(text) {
  return new Set((text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2));
}

/** Reject source-site boilerplate that survived normalization. */
function assertCleanExamText(value, label) {
  if (!value) return;
  if (/quiz20\.in|Topic\s*[:\-–‐]\s*\S/i.test(value)) {
    throw new Error(
      `Unclean ${label}: source boilerplate (Topic header or quiz20 footer) remains after normalization`,
    );
  }
}

/** True when the stem is essentially the group passage repeated as the question. */
function duplicatesStimulus(stem, stimulus) {
  const stim = words(stimulus);
  if (stim.size < 40) return false;
  const stemWords = words(stem);
  let overlap = 0;
  for (const word of stim) if (stemWords.has(word)) overlap += 1;
  return overlap / stim.size >= 0.8;
}

function validatePaperPayload(payload) {
  const paper = payload.paper ?? {};
  if (!paper.year || !paper.session || !paper.shift || !paper.cycleKey) {
    throw new Error(
      "Paper metadata must include year, session, shift, and cycleKey before import.",
    );
  }

  const questions = Array.isArray(payload.questions) ? payload.questions : [];
  const numbers = questions
    .map((question) => question.questionNumber)
    .filter((number) => Number.isInteger(number));
  const duplicateNumbers = numbers.filter(
    (number, index) => numbers.indexOf(number) !== index,
  );
  if (duplicateNumbers.length > 0) {
    throw new Error(
      `Duplicate question numbers detected: ${[...new Set(duplicateNumbers)].join(", ")}.`,
    );
  }
}

async function resolveVisualUrl(storage, baseDir, paperSlug, authorId, item) {
  if (item.imageUrl) {
    // Hotlinking a third-party host breaks under our CSP and leaks the source.
    // Download the asset and pass imageRelPath so it is uploaded to our bucket.
    const storageBase =
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    if (!storageBase || !item.imageUrl.startsWith(storageBase)) {
      throw new Error(
        `External image URL is not allowed (${item.groupKey ?? item.slug ?? "visual"}): ${item.imageUrl}. ` +
          "Download it and use imageRelPath instead.",
      );
    }
    return item.imageUrl;
  }
  if (!item.imageRelPath) return null;

  const localPath = path.resolve(baseDir, item.imageRelPath);
  if (!fs.existsSync(localPath)) {
    console.warn(`Visual file missing on disk: ${localPath}`);
    return null;
  }
  if (!storage) {
    console.warn(`Skipping upload for ${item.imageRelPath} (SUPABASE_SERVICE_ROLE_KEY not configured).`);
    return null;
  }

  const fileName = path.basename(localPath);
  const storagePath = `users/${authorId}/published/exam-question-cover/${paperSlug}/${fileName}`;
  const buffer = fs.readFileSync(localPath);

  const { error } = await storage.storage
    .from(CONTENT_IMAGE_BUCKET)
    .upload(storagePath, buffer, { contentType: "image/webp", upsert: true });

  if (error) {
    throw new Error(`Failed uploading visual ${item.imageRelPath}: ${error.message}`);
  }

  const { data } = storage.storage.from(CONTENT_IMAGE_BUCKET).getPublicUrl(storagePath);
  return data.publicUrl;
}

async function seedSyllabus(prisma) {
  const taxonomy = JSON.parse(fs.readFileSync(TAXONOMY_PATH, "utf8"));
  for (const subj of taxonomy.subjects) {
    const subjectRow = await prisma.examSubject.upsert({
      where: { slug: subj.slug },
      update: {
        name: subj.name,
        code: subj.code,
        examType: subj.examType,
        paperKind: subj.paperKind,
      },
      create: {
        examType: subj.examType,
        paperKind: subj.paperKind,
        code: subj.code,
        name: subj.name,
        slug: subj.slug,
      },
    });

    for (const unit of subj.units) {
      await prisma.examSyllabusUnit.upsert({
        where: {
          subjectId_unitNumber: {
            subjectId: subjectRow.id,
            unitNumber: unit.unitNumber,
          },
        },
        update: {
          code: unit.code,
          title: unit.title,
          slug: unit.slug,
          topics: unit.topics,
        },
        create: {
          subjectId: subjectRow.id,
          unitNumber: unit.unitNumber,
          code: unit.code,
          title: unit.title,
          slug: unit.slug,
          topics: unit.topics,
        },
      });
    }
    console.log(`Seeded ${subj.slug} (${subj.units.length} units)`);
  }
}

async function resolveAuthorId(prisma, explicitAuthorId) {
  const configuredId = explicitAuthorId?.trim() || process.env.OPENALEX_IMPORT_AUTHOR_ID?.trim();
  const configuredEmail = process.env.OPENALEX_IMPORT_AUTHOR_EMAIL?.trim().toLowerCase();
  const user = configuredId
    ? await prisma.user.findUnique({ where: { id: configuredId }, select: { id: true } })
    : configuredEmail
      ? await prisma.user.findUnique({
          where: { email: configuredEmail },
          select: { id: true },
        })
      : null;

  if (!user) {
    const source = configuredId
      ? "OPENALEX_IMPORT_AUTHOR_ID"
      : configuredEmail
        ? `OPENALEX_IMPORT_AUTHOR_EMAIL (${configuredEmail})`
        : "OPENALEX_IMPORT_AUTHOR_ID or OPENALEX_IMPORT_AUTHOR_EMAIL";
    throw new Error(`No import author was found from ${source}.`);
  }
  return user.id;
}

/**
 * Find the existing group row a payload group should upsert into.
 *
 * A title alone is not an identity: papers often repeat a title ("Read the
 * following passage…") across several groups, and matching on it merged
 * unrelated groups (8 Paper 1 papers lost questions this way). Title matching
 * is therefore only used when the title is unique in this payload; otherwise
 * the 120-char stimulus prefix decides.
 */
export function findExistingGroup(existingGroups, group, stimulusText, titleCounts) {
  const prefix = (stimulusText ?? "").slice(0, 120);
  return existingGroups.find(
    (eg) =>
      eg.stimulusText.slice(0, 120) === prefix ||
      (group.title && (titleCounts.get(group.title) ?? 0) === 1 && eg.title === group.title),
  );
}

/**
 * Reject extracted question payloads where an extraction/import error merged
 * a question stem into an option, or collapsed all options into one option
 * (historically everything landing in option 4). A bad row must never reach
 * the database.
 */
function stripOptionNumberPrefix(text) {
  return text.replace(/^(?:\(\s*\d{1,2}\s*\)|\d{1,2}\s*[.)])\s+/, "").trim();
}

function assertOptionsNotCorrupt(questionSlug, stem, options) {
  const cleanStem = (stem ?? "").replace(/\s+/g, " ").trim();
  const stemLead = cleanStem.slice(0, 70);
  const MAX_OPTION_TEXT = 400;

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
      throw new Error(
        `Option "${opt.label}" text is too long to be an answer option: ${questionSlug}`,
      );
    }
    if (cleanStem.length >= 20 && clean.includes(cleanStem)) {
      throw new Error(
        `Option "${opt.label}" contains the full question stem: ${questionSlug}`,
      );
    }
    if (stemLead.length >= 40 && clean.includes(stemLead)) {
      throw new Error(
        `Option "${opt.label}" contains a large portion of the question stem: ${questionSlug}`,
      );
    }
    // Only flag "multiple merged options" when not all options are sequences.
    if (
      numberedFlags[i] &&
      numberedCount < options.length &&
      numberedCount <= Math.ceil(options.length / 2)
    ) {
      throw new Error(
        `Option "${opt.label}" appears to contain multiple merged options: ${questionSlug}`,
      );
    }
  }

  if (options.length >= 3) {
    const normalized = options.map((o) =>
      (o.text ?? "").replace(/\s+/g, " ").trim().toLowerCase(),
    );
    if (new Set(normalized).size === 1 && normalized[0].length > 0) {
      throw new Error(
        `All options are identical for ${questionSlug} — options may have been merged into one.`,
      );
    }
  }
}

async function importExtractedJson(prisma, filePath, authorId, publish, uploadAssets, allowIncomplete) {
  const baseDir = path.dirname(filePath);
  const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));
  validatePaperPayload(payload);
  const extraction = payload.extraction;
  if (extraction && extraction.complete !== true && !allowIncomplete) {
    const missing = Array.isArray(extraction.missingQuestionNumbers)
      ? extraction.missingQuestionNumbers.join(", ")
      : "unknown";
    throw new Error(
      `Refusing to import incomplete extraction: ${extraction.extracted ?? 0}/${extraction.expected ?? "?"} questions. ` +
        `Missing question numbers: ${missing}. Review the PDF output or pass --allow-incomplete intentionally.`,
    );
  }
  const paperMeta = payload.paper;
  const subject = await prisma.examSubject.findUnique({
    where: { slug: paperMeta.subjectSlug },
    include: { units: true },
  });
  if (!subject) {
    throw new Error(`Subject not seeded: ${paperMeta.subjectSlug}. Run with --seed-syllabus first.`);
  }
  const unitByCode = new Map(subject.units.map((u) => [u.code, u.id]));
  const storage = uploadAssets ? createStorageClient() : null;

  let paper;
  try {
    paper = await prisma.examPaper.upsert({
      where: { slug: paperMeta.slug },
      update: {
        title: paperMeta.title,
        year: paperMeta.year ?? null,
        session: paperMeta.session ?? null,
        shift: paperMeta.shift ?? null,
        cycleKey: paperMeta.cycleKey ?? null,
        totalMarks: (payload.questions ?? []).length * 2,
        isPublished: publish,
      },
      create: {
        slug: paperMeta.slug,
        title: paperMeta.title,
        examType: paperMeta.examType,
        paperKind: paperMeta.paperKind,
        subjectId: subject.id,
        year: paperMeta.year ?? null,
        session: paperMeta.session ?? null,
        shift: paperMeta.shift ?? null,
        cycleKey: paperMeta.cycleKey ?? null,
        durationMinutes: paperMeta.paperKind === "PAPER_1" ? 60 : 120,
        totalMarks: (payload.questions ?? []).length * 2,
        isPublished: publish,
      },
    });
  } catch (error) {
    // Unique constraint failed on cycleKey - update existing paper instead
    if (error.code === "P2002") {
      paper = await prisma.examPaper.update({
        where: { cycleKey: paperMeta.cycleKey ?? "" },
        data: {
          title: paperMeta.title,
          year: paperMeta.year ?? null,
          session: paperMeta.session ?? null,
          shift: paperMeta.shift ?? null,
          cycleKey: paperMeta.cycleKey ?? null,
          totalMarks: (payload.questions ?? []).length * 2,
          isPublished: publish,
        },
      });
    } else {
      throw error;
    }
  }

  // Upsert groups idempotently per paper to avoid duplicates on re-runs
  const existingGroups = await prisma.questionGroup.findMany({
    where: { paperId: paper.id },
    select: { id: true, title: true, stimulusText: true },
  });
  const groupIdByKey = new Map();
  const stimulusByKey = new Map();
  const titleCounts = new Map();
  for (const grp of payload.groups ?? []) {
    if (grp.title) titleCounts.set(grp.title, (titleCounts.get(grp.title) ?? 0) + 1);
  }
  for (const grp of payload.groups ?? []) {
    const grpImageUrl = await resolveVisualUrl(storage, baseDir, paper.slug, authorId, grp);
    const stimulusText = normalizeExamText(grp.stimulusText ?? "").replace(
      /^\s*\d+[.)]\s*/,
      "",
    );
    if (!grpImageUrl && stimulusText.trim().length < 50) {
      throw new Error(
        `Group stimulus too short after normalization: ${grp.groupKey}`,
      );
    }
    assertCleanExamText(stimulusText, `group stimulus ${grp.groupKey}`);
    stimulusByKey.set(grp.groupKey, stimulusText);
    const match = findExistingGroup(existingGroups, grp, stimulusText, titleCounts);
    if (match) {
      await prisma.questionGroup.update({
        where: { id: match.id },
        data: {
          title: grp.title ?? null,
          stimulusText,
          imageUrl: grpImageUrl,
          imageAlt: grp.visual?.alt ?? null,
        },
      });
      groupIdByKey.set(grp.groupKey, match.id);
    } else {
      const createdGroup = await prisma.questionGroup.create({
        data: {
          paperId: paper.id,
          title: grp.title ?? null,
          stimulusText,
          imageUrl: grpImageUrl,
          imageAlt: grp.visual?.alt ?? null,
        },
      });
      groupIdByKey.set(grp.groupKey, createdGroup.id);
    }
  }

  // The author counter must only grow for rows this run actually creates:
  // re-imports/redeploys upsert existing slugs and previously inflated
  // examQuestionCount beyond the real question count (850 stored vs 600 rows).
  const payloadSlugs = (payload.questions ?? []).map((q) => q.slug);
  const existingSlugs = new Set(
    payloadSlugs.length
      ? (
          await prisma.examQuestion.findMany({
            where: { slug: { in: payloadSlugs } },
            select: { slug: true },
          })
        ).map((row) => row.slug)
      : [],
  );

  let imported = 0;
  let created = 0;
  for (const q of payload.questions ?? []) {
    const unitId = q.unitCode ? unitByCode.get(q.unitCode) ?? null : null;
    const options = (q.options ?? []).map((opt, idx) => ({
      id: String(opt.label ?? idx + 1),
      label: String(opt.label ?? idx + 1),
      text: normalizeExamText(opt.text ?? ""),
      externalOptionId: opt.externalOptionId ?? null,
    }));
    const stem = normalizeExamText(q.stem);
    const explanation = q.explanation
      ? normalizeExamText(q.explanation)
      : q.explanation;
    if (!stem.trim()) {
      throw new Error(`Empty stem after normalization: ${q.slug}`);
    }
    assertCleanExamText(stem, `stem ${q.slug}`);
    const groupStimulus = q.groupKey ? stimulusByKey.get(q.groupKey) : null;
    if (groupStimulus && duplicatesStimulus(stem, groupStimulus)) {
      throw new Error(
        `Question stem duplicates its group stimulus: ${q.slug}`,
      );
    }
    if (options.some((opt) => !String(opt.text).trim())) {
      throw new Error(`Empty option text after normalization: ${q.slug}`);
    }
    assertOptionsNotCorrupt(q.slug, stem, options);
    if (q.questionType === "MATCH_THE_FOLLOWING" && !hasMarkdownTable(stem)) {
      console.warn(`Match list without a table after normalization: ${q.slug}`);
    }
    // AI-suggested answers (NEEDS_REVIEW) stay out of the index until a human
    // or an official key confirms them.
    const indexable =
      publish &&
      q.reviewStatus !== "NEEDS_REVIEW" &&
      isIndexableQuestion({ ...q, stem, explanation }, unitId);
    const qImageUrl = await resolveVisualUrl(storage, baseDir, paper.slug, authorId, q);
    const questionGroupId = q.groupKey ? groupIdByKey.get(q.groupKey) ?? null : null;

    await prisma.examQuestion.upsert({
      where: { slug: q.slug },
      update: {
        stem,
        questionNumber: q.questionNumber ?? null,
        externalQuestionId: q.externalQuestionId ?? null,
        questionType: q.questionType ?? "SINGLE_CHOICE",
        paperId: paper.id,
        imageUrl: qImageUrl,
        imageAlt: q.visual?.alt ?? null,
        questionGroupId,
        options,
        correctOptionIds: q.correctOptionIds ?? [],
        answerStatus: q.answerStatus ?? "SINGLE",
        explanation: explanation ?? null,
        marks: q.marks ?? 2,
        negativeMarks: q.negativeMarks ?? 0,
        reviewStatus:
          q.reviewStatus ?? (q.explanation ? "VERIFIED" : "AUTO_EXTRACTED"),
        sourceNotes: q.sourceNotes ?? null,
        unitId,
        topic: q.topic ?? null,
        isIndexable: indexable,
      },
      create: {
        slug: q.slug,
        isIndexable: indexable,
        reviewStatus:
          q.reviewStatus ?? (q.explanation ? "VERIFIED" : "AUTO_EXTRACTED"),
        examType: paperMeta.examType,
        paperKind: paperMeta.paperKind,
        subjectId: subject.id,
        unitId,
        paperId: paper.id,
        questionGroupId,
        questionNumber: q.questionNumber ?? null,
        externalQuestionId: q.externalQuestionId ?? null,
        topic: q.topic ?? null,
        questionType: q.questionType ?? "SINGLE_CHOICE",
        stem,
        imageUrl: qImageUrl,
        imageAlt: q.visual?.alt ?? null,
        options,
        correctOptionIds: q.correctOptionIds ?? [],
        answerStatus: q.answerStatus ?? "SINGLE",
        explanation,
        marks: q.marks ?? 2,
        negativeMarks: q.negativeMarks ?? 0,
        sourceNotes: q.sourceNotes ?? null,
        authorId,
      },
    });
    imported += 1;
    if (!existingSlugs.has(q.slug)) created += 1;
  }

  // Increment the author's examQuestionCount only for newly created questions
  if (created > 0) {
    await prisma.user.update({
      where: { id: authorId },
      data: { examQuestionCount: { increment: created } },
    });
  }

  console.log(`Imported ${imported} questions into paper "${paper.title}" (published=${publish}).`);
}

async function main() {
  const args = process.argv.slice(2);
  const seedFlag = args.includes("--seed-syllabus");
  const publishFlag = args.includes("--publish");
  const noUploadFlag = args.includes("--no-upload");
  const allowIncompleteFlag = args.includes("--allow-incomplete");
  const fileIdx = args.indexOf("--file");
  const authorIdx = args.indexOf("--author-id");
  const filePath = fileIdx >= 0 ? args[fileIdx + 1] : null;
  const authorId = authorIdx >= 0 ? args[authorIdx + 1] : null;

  if (!seedFlag && !filePath) {
    console.error("Specify --seed-syllabus and/or --file <extracted.json>.");
    process.exit(1);
  }

  const { prisma, pool } = createPrisma();
  try {
    if (seedFlag) {
      await seedSyllabus(prisma);
    }
    if (filePath) {
      const resolvedAuthorId = await resolveAuthorId(prisma, authorId);
      try {
        await importExtractedJson(
          prisma,
          path.resolve(filePath),
          resolvedAuthorId,
          publishFlag,
          !noUploadFlag,
          allowIncompleteFlag,
        );
      } finally {
        // Counters are derived data. Recompute them from the rows themselves
        // even when an import aborts partway, so a partial run cannot leave the
        // Learning Zone showing a stale total. A failure here must not mask
        // the import error.
        try {
          await reconcileExamCounters(pool, { apply: true, log: () => {} });
        } catch (counterError) {
          console.error(`Counter reconciliation failed: ${counterError.message}`);
        }
      }
    }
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
