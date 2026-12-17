-- Add UNANSWERED status for scholar-posted questions seeking community answers
ALTER TYPE "QuestionAnswerStatus" ADD VALUE IF NOT EXISTS 'UNANSWERED';

-- Fast Question Bank & CBT Mock exclusion scans
CREATE INDEX "ExamQuestion_isDeleted_answerStatus_createdAt_idx"
  ON "ExamQuestion"("isDeleted", "answerStatus", "createdAt" DESC);

CREATE INDEX "ExamQuestion_isDeleted_totalAnswers_createdAt_idx"
  ON "ExamQuestion"("isDeleted", "totalAnswers", "createdAt" DESC);
