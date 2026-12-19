<!-- BEGIN:nextjs-agent-rules -->
# ScholarBase — agent guide

This is **Next.js 16.3.7**, not the Next.js from model training. Read the relevant guide under `node_modules/next/dist/docs/` before changing framework behavior. Next 16 uses `src/proxy.ts` as the middleware/proxy entrypoint; there is no `middleware.ts`.

Stack: App Router + React 19 + strict TypeScript; Prisma 7.10 on PostgreSQL with self-hosted Supabase Auth/Storage/Realtime; Upstash Redis/QStash; Resend; Sentry. Production runs as an ARM64 Docker image on Coolify hosted by Oracle Cloud Infrastructure A1 Flex. CI and Docker use Node 22 and npm (`package-lock.json`).

Operating assumptions: the Oracle host and self-hosted Supabase services are shared infrastructure, reads should be zero-compute where possible, interactions should feel instant, and reputation is integrity-sensitive.

## Standing directive — lean, fast, secure

Every change is also a cleanup pass. The default answer to "should we add this?" is no unless it replaces something or removes a bottleneck.

- **Delete before adding.** Remove dead exports, unused components/hooks/types, orphaned routes, commented-out blocks, and dependencies nobody imports. Verify with a grep for every symbol before deleting it; never leave two implementations of the same thing.
- **One primitive per concern.** URLs, dates, formatting, pagination, query builders, rate limits, and loading/error/empty states reuse the existing helper or component (`getBaseUrl`, `src/lib/format*`, `src/components/ui/*`, tri-split). Do not fork a helper to change one line.
- **No DRY drift, O(n²) loops, or AI slop.** Export and reuse shared constants/limits instead of redefining them. On hot paths or unbounded collections, replace `.find`/`.some`/`.includes` inside loops with a `Set`/`Map` lookup and avoid unnecessary copies/sorts or `JSON.parse(JSON.stringify(...))`. Do not add pass-through wrapper components, redundant `try/catch` blocks, unused exports, or comments that only restate the code.
- **Deduplicate & cache reads.** Wrap lookups shared between `generateMetadata` and the page component in React `cache()`, run independent reads with `Promise.all`, and cache viewer-agnostic hot reads with `createCachedValue` (`src/lib/tri-split/cache.ts`) — letting errors throw out so transient failures are never cached as empty results.
- **Canonical primitives (reuse, never fork):**
  - Modals/overlays: `src/components/ui/Dialog.tsx` (native `<dialog>` + `showModal()`) — do not add hand-rolled `fixed inset-0` scrims.
  - Drafts: `src/hooks/useFormDraft.ts` — never persist user-supplied API/BYOK keys in `useFormDraft` or `localStorage` unless explicitly opt-in and disclosed.
  - Inputs & chrome: `TextField`, `CharacterCounter`, `SearchInput`, `Skeleton`, `LoadMoreSentinel`, `SafeExternalLink` (`getSafeHttpUrl`).
  - Server helpers: `escapeHtml`/`escapeXml`/`stripHtmlTags` (`src/lib/html.ts`), `getBaseUrl` (`src/lib/url.ts`), `pickAiApiKey`/`callWithAiKeyRotation` (`src/lib/ai-keys.ts`). Always pass Gemini keys via the `x-goog-api-key` header, never `?key=`.
  - Auth/proxy: `src/proxy.ts` skips `supabase.auth.getUser()` when no `sb-*-auth-token*` cookie is present; keep it that way so anonymous/crawler traffic never triggers Auth network calls.
