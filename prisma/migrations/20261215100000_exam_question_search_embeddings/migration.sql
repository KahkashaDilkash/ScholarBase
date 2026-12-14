-- Exam question metadata, indexed search, and asynchronous semantic vectors.
-- This migration is additive and does not backfill vectors; the normal
-- EmbeddingJob worker handles new rows and a separate backfill can be run after
-- deployment during a controlled window.

ALTER TYPE "public"."EmbeddingEntityType" ADD VALUE IF NOT EXISTS 'EXAM_QUESTION';

ALTER TABLE "public"."ExamPaper"
  ADD COLUMN IF NOT EXISTS "cycleKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "ExamPaper_cycleKey_key"
  ON "public"."ExamPaper" ("cycleKey");

ALTER TABLE "public"."ExamQuestion"
  ADD COLUMN IF NOT EXISTS "embedding" vector(384);

CREATE INDEX IF NOT EXISTS "ExamQuestion_topic_trgm_idx"
  ON "public"."ExamQuestion" USING gin ("topic" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "ExamQuestion_embedding_hnsw_idx"
  ON "public"."ExamQuestion" USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE "embedding" IS NOT NULL;

