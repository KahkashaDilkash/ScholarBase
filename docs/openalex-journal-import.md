# OpenAlex journal importer

The importer is a bounded, resumable Coolify cron route:

```text
GET /api/cron/import-openalex-journals?limit=25
Authorization: Bearer $CRON_SECRET
```

Each run reads one OpenAlex cursor page, imports at most 100 accepted sources,
and stores the next cursor in Upstash Redis. Re-running a page is safe because
the OpenAlex source ID is unique. A Redis lock prevents overlapping Coolify
tasks. Existing OpenAlex rows are never rewritten from OpenAlex, but they are
enriched in batches of up to 100 from the bundled ISSN crosswalk. After reaching the end, the importer waits 24 hours
before starting a fresh cursor scan.

Imported rows are marked `dataSource=OPENALEX` and are posted by the configured
ScholarBase catalog user. They are deliberately normal visible journal posts:
`isFrozen=false` and `isAnonymous=false`, and the catalog user's `journalCount`
is incremented for each new row. Imported rows do not create user activity or
follower notifications. The embedding worker processes their topical-fit
vectors separately. After the Journal Finder migration is deployed and the
one-time journal re-embedding queue drains, those vectors power abstract
matching; see the [Journal Finder runbook](./journal-finder.md).
When a batch contains source records, the importer also invalidates the
catalog user's profile caches so the journal carousel and count refresh. This
does not create or update any user activity entries.

## App environment (set separately per deployment)

Set these in the staging and production application environments, using
environment-specific values:

```env
OPENALEX_IMPORT_AUTHOR_ID=<catalog account id in this environment>
OPENALEX_IMPORT_AUTHOR_EMAIL=<alternative; resolved against this environment's User table>
OPENALEX_API_KEY=<optional OpenAlex key>
GEMINI_API_KEY=<primary URL Context key for the About summary task>
GROQ_API_KEY=<server-side fallback key for the About summary task>
CRON_SECRET=<this app's own cron secret>
```

Use either the user ID or email, not a password. The catalog account must
already exist in that environment's `User` table. Each target app uses its
own configured `DATABASE_URL`, Upstash, and TLS settings when the route runs.

Use a dedicated catalog identity such as `journals@scholarbase.app` in each
environment. The importer does not sign in, store a password, or create that
account. If the email form is used, the server resolves the email to its user ID
before writing.

The six downloaded data files must be committed under `data/` before building
the Docker image. Next.js includes them in the standalone image for the
OpenAlex import route. The current expected file patterns are:

```text
data/ABDC-JQL-*.xlsx
data/doaj_journalcsv_*.csv
data/ext_list_*.xlsx
data/scimagojr*.csv
data/JCR_Journal_2026.xlsx
data/wos-core_masterlistJournals-*.csv
```

The chosen 2026 JCR workbook should be the normalized Excel file named above.
The supplied Google Sheets export uses nonstandard OOXML namespace prefixes
that ExcelJS cannot read directly; normalize it with LibreOffice before adding
it to `data/`. The importer reads the JCR and ABDC workbooks, streams the large Scopus
workbook, and parses both CSV datasets, then
builds an ISSN-keyed index once per Node process. CSV parsing tolerates
unescaped quotes found in the downloaded source files; invalid optional DOAJ
scope URLs are skipped and counted in the app log. It does not reparse the
spreadsheets on every cron call. Existing-journal backfills run in one bounded
database transaction instead of one database round trip per journal.
Replacing a source file requires a new deployment so each app process reloads
the crosswalk. The source editions in the current data directory are ABDC 2025,
DOAJ export dated 2026-11-04, Scopus October 2026, SCImago 2025, JCR 2026, and a
Web of Science Master Journal List snapshot dated 2024-03.
Deploy pending Prisma migrations before enabling either task: the importer
needs the source provenance and journal-information columns, and the About
worker needs its partial index so it can quickly select journals still
awaiting a summary. The journal source metadata migration resets
`sourceDataCheckedAt` for existing OpenAlex rows so the importer can populate
the new fields in bounded batches (up to 100 rows per invocation). This
backfill uses the already bundled files and does not issue extra requests to
DOAJ, Scopus, ABDC, SCImago, or Clarivate.

