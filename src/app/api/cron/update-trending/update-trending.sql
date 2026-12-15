-- update_trending_scores()
--
-- Materialises "trendingScore" for every module that ranks by it. Scheduled by
-- pg_cron as job "update-trending-scores" (0 2 * * *). Not a Next.js route.
--
-- Apply as the function's owner, supabase_admin:
--
--   ssh -i ~/.ssh/scholarbase_oracle ubuntu@<host> \
--     'sudo docker exec -i supabase-db-wymwfhtdtx1numd0ulns7fx8 \
--        psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -f -' \
--     < src/app/api/cron/update-trending/update-trending.sql
--
-- or paste it into the Supabase SQL editor.
--
-- Two rules keep this cheap on a large catalog:
--
--   1. Never write a row whose score is already correct. The OpenAlex import
--      touches every journal, so the whole 185k-row catalog sits inside the
--      90-day "updatedAt" window forever, and a Journal update also maintains
--      Journal_embedding_hnsw_idx (386 MB) plus four GIN trigram indexes. Before
--      the guard, the nightly run rewrote all 185k rows for 823 s to store 0 in
--      rows that already held 0.
--   2. When a row loses its engagement, zero it explicitly. That is what makes
--      rule 1 safe: a row skipped by the guard is byte-for-byte unchanged, so
--      the only way it can be wrong is a stale non-zero score, and rule 2 clears
--      it in an index-only pass over the scored rows.
--
-- Behaviour is otherwise identical to the previous definition.

CREATE OR REPLACE FUNCTION public.update_trending_scores()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  tbl text;
  gravity constant numeric := 1.8;
  failed_tables text[] := '{}';

  -- 1. Ephemeral content tables (7-day cutoff)
  target_tables text[] := ARRAY[
    'Article',
    'SocialPost',
    'HelpPost',
    'Contribution',
    'ResearchTool',
    'ResearchGrant',
    'Course',
    'Exam',
    'ExamQuestion',
    'CallForPaper',
    'Admission',
    'AcademicPosition',
    'Recommendation',
    'JournalReview'
  ];
