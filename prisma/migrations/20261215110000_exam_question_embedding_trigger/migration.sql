-- The enum value is committed by the preceding migration before this trigger
-- references it. PostgreSQL otherwise rejects use of a newly-added enum value
-- inside the same transaction.

CREATE OR REPLACE FUNCTION "public"."enqueue_exam_question_embedding_job"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_text TEXT;
BEGIN
  v_text := concat_ws(' ', NEW."stem", NEW."topic", NEW."explanation", NEW."options"::text);

  IF NEW."isDeleted" OR v_text IS NULL OR btrim(v_text) = '' THEN
    NEW."embedding" := NULL;
    DELETE FROM "public"."EmbeddingJob"
    WHERE "entityType" = 'EXAM_QUESTION' AND "entityId" = NEW."id";
    RETURN NEW;
  END IF;

  INSERT INTO "public"."EmbeddingJob" AS job (
    "id", "entityType", "entityId", "createdAt", "updatedAt"
  )
  VALUES (gen_random_uuid()::text, 'EXAM_QUESTION', NEW."id", now(), now())
  ON CONFLICT ("entityType", "entityId") DO UPDATE SET
    "runAt" = now(),
    "attempts" = 0,
    "lastError" = NULL,
    "version" = job."version" + 1,
    "updatedAt" = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "ExamQuestion_embedding_enqueue_trg"
  ON "public"."ExamQuestion";

CREATE TRIGGER "ExamQuestion_embedding_enqueue_trg"
BEFORE INSERT OR UPDATE OF "stem", "topic", "explanation", "options", "isDeleted"
ON "public"."ExamQuestion"
FOR EACH ROW
EXECUTE FUNCTION "public"."enqueue_exam_question_embedding_job"();
