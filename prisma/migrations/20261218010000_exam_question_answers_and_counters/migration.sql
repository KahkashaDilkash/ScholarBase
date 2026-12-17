-- Drop unused admin QuestionCorrection queue in favor of community answers
DROP TABLE IF EXISTS "QuestionCorrection";
DROP TYPE IF EXISTS "CorrectionField";
DROP TYPE IF EXISTS "CorrectionStatus";

-- Materialized counters for zero-compute reads on subjects, units, papers, questions, and users
ALTER TABLE "ExamSubject"
  ADD COLUMN "questionCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "paperCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ExamSyllabusUnit"
  ADD COLUMN "questionCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ExamPaper"
  ADD COLUMN "questionCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ExamQuestion"
  ADD COLUMN "totalAnswers" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "User"
  ADD COLUMN "examQuestionAnswerCount" INTEGER NOT NULL DEFAULT 0;

-- Community Answers (1 active answer per scholar per question, votes + report, no comments/bookmarks)
CREATE TABLE "ExamQuestionAnswer" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "proposedOptionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "editedAt" TIMESTAMP(3),
  "isFrozen" BOOLEAN NOT NULL DEFAULT false,
  "hasActiveAppeal" BOOLEAN NOT NULL DEFAULT false,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "deletedByType" "DeletedByType",
  "deletedById" TEXT,
  "reportCount" INTEGER NOT NULL DEFAULT 0,
  "totalVotes" INTEGER NOT NULL DEFAULT 0,
  "trendingScore" DOUBLE PRECISION NOT NULL DEFAULT 0,

  CONSTRAINT "ExamQuestionAnswer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExamQuestionAnswerVote" (
  "id" TEXT NOT NULL,
  "answerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "voteType" "VoteType" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ExamQuestionAnswerVote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExamQuestionAnswer_author_question_active_key"
  ON "ExamQuestionAnswer"("authorId", "questionId")
  WHERE "isDeleted" = false;

CREATE INDEX "ExamQuestionAnswer_questionId_isDeleted_totalVotes_createdAt_idx"
  ON "ExamQuestionAnswer"("questionId", "isDeleted", "totalVotes" DESC, "createdAt" ASC);

CREATE INDEX "ExamQuestionAnswer_questionId_authorId_idx"
  ON "ExamQuestionAnswer"("questionId", "authorId");

CREATE INDEX "ExamQuestionAnswer_authorId_createdAt_idx"
  ON "ExamQuestionAnswer"("authorId", "createdAt" DESC);

CREATE UNIQUE INDEX "ExamQuestionAnswerVote_answerId_userId_key"
  ON "ExamQuestionAnswerVote"("answerId", "userId");

ALTER TABLE "ExamQuestionAnswer"
  ADD CONSTRAINT "ExamQuestionAnswer_questionId_fkey"
  FOREIGN KEY ("questionId") REFERENCES "ExamQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExamQuestionAnswer"
  ADD CONSTRAINT "ExamQuestionAnswer_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExamQuestionAnswerVote"
  ADD CONSTRAINT "ExamQuestionAnswerVote_answerId_fkey"
  FOREIGN KEY ("answerId") REFERENCES "ExamQuestionAnswer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExamQuestionAnswerVote"
  ADD CONSTRAINT "ExamQuestionAnswerVote_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill materialized question/paper counters for existing imported PYQs
UPDATE "ExamSubject" s
SET
  "questionCount" = COALESCE((
    SELECT COUNT(*) FROM "ExamQuestion" q WHERE q."subjectId" = s."id" AND q."isDeleted" = false
  ), 0),
  "paperCount" = COALESCE((
    SELECT COUNT(*) FROM "ExamPaper" p WHERE p."subjectId" = s."id" AND p."isPublished" = true
  ), 0);

UPDATE "ExamSyllabusUnit" u
SET "questionCount" = COALESCE((
  SELECT COUNT(*) FROM "ExamQuestion" q WHERE q."unitId" = u."id" AND q."isDeleted" = false
), 0);

UPDATE "ExamPaper" p
SET "questionCount" = COALESCE((
  SELECT COUNT(*) FROM "ExamQuestion" q WHERE q."paperId" = p."id" AND q."isDeleted" = false
), 0);
