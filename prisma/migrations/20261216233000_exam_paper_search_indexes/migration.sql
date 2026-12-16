-- CBT Mocks paper search filters published papers by title, session, shift,
-- subject name, and year. Every branch of the Prisma `OR` needs an index or
-- PostgreSQL cannot build a BitmapOr and falls back to a sequential scan of
-- ExamPaper. See docs/search-indexes.md.

CREATE INDEX IF NOT EXISTS "ExamPaper_title_trgm_idx"
  ON "public"."ExamPaper" USING gin ("title" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "ExamPaper_session_trgm_idx"
  ON "public"."ExamPaper" USING gin ("session" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "ExamPaper_shift_trgm_idx"
  ON "public"."ExamPaper" USING gin ("shift" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "ExamSubject_name_trgm_idx"
  ON "public"."ExamSubject" USING gin ("name" gin_trgm_ops);

-- Exact four-digit year search plus the paper list's default ordering.
CREATE INDEX IF NOT EXISTS "ExamPaper_isPublished_year_createdAt_id_idx"
  ON "public"."ExamPaper" ("isPublished", "year" DESC, "createdAt" DESC, "id" DESC);