- **No new dependency** unless it cannot be written with the existing stack in a few lines. Check maintenance, license, and bundle cost first; prefer the standard library, existing deps, and `node:crypto`.
- **Consistency is part of done.** A new page, list, form, or email must match the closest existing one: same tokens/spacing, same loading/error/empty states, same pagination and caching, same action result shape.
- **Mobile-first tables & leading icons.** Multi-column summary tables should render as stacked key/value pointer blocks (`<dl>` or stacked cards with `sm:hidden`) on narrow mobile viewports so wide text never gets squeezed into a narrow second column, while keeping the multi-column `<table>` for `sm:` and above. When placing a leading icon beside a title or label that can wrap onto multiple lines, align it to the start of the first line (`flex items-start` + `mt-0.5` or `mt-1 shrink-0` on the icon, matching `CallForPaperCard`), never `items-center`.
- **Form input UX is part of done.** Every bounded text input, especially required inputs, must expose its character count/max-limit counter and an `InfoTooltip` explaining the field when the surrounding form uses tooltips. Keep labels, tooltips, inputs, and counters aligned in the same field wrapper.
- **Server first.** New UI is a Server Component unless it needs state, effects, or event handlers; `"use client"` belongs at the leaf. Never ship a client component that only renders server data.
- **Measure, then optimize.** Establish a baseline first: query count per request, `EXPLAIN (ANALYZE, BUFFERS)` on hot paths, `npm run build` bundle output, and real page timings. No speculative rewrites of working code. The standing rules in "Read performance (zero-compute)" and "Database" apply to every new list, along with its indexes and tri-split wiring.
- **Security is not optional work.** Validate input at the boundary, never interpolate SQL (Prisma or parameterized `$queryRaw` only), never expose secrets or service keys to the client, keep writes `onDegraded: "closed"`, keep the CSP/nonce contract in `src/proxy.ts`, and keep auth/role checks server-side.
- **Caution protocol.** Smallest viable diff; one concern per change; no drive-by refactors inside a bug fix; preserve public action response shapes, migration history, soft-delete, and reputation invariants. If a cleanup would change behavior, state the tradeoff and ask before doing it.
- **Bug fixes ship with a test** that fails before and passes after. Finish every change with `npm run lint && npm run typecheck && npm run test:coverage` (plus `npm run build` for framework/routing changes); never lower coverage thresholds to go green.

## Map

- `src/app/` — routes and Server Actions. Actions live in `src/app/actions/`; the README's `src/actions/` does not exist.
- `src/lib/` — server domain logic. Vote/comment/bookmark/follow writes all route through `src/lib/transactions.ts` (`ENTITY_CONFIG` maps every content module).
- `src/lib/tri-split/` — list/page stack: cached viewer-agnostic rows plus one indexed live overlay. New lists should use `createTriSplitList` / `createContentList`; never accept a viewer id from the client.
- `src/lib/semantic/` — async pgvector embeddings: the outbox worker, model loader, cosine matching, and same-type related-content lookups. Never used by search; see `docs/semantic-embeddings.md`.
- `prisma/schema.prisma` + `prisma/migrations/` — schema and history. For a new content/list module, wire the schema, `ENTITY_CONFIG`, `CONTENT_TABLES` (`src/lib/module-registry.ts`), and the tri-split registry.
- Tests live in `test/`, grouped by the `src/` module they cover; import source through the `@/` alias, not relative paths.

## Commands

```bash
npm install                 # postinstall runs prisma generate
npx prisma generate         # re-run if the client is stale
npm run dev
npm run build
npm run start

npm run lint                # eslint
npm run typecheck           # tsc --noEmit

npx modern-web-guidance@latest legacy-scan src   # advisory: must not add findings

npm test                    # unit tier, same as test:unit
npx vitest run test/transactions/vote-matrix.test.ts  # one file
npm run test:watch
npm run test:coverage       # CI gate
npm run test:integration    # needs a loopback DATABASE_URL
npm run test:all            # coverage + integration
```

CI order is `lint -> typecheck -> test:coverage`, then a production build on pull requests. Match that order before finishing a change.

## Modern web platform (Baseline)

This project's **Baseline target is Baseline 2024**. Install the guidance locally with
`npx skills add GoogleChrome/modern-web-guidance` (`.agents/` and `skills-lock.json` are
gitignored) and query it before reaching for a library or a JS workaround:

```bash
npx modern-web-guidance@latest search "animate a dialog backdrop"
npx modern-web-guidance@latest retrieve dialog
```

- **Native first.** Modals are `<dialog>` + `showModal()`: backdrop, focus trap, Escape
  dismiss and focus return are the platform's job. Light-dismiss overlays use `popover`.
  Never hand-roll a `fixed inset-0` scrim with a `keydown` Escape handler and a
  `document.body.style.overflow` lock; `AuthModal` and `UserListModal` are the reference.
