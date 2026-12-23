-- GATE support: exam type, MSQ/NAT question types, and numeric answers.
ALTER TYPE "ExamType" ADD VALUE IF NOT EXISTS 'GATE';
ALTER TYPE "ExamQuestionType" ADD VALUE IF NOT EXISTS 'MULTIPLE_ANSWER';
ALTER TYPE "ExamQuestionType" ADD VALUE IF NOT EXISTS 'NUMERIC_ENTRY';

ALTER TABLE "ExamQuestion" ADD COLUMN IF NOT EXISTS "correctAnswerText" TEXT;
ALTER TABLE "ExamQuestion" ADD COLUMN IF NOT EXISTS "acceptedAnswers" JSONB;
