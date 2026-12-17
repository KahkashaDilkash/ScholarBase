ALTER TYPE "EmploymentType" ADD VALUE IF NOT EXISTS 'TENURE_TRACK';

ALTER TABLE "ResearchGrant"
ADD COLUMN IF NOT EXISTS "isRolling" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ResearchGrant"
SET "isRolling" = true
WHERE "deadline" IS NULL
  AND LOWER(TRIM(COALESCE("deadlineLabel", ''))) = 'rolling';