## Coolify task

For the first pilot, create a Coolify task using the command below and run it
once. Pause or remove the task after the successful response so the pilot does
not continue importing pages before the first batch is reviewed:

```bash
set -eu
: "${OPENALEX_IMPORT_APP_URL:?Set this to this task's app URL}"
: "${CRON_SECRET:?Set this to this task's app CRON_SECRET}"
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  "${OPENALEX_IMPORT_APP_URL%/}/api/cron/import-openalex-journals?limit=${OPENALEX_IMPORT_LIMIT:-5}"
```

Set these as Coolify scheduled-task environment variables:

| Variable | Staging task | Production task |
|---|---|---|
| `OPENALEX_IMPORT_APP_URL` | `http://scholarbase-staging-app:3000` | `http://scholarbase-production-app:3000` |
| `CRON_SECRET` | The staging app's exact `CRON_SECRET` | The production app's exact `CRON_SECRET` |
| `OPENALEX_IMPORT_LIMIT` | `5` for pilot | `5` for pilot |

Use the **same command** in both task definitions; the environment variables
choose the target and secret. Do not put secret values directly in the command.
The internal URL must be reachable from the task container on Coolify's network.
One invocation reads at most five source records with the pilot setting.

The screenshots show the staging task disabled after repeated failures and the
production task enabled. The enabled production task will write to production
on its schedule. Disable production until the staging pilot succeeds. Use
Coolify's **Execute Now** for a one-time pilot, then keep the recurring task
disabled until you inspect the imported rows.