- **CSS before JS.** Prefer `field-sizing: content` (the `.sb-autogrow` helper, guarded
  by `@supports`, paired with `max-h-*`) over `scrollHeight` autosize, `:user-invalid`/`:has()`
  over state-driven error classes, `text-wrap: balance|pretty` for headings, and container
  queries for component layout.
  Do not reimplement a native control to restyle it: exhaust `color-scheme`,
  `accent-color`, `scrollbar-color`, `::placeholder`, `::selection` and
  `::file-selector-button` first.
- **Motion respects the user.** New transitions and animations need a
  `@media (prefers-reduced-motion: reduce)` escape hatch and must animate `transform`/
  `opacity`. `globals.css` has no such block yet — add one before shipping new motion.
- **Forms.** Auth and contact inputs carry the matching `autocomplete` value
  (`username`, `current-password`, `new-password`, `email`, `name`, `tel`). Enter-to-submit
  handlers check `event.nativeEvent.isComposing` so IME composition cannot submit.
- **JS precision.** `toSorted`/`toReversed`/`findLast`/`findLastIndex` instead of copying
  first, `Object.groupBy` instead of reduce-into-map, `TextDecoder` instead of
  `String.fromCharCode(...bytes)`, `AbortSignal.timeout(ms)` instead of
  `AbortController` + `setTimeout`, and `new Error(message, { cause })` when wrapping —
  except at a trust boundary, where the cause must not be forwarded.
- **Tailwind v4 canonical classes.** `bg-(--surface)` not `bg-[var(--surface)]`;
  `wrap-break-word` not `break-words`; `wrap-anywhere` not `[overflow-wrap:anywhere]`
  (never both on one element, they set the same property); scale values not arbitrary
  pixels (`max-w-50` not `max-w-[200px]`); trailing `!` (`text-xs!` not `!text-xs`).
  `color-scheme` stays declared in CSS so native surfaces match the `sb-theme` cookie.

## Testing guardrails

- `npm test` is unit-only. `test/setup.ts` mocks `@/lib/db` and blocks non-loopback `fetch`; a DB/network test placed in the unit tier fails by design. Stub `globalThis.fetch` when a test needs HTTP.
- `test/integration/**` is the only tier allowed to use real Postgres. `test/setup-integration.ts` requires a loopback `DATABASE_URL` and refuses Supabase. CI applies migrations only when that folder actually contains tests.
- Coverage thresholds in `vitest.config.ts` are a deliberate ratchet. Raise them with new tests; never lower them to make a suite pass.

## Next.js and runtime quirks

- `src/proxy.ts` creates a per-request CSP nonce and must forward `x-nonce` plus the request-side `Content-Security-Policy`. Apply CSP to every response object you return: Supabase token refresh replaces the response, so a bare `NextResponse.next()` silently drops it.
- `next build` intentionally runs without runtime secrets. `src/lib/env.ts` uses `SKIP_ENV_VALIDATION`/build placeholders; production validation happens at runtime. `NEXT_PUBLIC_*` values are compiled into the client at build time.
- `next.config.ts`: standalone output, `deploymentId = SOURCE_COMMIT`, 6 MB Server Action body limit, unoptimized images. The Docker build uses `SKIP_ENV_VALIDATION=true` and placeholder QStash/Resend keys.
- Sentry is already wired in `src/instrumentation*.ts` and `src/sentry.server.config.ts`. Do not run the Sentry wizard; it generates conflicting config files.
- Realtime messaging uses Broadcast-from-Database private channels (`privateChannel()` in `src/lib/realtime.ts`). Do not add Postgres Changes listeners; SQL and policies live in `supabase/realtime/`.

## Database

- Runtime uses the pooled `DATABASE_URL` through one `pg` Pool + `PrismaPg` adapter in `src/lib/db.ts`. Do not create another `PrismaClient` or pool; `DB_POOL_MAX` defaults to 10.
- Prisma CLI/migrations use `DIRECT_URL` via `prisma.config.ts`. Keep `DATABASE_URL` pooled and `DIRECT_URL` direct; never run `prisma migrate reset` or `db push` against a live/Coolify database.
- Remote/production database startup requires `SUPABASE_CA_CERT_BASE64` (or `SUPABASE_CA_CERT`); local/internal Docker hosts skip TLS. `next build` is exempt.
- Inside `prisma.$transaction`, do not call helpers that hit the global client (for example `isUserAdmin`); resolve them before opening the transaction to avoid a second pool checkout/deadlock. `deleteCommentTransaction` is the reference.
- Coolify database work is done through an SSH tunnel; follow `docs/prisma-coolify-migration-runbook.md`. Migration recovery is in `Prisma.md`.
- `scripts/deploy-staging.sh` and `scripts/deploy-production.sh` run `scripts/prisma-resolve-failed-migration.mjs` before `migrate deploy`. It aborts on any failed `_prisma_migrations` row and only auto-repairs migrations registered in `KNOWN_REPAIRS`; add an entry there for a new P3018-style incident instead of resolving by hand.