BEGIN

  -- =========================================================================
  -- 1. STANDARD CONTENT (7-Day Rolling Window)
  -- =========================================================================
  FOREACH tbl IN ARRAY target_tables
  LOOP
    BEGIN
      -- Step A: reset stale items (> 7 days old) so old scores don't freeze at the top
      EXECUTE format('
        UPDATE %I
        SET "trendingScore" = 0
        WHERE "trendingScore" <> 0
          AND ("createdAt" < NOW() - INTERVAL ''7 days'' OR "isDeleted" = true OR "isFrozen" = true);
      ', tbl);

      -- Step B: calculate trending for active items in the last 7 days.
      -- No votes, comments or bookmarks means the numerator is 0, so those rows
      -- are excluded instead of being rewritten to the 0 they already hold.
      EXECUTE format('
        UPDATE %I
        SET "trendingScore" = (
          COALESCE("totalVotes", 0) +
          (COALESCE("totalComments", 0) * 1.5) +
          (COALESCE("totalBookmarks", 0) * 1.2)
        ) / POW(EXTRACT(EPOCH FROM (NOW() - "createdAt")) / 3600.0 + 2.0, %s)
        WHERE "createdAt" >= NOW() - INTERVAL ''7 days''
          AND "isDeleted" = false
          AND "isFrozen" = false
          AND (COALESCE("totalVotes", 0) <> 0
            OR COALESCE("totalComments", 0) <> 0
            OR COALESCE("totalBookmarks", 0) <> 0);
      ', tbl, gravity);

      -- Step C: engagement that fell back to zero must not leave a stale score.
      EXECUTE format('
        UPDATE %I
        SET "trendingScore" = 0
        WHERE "trendingScore" <> 0
          AND COALESCE("totalVotes", 0) = 0
          AND COALESCE("totalComments", 0) = 0
          AND COALESCE("totalBookmarks", 0) = 0;
      ', tbl);

    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Failed to update trending score for table %: %', tbl, SQLERRM;
      failed_tables := array_append(failed_tables, tbl);
    END;
  END LOOP;

  -- =========================================================================
  -- 2. RESEARCH SURVEYS (Includes totalResponses)
  -- =========================================================================
  BEGIN
    UPDATE "ResearchSurvey"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND ("createdAt" < NOW() - INTERVAL '14 days' OR "isDeleted" = true OR "isFrozen" = true);

    UPDATE "ResearchSurvey"
    SET "trendingScore" = (
      COALESCE("totalVotes", 0) +
      (COALESCE("totalComments", 0) * 1.5) +
      (COALESCE("totalBookmarks", 0) * 1.2) +
      (COALESCE("totalResponses", 0) * 2.0)
    ) / POW(EXTRACT(EPOCH FROM (NOW() - "createdAt")) / 3600.0 + 2.0, gravity)
    WHERE "createdAt" >= NOW() - INTERVAL '14 days'
      AND "isDeleted" = false
      AND "isFrozen" = false
      AND (COALESCE("totalVotes", 0) <> 0
        OR COALESCE("totalComments", 0) <> 0
        OR COALESCE("totalBookmarks", 0) <> 0
        OR COALESCE("totalResponses", 0) <> 0);

    UPDATE "ResearchSurvey"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND COALESCE("totalVotes", 0) = 0
      AND COALESCE("totalComments", 0) = 0
      AND COALESCE("totalBookmarks", 0) = 0
      AND COALESCE("totalResponses", 0) = 0;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Failed to update ResearchSurvey trending: %', SQLERRM;
    failed_tables := array_append(failed_tables, 'ResearchSurvey');
  END;

  -- =========================================================================
  -- 3. JOURNALS (Catalog Entity: 90-Day Window with Reviews & Rating)
  -- =========================================================================
  BEGIN
    UPDATE "Journal"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND ("updatedAt" < NOW() - INTERVAL '90 days' OR "isDeleted" = true OR "isFrozen" = true);

    UPDATE "Journal"
    SET "trendingScore" = (
      COALESCE("totalVotes", 0) +
      (COALESCE("totalComments", 0) * 1.5) +
      (COALESCE("totalBookmarks", 0) * 1.2) +
      -- Mirrors supervisor: (avg rating * review count * 5.0) -> ratingSum * 5.0
      (COALESCE("ratingSum"::float / NULLIF("reviewCount", 0), 0) * COALESCE("reviewCount", 0) * 5.0)
    ) / POW(EXTRACT(EPOCH FROM (NOW() - "updatedAt")) / 3600.0 + 2.0, gravity)
    WHERE "isDeleted" = false
      AND "isFrozen" = false
      AND "updatedAt" >= NOW() - INTERVAL '90 days'
      -- This is the guard that matters: the imported catalog is inside the
      -- window but has no engagement, so all 185k rows compute to exactly 0.
      AND (COALESCE("totalVotes", 0) <> 0
        OR COALESCE("totalComments", 0) <> 0
        OR COALESCE("totalBookmarks", 0) <> 0
        OR COALESCE("reviewCount", 0) <> 0);

    UPDATE "Journal"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND COALESCE("totalVotes", 0) = 0
      AND COALESCE("totalComments", 0) = 0
      AND COALESCE("totalBookmarks", 0) = 0
      AND COALESCE("reviewCount", 0) = 0;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Failed to update Journal trending: %', SQLERRM;
    failed_tables := array_append(failed_tables, 'Journal');
  END;

  -- =========================================================================
  -- 4. SUPERVISORS (Catalog Entity: 90-Day Window with Recommendations)
  -- =========================================================================
  BEGIN
    UPDATE "Supervisor"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND ("updatedAt" < NOW() - INTERVAL '90 days' OR "isDeleted" = true OR "isFrozen" = true);

    UPDATE "Supervisor"
    SET "trendingScore" = (
      COALESCE("totalVotes", 0) +
      (COALESCE("totalComments", 0) * 2.0) +
      (COALESCE("totalBookmarks", 0) * 1.2) +
      (COALESCE("ratingSum"::float / NULLIF("recommendationCount", 0), 0) * COALESCE("recommendationCount", 0) * 5.0)
    ) / POW(EXTRACT(EPOCH FROM (NOW() - "updatedAt")) / 3600.0 + 2.0, gravity)
    WHERE "isDeleted" = false
      AND "isFrozen" = false
      AND "updatedAt" >= NOW() - INTERVAL '90 days'
      AND (COALESCE("totalVotes", 0) <> 0
        OR COALESCE("totalComments", 0) <> 0
        OR COALESCE("totalBookmarks", 0) <> 0
        OR COALESCE("recommendationCount", 0) <> 0);

    UPDATE "Supervisor"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND COALESCE("totalVotes", 0) = 0
      AND COALESCE("totalComments", 0) = 0
      AND COALESCE("totalBookmarks", 0) = 0
      AND COALESCE("recommendationCount", 0) = 0;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Failed to update Supervisor trending: %', SQLERRM;
    failed_tables := array_append(failed_tables, 'Supervisor');
  END;

  -- =========================================================================
  -- 5. SCHOLAR / USER TRENDING (Active within last 30 days)
  -- =========================================================================
  BEGIN
    UPDATE "User"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND ("updatedAt" < NOW() - INTERVAL '30 days' OR "isDeleted" = true OR "isFrozen" = true);

    UPDATE "User"
    SET "trendingScore" = (
      (COALESCE("reputation", 0) * 0.5) +
      (
        (
          COALESCE("articleCount", 0) +
          COALESCE("socialPostCount", 0) +
          COALESCE("academicPositionCount", 0) +
          COALESCE("admissionCount", 0) +
          COALESCE("callForPaperCount", 0) +
          COALESCE("helpPostCount", 0) +
          COALESCE("journalCount", 0) +
          COALESCE("journalReviewCount", 0) +
          COALESCE("researchToolCount", 0) +
          COALESCE("recommendationCount", 0) +
          COALESCE("supervisorCount", 0) +
          COALESCE("examCount", 0) +
          COALESCE("examQuestionCount", 0) +
          COALESCE("contributionCount", 0) +
          COALESCE("publicationCount", 0) +
          COALESCE("surveyCount", 0) +
          COALESCE("surveyParticipationCount", 0) +
          COALESCE("researchGrantCount", 0) +
          COALESCE("courseCount", 0)
        ) * 0.5
      )
    ) / POW(EXTRACT(EPOCH FROM (NOW() - "updatedAt")) / 3600.0 + 2.0, gravity)
    WHERE "isDeleted" = false
      AND "isFrozen" = false
      AND "updatedAt" >= NOW() - INTERVAL '30 days'
      AND (COALESCE("reputation", 0) <> 0
        OR COALESCE("articleCount", 0) <> 0
        OR COALESCE("socialPostCount", 0) <> 0
        OR COALESCE("academicPositionCount", 0) <> 0
        OR COALESCE("admissionCount", 0) <> 0
        OR COALESCE("callForPaperCount", 0) <> 0
        OR COALESCE("helpPostCount", 0) <> 0
        OR COALESCE("journalCount", 0) <> 0
        OR COALESCE("journalReviewCount", 0) <> 0
        OR COALESCE("researchToolCount", 0) <> 0
        OR COALESCE("recommendationCount", 0) <> 0
        OR COALESCE("supervisorCount", 0) <> 0
        OR COALESCE("examCount", 0) <> 0
        OR COALESCE("examQuestionCount", 0) <> 0
        OR COALESCE("contributionCount", 0) <> 0
        OR COALESCE("publicationCount", 0) <> 0
        OR COALESCE("surveyCount", 0) <> 0
        OR COALESCE("surveyParticipationCount", 0) <> 0
        OR COALESCE("researchGrantCount", 0) <> 0
        OR COALESCE("courseCount", 0) <> 0);

    UPDATE "User"
    SET "trendingScore" = 0
    WHERE "trendingScore" <> 0
      AND COALESCE("reputation", 0) = 0
      AND COALESCE("articleCount", 0) = 0
      AND COALESCE("socialPostCount", 0) = 0
      AND COALESCE("academicPositionCount", 0) = 0
      AND COALESCE("admissionCount", 0) = 0
      AND COALESCE("callForPaperCount", 0) = 0
      AND COALESCE("helpPostCount", 0) = 0
      AND COALESCE("journalCount", 0) = 0
      AND COALESCE("journalReviewCount", 0) = 0
      AND COALESCE("researchToolCount", 0) = 0
      AND COALESCE("recommendationCount", 0) = 0
      AND COALESCE("supervisorCount", 0) = 0
      AND COALESCE("examCount", 0) = 0
      AND COALESCE("examQuestionCount", 0) = 0
      AND COALESCE("contributionCount", 0) = 0
      AND COALESCE("publicationCount", 0) = 0
      AND COALESCE("surveyCount", 0) = 0
      AND COALESCE("surveyParticipationCount", 0) = 0
      AND COALESCE("researchGrantCount", 0) = 0
      AND COALESCE("courseCount", 0) = 0;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Failed to update User trending: %', SQLERRM;
    failed_tables := array_append(failed_tables, 'User');
  END;

  RETURN jsonb_build_object(
    'success', (cardinality(failed_tables) = 0),
    'failed_tables', failed_tables,
    'executed_at', NOW()
  );
END;
$$;
