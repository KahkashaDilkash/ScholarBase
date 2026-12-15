### `update_trending_scores()`

The function lives in [`update-trending.sql`](./update-trending.sql). It is **not** a
Next.js route, and a migration cannot ship it: it is owned by `supabase_admin`, so
`prisma migrate deploy` runs as a different role and the rewrite blocks in
`prisma/migrations/20261210160000_exams_module_and_post_types` and
`20261126120000_publication_personal_showcase` fall through to
`RAISE NOTICE 'Skipping update_trending_scores() rewrite: …'`.

Production only changes when someone applies the file. That is how production ended up
on a definition that still listed `Publication` and `Result` and still read
`"User"."resultCount"` (renamed to `examCount`), which made the whole User block throw
every night from the Exams rename until 2026-12-15.

Apply it from the host:

```bash
ssh -i ~/.ssh/scholarbase_oracle ubuntu@<host> \
  'sudo docker exec -i supabase-db-wymwfhtdtx1numd0ulns7fx8 \
     psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -f -' \
  < src/app/api/cron/update-trending/update-trending.sql
```

Or paste the file into the Supabase SQL editor.

---

### Schedule the Cron Job

Once the function exists, register the single daily job (02:00 UTC = 07:30 IST):

```sql
-- 1. Ensure pg_cron is enabled
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 2. Safely remove any existing job with this name
DO $$
BEGIN
  PERFORM cron.unschedule('update-trending-scores');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 3. Schedule the single clean job
SELECT cron.schedule(
  'update-trending-scores',
  '0 2 * * *',
  'SELECT update_trending_scores();'
);
```

Verify the schedule:

```sql
SELECT jobid, jobname, schedule, active, command FROM cron.job;
```

---

### Verify after applying

Run it once by hand and watch the clock:

```sql
EXPLAIN ANALYZE SELECT update_trending_scores();
```

_Expected:_ `{"success": true, "failed_tables": [], …}` in well under a second. A
non-empty `failed_tables` means one block threw; the matching `WARNING` in the server log
names the table and the SQL error.

Then confirm the nightly run, which is the only place the real duration is recorded —
pg_cron's own `LOG: cron job 3 completed` line does **not** include a duration:

```sql
SELECT jobid, status, start_time, end_time,
       round(extract(epoch FROM (end_time - start_time))::numeric, 1) AS secs,
       left(return_message, 40) AS msg
FROM cron.job_run_details
WHERE jobid = 3
ORDER BY start_time DESC
LIMIT 5;
```

The run should drop from minutes to milliseconds. If it climbs again, the cause is a table
inside a window that has engagement but is being rewritten with the same value — add that
table's guard to the file rather than raising a timeout.

Also check that the no-op guard is actually holding:

```sql
-- rows the nightly run still has a reason to touch
WITH target AS (
  SELECT "trendingScore" AS cur,
         (COALESCE("totalVotes", 0) + COALESCE("totalComments", 0) * 1.5
          + COALESCE("totalBookmarks", 0) * 1.2
          + COALESCE("ratingSum"::float / NULLIF("reviewCount", 0), 0)
            * COALESCE("reviewCount", 0) * 5.0)
         / POW(EXTRACT(EPOCH FROM (NOW() - "updatedAt")) / 3600.0 + 2.0, 1.8) AS new
  FROM "Journal"
  WHERE "isDeleted" = false AND "isFrozen" = false
    AND "updatedAt" >= NOW() - INTERVAL '90 days'
)
SELECT count(*) AS in_window,
       count(*) FILTER (WHERE cur IS DISTINCT FROM new) AS really_changing
FROM target;
```

A large `in_window` with a tiny `really_changing` is the shape that produced the
2026-12-15 incident: 185,164 journals in the window, 0 of them changing, 822.9 s spent
writing the 0 they already held, because every `Journal` update also maintains
`Journal_embedding_hnsw_idx` (386 MB) plus four GIN indexes.