## Read performance (zero-compute)

- Use materialized counters (`totalVotes`, `totalComments`, `totalBookmarks`, `totalReplies`, `followersCount`, `followingCount`) and indexed counts. Never use dynamic `_count` or per-row aggregations on feeds.
- Fetch viewer state in the main query (`votes: { where: { userId } }`) or through the tri-split overlay, not with a second query per row.
- Unread notifications use indexed `count`; unread messages use the raw SQL join in `getUnreadMessageCount`; admin totals use `pg_class.reltuples`.
- New feeds/lists need matching indexes: `createdAt(sort: Desc)`, `trendingScore(sort: Desc)`, `[parentId, createdAt(sort: Desc)]`, and `[recipientId, readAt, createdAt(sort: Desc)]` for notifications. The user directory relies on descending `trendingScore`/`reputation` indexes.

## Writes, reputation, and deletion

- Votes, comments, replies, follows, and bookmarks run inside `prisma.$transaction` and return updated counters/rows. Use `transactions.ts`; do not write ad-hoc counter updates.
- Vote matrix: new vote = upsert + increment `totalVotes` + increment author reputation; toggle off = delete + reverse both; switch = update + double-adjust both. Self-votes are rejected server-side.
- Reputation is 1 vote = 1 point. Content creation and survey participation grant none. User-facing delete paths reverse the author's reputation by the deleted content's `totalVotes`.
- `updatedAt` changes on counter updates. Use `editedAt` to detect real content edits.
- Comments/replies are never hard-deleted: set `isDeleted`, `deletedByType`, and `deletedById`. Render a tombstone only when `totalReplies > 0`; hide it otherwise. Permission order is in `src/lib/deletion.ts`.
- Main content uses soft delete (`isDeleted: true`); `trim-soft-deleted-posts` hard-deletes rows whose `updatedAt` is more than 30 days old. Do not add direct `.delete()` calls for content rows.

## Auth, mutations, and rate limits

- User-facing mutations use `getActiveUser()` and return a normal `{ success: false, ... }` result when the account is frozen. `requireActiveUser()` throws and is for admin/intentional hard failures; `requireCurrentUser()` is for appeals, notification reads, and private settings where frozen users must still read.
- Server Actions return the persisted row (`{ success: true, data }`). Update React Query with `setQueryData`, or use `useOptimistic` for vote/follow/bookmark micro-interactions. Do not use `revalidatePath` for those; purge cached lists with `revalidateTag(tag, { expire: 0 })` or the tri-split `revalidate()`.
- Writes pass `onDegraded: "closed"` to `checkRateLimit`; reads default to fail-open. Keep that policy.

## Background jobs and deployment

- Cron routes in `src/app/api/cron/{daily-digest,weekly-digest,trim-maintenance,trim-soft-deleted-posts,embed-content,send-outreach}` must call `verifyCronSecret()` (Bearer `CRON_SECRET`). `update-trending` is a Postgres function documented in `src/app/api/cron/update-trending/update-trending.md`, not an app route.
- QStash jobs in `src/app/api/jobs/*` are wrapped with `verifySignatureAppRouter`; do not bypass signature verification.
- CI on pushes to `staging`/`production` builds an ARM64 image, pushes it to GHCR, and triggers Coolify; `main`/`development` do not auto-deploy. The Docker `migrate` stage runs `prisma migrate deploy`.

## Stale sources and historical labels

- README and operational docs must describe the current self-hosted Supabase, Oracle A1 Flex, and Coolify deployment. Trust `package.json`, `.github/workflows/ci.yml`, `Dockerfile`, `next.config.ts`, and this file for implementation details.
- Code comments cite “RULE 1–7”; the numbering is historical and not aligned with the sections here. Follow the surrounding prose and the actual implementation.

<!-- END:nextjs-agent-rules -->
