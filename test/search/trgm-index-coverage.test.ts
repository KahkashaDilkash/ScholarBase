import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { ContentListArgs } from "@/lib/tri-split/content";
import {
  CONTENT_LIST_CONFIGS,
  CONTENT_LIST_KEYS,
  type ContentListKey,
} from "@/lib/tri-split/modules/registry";
import { ENTITY_CONFIG } from "@/lib/transactions";

/**
 * Locks the SQL inventory to the application's declarative search config.
 *
 * The list search is one Prisma `OR`; PostgreSQL only builds a BitmapOr when
 * every branch is indexable. Adding a `searchFields` entry without a matching
 * `..._trgm_idx` therefore silently downgrades that whole module to a
 * sequential scan. This test turns that into a failing unit test instead of a
 * production surprise.
 */
const MIGRATION_PATH = join(
  process.cwd(),
  "prisma/migrations/20261031120000_search_trgm_indexes/migration.sql",
);
const MIGRATION = (
  readFileSync(MIGRATION_PATH, "utf8") +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261110180000_rename_research_events_to_call_for_papers/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261111150000_rename_phd_admissions_to_admissions/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261111160000_rename_job_vacancies_to_academic_positions/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261114130000_supervisor_institution_trgm_indexes/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261116120000_admission_optional_fields/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261116140000_course_fields/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261119120000_result_kind/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261205185000_journal_print_electronic_issns/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261210140000_journal_filter_and_subject_search_indexes/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261210160000_exams_module_and_post_types/migration.sql",
    ),
    "utf8",
  ) +
  readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261212183000_learning_zone_exam_prep/migration.sql",
    ),
    "utf8",
  )
  + readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261215100000_exam_question_search_embeddings/migration.sql",
    ),
    "utf8",
  )
  + readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261215110000_exam_question_embedding_trigger/migration.sql",
    ),
    "utf8",
  )
  + readFileSync(
    join(
      process.cwd(),
      "prisma/migrations/20261216233000_exam_paper_search_indexes/migration.sql",
    ),
    "utf8",
  )
)
  // Results became ExamsAndResults, and then Exam. Normalise the legacy
  // index names so the assertions check the indexes that exist today.
  .replaceAll("ExamsAndResults_", "Exam_")
  .replaceAll("Result_", "Exam_");

function hasIndex(name: string): boolean {
  return new RegExp(`CREATE INDEX IF NOT EXISTS "${name}"`).test(MIGRATION);
}

type SearchField = { field: string; relation?: string };

type DirectoryVariant = {
  rowTable: string;
  searchFields?: readonly SearchField[];
};

type RegistryEntry = ContentListArgs & {
  variants?: readonly DirectoryVariant[];
};

function searchTargets(key: ContentListKey): {
  table: string;
  fields: readonly SearchField[];
}[] {
  const config = CONTENT_LIST_CONFIGS[key] as unknown as RegistryEntry;

  // The scholar directory is the one list keyed by orderings rather than a
  // single module; both variants declare the same User fields.
  if (config.variants) {
    return config.variants.map((variant) => ({
      table: variant.rowTable,
      fields: variant.searchFields ?? [],
    }));
  }

  const model = ENTITY_CONFIG[config.module].model;
  return [
    {
      table: model.charAt(0).toUpperCase() + model.slice(1),
      fields: config.searchFields ?? [],
    },
  ];
}

describe("trigram search index coverage", () => {
  it("creates pg_trgm", () => {
    expect(MIGRATION).toMatch(/CREATE EXTENSION IF NOT EXISTS pg_trgm/);
  });

  it("indexes every declared list search field", () => {
    for (const key of CONTENT_LIST_KEYS) {
      for (const { table, fields } of searchTargets(key)) {
        for (const { field, relation } of fields) {
          // Author fields live on User, not on the content table.
          const indexTable = relation === "author" ? "User" : table;
          const indexName = `${indexTable}_${field}_trgm_idx`;
          expect(hasIndex(indexName), `${key} -> ${indexName}`).toBe(true);
        }
      }
    }
  });

  it("indexes the CBT paper search fields", () => {
    const paperIndexes = [
      "ExamPaper_title_trgm_idx",
      "ExamPaper_session_trgm_idx",
      "ExamPaper_shift_trgm_idx",
      "ExamSubject_name_trgm_idx",
      "ExamPaper_isPublished_year_createdAt_id_idx",
    ];

    for (const indexName of paperIndexes) {
      expect(hasIndex(indexName), indexName).toBe(true);
    }
  });

  it("indexes both picker search paths, including prefix and full-text", () => {
    const pickerIndexes = [
      "User_name_trgm_idx",
      "User_handle_trgm_idx",
      "User_bio_trgm_idx",
      "User_search_text_gin_idx",
      "User_handle_lower_prefix_idx",
      "Journal_title_trgm_idx",
      "Journal_publisher_trgm_idx",
      "Journal_about_trgm_idx",
      "Journal_issn_trgm_idx",
      "Journal_printIssn_trgm_idx",
      "Journal_electronicIssn_trgm_idx",
      "Journal_search_text_gin_idx",
      "Journal_issn_lower_prefix_idx",
    ];

    for (const indexName of pickerIndexes) {
      expect(hasIndex(indexName), indexName).toBe(true);
    }
  });
});