Five minutes is not a technical requirement. The importer fetches one page per
invocation and supports `limit=1` through `limit=100` (default 25). At one
run/minute, that is at most 1,440 page requests/day: limit 5 can fetch up to
7,200 sources/day; limit 25 up to 36,000/day; and limit 100 up to 144,000/day.
OpenAlex currently reports approximately 183,000 journal sources with ISSNs,
so idealized one-minute scan times are about 25 days at limit 5, 5 days at
limit 25, or 1.3 days at limit 100. Actual import can take longer due to
duplicates, invalid records, database writes, and failed requests. Keep the
current five-minute cadence for the first pilot, then consider one minute
after checking execution durations and OpenAlex responses (`* * * * *` in
Coolify's cron field). A one-minute schedule is suitable only if each run
normally completes within a minute; the Redis lock prevents overlapping runs
while held, and a run that sees an active lock does not advance the cursor. Keep
`/api/cron/embed-content?limit=10` scheduled separately. The importer does not
load the embedding model or block on vector generation.

## Pilot checklist

1. Deploy the migration to staging.
2. Confirm the catalog user exists and configure either its ID or email.
3. Configure the Coolify task environment and run the command once with
   `limit=5`; inspect the JSON result before resuming any recurring schedule.
4. Verify the rows have OpenAlex provenance, the catalog user as `authorId`,
   `isFrozen=false`, `isAnonymous=false`, the incremented journal count, and
   no user activity row.
5. Sign in as the catalog user, edit an imported journal, then confirm the
   scheduled refresh preserves its `about` text and index assessments.
6. Confirm the embedding queue receives the rows and the embedding cron drains
   it. Increase `OPENALEX_IMPORT_LIMIT` to `25` only after the pilot is clean.
7. Only after staging is verified, use production's separate catalog account,
   app URL, and secret for a small production pilot.

If a run fails, open the task's **Executions** tab and inspect the HTTP status
and response body. `401` means the task's `CRON_SECRET` does not match the
target app. `503` indicates the importer lock/Redis is unavailable. `500` can
mean the app's catalog account is not configured or an OpenAlex request failed.
Do not repeatedly enable a failing five-minute task; correct the failing
environment value first.

## What is written to `Journal`

The importer keeps the catalog record in the existing `Journal` table; it does
not add a second journal database. It writes the normalized title, ISSN-L,
publisher, homepage URL, subject area, OpenAlex topics, publication years,
works/citation counts, h-index, and OpenAlex listing flags. OpenAlex is the
only network service called by this importer. It stores the homepage URL but
does not visit that website.

The existing `issn` field remains the journal's ISSN-L from OpenAlex. Print
ISSN and electronic ISSN are stored separately when reported by the DOAJ or
Scopus crosswalk; they are not inferred from OpenAlex's unordered ISSN list.
All three identifiers are searchable, and the print/electronic values can be
corrected in the journal edit form.

OpenAlex provenance and metrics include the source ID, update date, publication
years, works count, cited-by count, h-index, two-year mean citedness, core and
DOAJ flags, topics, and listing labels. These are distinct from proprietary
Impact Factor and CiteScore values.

The bundled source files are matched by normalized linking, print, and
electronic ISSNs—not title alone:

- DOAJ membership and its aims/scope URL are imported. DOAJ subjects fill an
  otherwise empty subject area. The catalogue also stores the DOAJ journal
  page, keywords, accepted languages, license, review-process description,
  plagiarism-screening flag, editorial-board and author-instruction links,
  average submission-to-publication weeks, APC amount/status and information
  link, waiver and other-fee details and links, and preservation services.
  These are source-reported details, not independently verified claims. URLs
  are validated and retained as provenance; their pages are not fetched by the
  importer.
- Active Scopus journal records set Scopus coverage to `VERIFIED`; inactive
  records set it to `STALE` (formerly covered). The monthly source-list version
  and record URL are retained, along with coverage years, discontinued-title
  notes, article languages, OA status, ASJC codes, and subject-area labels.
  The workbook has no CiteScore or Scopus quartile values, so those fields
  remain unset.
- ABDC ratings map to the existing A*/A/B/C field and retain the list year;
  journal inception year and Fields of Research classification are also
  imported.
- SCImago SJR score and best quartile map to the SJR fields. The reporting
  year and record URL, H-index, OA and Diamond OA flags, categories, and subject
  areas are retained as well.
- JCR's 2026 Impact Factor is imported to its own source field, alongside the
  edition year, best quartile, per-discipline quartiles, disciplines, citation
  count, and JCR source link. Category-level quartiles are retained because a
  journal can have a different quartile across disciplines. Non-numeric JIF
  values (for example `<0.1`) are skipped rather than coerced. The separate
  manually curated Impact Factor field is preserved.
- Web of Science Master Journal List entries set the WoS index status to
  `VERIFIED`, retain the subject categories and the snapshot version, and are
  linked to the Clarivate Master Journal List. The snapshot in `data/` is a
  merged Core Collection export without per-index files, so indices remain
  empty and the primary WoS index stays `NONE` until the four per-index
  downloads are merged with `scripts/merge-wos-lists.py`.
- No Scopus CiteScore data is included. CiteScore remains unset.

External metadata fills empty/default fields on new or previously imported
OpenAlex records; it does not overwrite existing curated metrics, scope text,
or index assessments. Web of Science categories and index membership are the
exception: they are refreshed when the bundled snapshot version changes, so
promotions and delistings do not freeze at the first import. The source-data
marker lets the regular importer advance
through existing rows in bounded batches without rescanning the files or
reapplying overrides. Source edition dates/years and source URLs are stored
alongside the values. The journal detail page shows the imported practical
selection details and source links when available.

## Journal About summaries

The separate protected route
`GET /api/cron/generate-journal-about?limit=1` processes one OpenAlex journal
without About text. If DOAJ supplied an aims-and-scope URL, it first uses
Gemini 3.5 Flash-Lite URL Context to read that specific public page; this does
not use Google Search grounding. If that URL is inaccessible or does not yield
a valid summary, it tries the journal homepage, DOAJ-provided author
instructions, and editorial-board pages with URL Context, in that order. The
DOAJ journal record is tried last and accepted only if it explicitly states
aims or scope. Fee, license, and index-provider URLs are not scope sources and
are intentionally excluded. A Gemini result is accepted only when response
metadata confirms it retrieved the cited URL. If none of these pages yields a
valid summary, it falls back to Groq `openai/gpt-oss-20b` browser search, which
is instructed to use the same known URLs before broader search. Journals
without an aims-and-scope URL start with whichever of the other relevant URLs
are available.

The worker requests roughly 100-160 words of structured HTML: 2-3 short
paragraphs and, when explicitly supported by the source, a brief bulleted list
of subject areas. The output is sanitized and checked against the existing
2,048-character visible-text limit. Generated rows record the model and source
URL. `GEMINI_API_KEY` enables the primary URL-context path; `GROQ_API_KEY` is
required for fallback and journals without a DOAJ URL.

The worker processes one journal per call and has its own Redis lock. Each
successful journal normally needs one Gemini request; when URLs fail or lack
scope text it may try up to five relevant pages before Groq fallback. URL page
content counts toward Gemini input tokens, and the model quota is shared with
other requests using that key. Groq fallback also uses its shared model quota.
Start the About task every five minutes on staging, then
review the generated summaries, fallback frequency, and both provider
dashboards. With one request per run, five minutes allows up to 288 primary
attempts per day; a one-minute schedule allows 1,440 runs and can exceed the
daily quota even before homepage retries or other app usage. Do not reduce to
one minute unless observed usage and fallback rates show enough daily quota
headroom. Generated text is labeled AI-generated in the journal UI. A catalog
account can edit it later.

A response that fails validation is not accepted blindly. The row records the
attempt in `aboutAttempts` and a due time in `aboutRetryAt`, so it leaves the
pending window until its exponential backoff (30 minutes doubling up to 24
hours) expires. Selection takes due retries first and then never-attempted
journals in creation order, so one journal that repeatedly returns an invalid
response or triggers a provider error can no longer block every later journal,
and a transient failure is retried promptly rather than waiting for the backlog
to drain. The cron body reports the distinct rejection
reasons for the run in `retryReasons` (for example
`source_not_in_search_results`), which is the first thing to inspect when
generation stalls. Source citations are compared after normalizing `www.`,
trailing slashes, fragments, and tracking parameters, because providers often
return a redirected form of the requested URL.

To run a small one-time staging pilot, use the app URL and the staging app's
`CRON_SECRET` as Coolify task environment variables, then call:

```bash
set -eu
: "${OPENALEX_IMPORT_APP_URL:?Set this to the staging app URL}"
: "${CRON_SECRET:?Set this to the staging app's CRON_SECRET}"
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  "${OPENALEX_IMPORT_APP_URL%/}/api/cron/generate-journal-about?limit=1"
```

Inspect the result and generated journal pages before setting a recurring
schedule. This worker has its own cursor-free selection and skips records once
they have been generated or marked unavailable; a later run continues with the
next eligible journals.

## Batch and safety behavior

- The route is protected by `Authorization: Bearer $CRON_SECRET`.
- `limit` is bounded to 1–100; the normal Coolify value is 25.
- Upstash stores the OpenAlex cursor, completion timestamp, and a five-minute
  lock, preventing overlapping scheduled runs.
- OpenAlex source IDs are unique and the ISSN check avoids duplicate journals.
- Only new rows are imported. A source whose OpenAlex ID is already in the
  catalog is counted as `skipped` and left untouched: OpenAlex is an import
  source, not an authority, and its title/publisher/homepage values must not
  overwrite a curated record. The response has no `updated` field for that
  reason.
- The bundled-ISSN enrichment pass still fills and re-checks ranking fields on
  existing rows (see below); it writes from the local JCR/Scopus/DOAJ/ABDC/
  WoS/SJR datasets, never from OpenAlex.
- The OpenAlex import makes no journal-homepage or index-service requests.
- After a full scan, the importer waits 24 hours before starting another
  complete cursor scan; it does not currently request only changed sources.
- Journal embeddings remain a separate background job and are not generated in
  the import request.

OpenAlex metadata is source metadata, not a quality or indexing guarantee. `openAlexListedIn`, `openAlexIsCore`, and `openAlexDoajListed` must not be treated as Scopus, Web of Science, or ABDC accreditation.
