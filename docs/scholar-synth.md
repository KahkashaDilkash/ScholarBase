# Scholar Synth — Architecture, Inventory & Order-A Implementation Plan

> **Status:** Planning / Pre-Phase 1
> **Target Routes:** `/literature-review` (public SEO landing + free tools), `/synth` (authenticated workspace), `/literature/[slug]` (selective indexable paper methodology pages — *kept separate from `/api/papers/[id]` which serves `Manuscript` PDFs for `/publications`*)
> **Operating Constraint:** ₹0 budget (Oracle A1 Flex 6 GB RAM / 200 GB disk, free-tier external APIs, zero marketing spend)

---

## 1. Strategic Positioning: Why Scholar Synth Can Win Without Marketing

Competing as "another AI paper summarizer" against funded incumbents (Elicit, SciSpace, Consensus, ResearchRabbit, NotebookLM) is a losing battle. Scholar Synth wins by owning the **rigor, reproducibility, and journal-quality** gap that PhD scholars and systematic reviewers actually struggle with:

1. **Journal-Tier Native Filtering (ScholarBase's Moat):** Google Scholar, OpenAlex, and Elicit do not natively filter or badge results by **ABDC (A\*/A/B/C)**, **Scopus (Q1–Q4)**, **Web of Science (SCIE/SSCI/ESCI)**, or **JCR Impact Factor**. ScholarBase already maintains this catalog in the `Journal` table (`prisma/schema.prisma`).
2. **Publishable PRISMA 2020 Compliance:** Peer reviewers reject AI literature reviews unless the Methods section documents exact search strings, database retrieval dates, deduplication counts, two-stage screening (`Title/Abstract` → `Full-Text`), structured exclusion reasons, and inter-rater agreement (Cohen's $\kappa$).
3. **Zero-Liability Full Text + Grounded Verification:** Paywalled university PDFs are parsed **100% locally in the user's browser** (never touching the Oracle VPS), and every AI-extracted matrix cell requires a **verbatim quote** verified deterministically against the source text.
4. **All-in-One Free Replacement:** Replaces Scopus/WoS tier cross-checking in Excel + Rayyan/Covidence (screening) + Elicit (extraction) + draw.io (PRISMA diagram) in one reproducible workspace.

---

## 2. Organic Growth Engine (₹0 Marketing Policy)

Relying solely on programmatic `/papers/[slug]` pages on a newer domain risks Google Scaled Content / Helpful Content throttling. Instead, Scholar Synth drives organic traffic through **three compounding flywheels**:

### Flywheel A — Free, Zero-AI-Cost "Painkiller" Micro-Tools (Order A Priority)
Publicly usable inside `/literature-review` / `/synth` with zero server LLM tokens:
- **`.ris` / `.bib` / `.csv` Journal-Tier Tagger & Deduplicator:** Scholars drop exports from Scopus, WoS, PubMed, or Google Scholar → instantly remove duplicates (logging PRISMA deduplication count) and tag every record with ABDC, Scopus, WoS, and JCR tiers from ScholarBase's `Journal` table.
- **PRISMA-S Boolean Query Builder & Multi-Database Translator:** Build PICO/SPIDER/PCC concept blocks once → copy ready-to-paste Boolean strings for **OpenAlex, Scopus, Web of Science, PubMed, and IEEE Xplore**, plus run OpenAlex live.
- **PRISMA 2020 Flow Diagram & Methods Paragraph Generator:** Live SVG/PNG + copyable Methods snippet (free to preview/export; saving and live project sync require a ScholarBase account).

### Flywheel B — Co-Author Virality & Academic Citation Loop
- **Blind Dual-Screening + Cohen's Kappa ($\kappa$):** Scholars invite supervisors or co-authors to screen blindly and resolve conflicts, naturally onboarding 1–3 new researchers per review.
- **Methods Citation Block:** Every exported PRISMA diagram, `.xlsx` matrix, and protocol includes an optional ready-to-cite Methods attribution (*"Screened and extracted using Scholar Synth on ScholarBase"*), mirroring how Rayyan and VOSviewer spread through published theses and journal articles.

### Flywheel C — Selective Indexable SEO & Ecosystem Interlinking
- **Strict Indexing Guardrail:** Raw OpenAlex metadata and user-saved stubs stay `noindex, follow`. Only set `isIndexable = true` when a paper has **full-text verified extraction** + **verified ABDC/Scopus/WoS badges** + **legal OA link**, ramped gradually and served via `/sitemap-index.xml`.
- **Cross-Module Links:** `/journal-finder/[id]` links directly into `/synth` ("Search recent papers in this journal"), and `/shield` users can transition into `/synth` when preparing reviews.

---

## 3. Repository Inventory: What We Already Have vs. What We Need

Verified directly against the current repository state:

### A. What Already Exists in ScholarBase

| Capability | Existing Implementation in Repo | How Scholar Synth Reuses It |
| --- | --- | --- |
| **Journal Quality Catalog** | `Journal` model in `prisma/schema.prisma` (`openAlexId`, `issn`, `printIssn`, `electronicIssn`, `abdcRanking`, `scopusQuartile`, `wosIndex`, `wosQuartile`, `jcrImpactFactor`, `jcrQuartile`, `sjrQuartile`, `citeScore`) + `src/app/journal-finder/` + `src/lib/journal-identifiers.ts` (`normalizeIssn`) | Instant journal-tier lookup map for OpenAlex results and `.ris`/`.bib` uploads; backlinks from `/journal-finder/[id]`. |
| **OpenAlex Integration** | `src/lib/openalex/import-journals.ts`, `journal-source-data.ts`, `journal-enrichment.ts`, `OPENALEX_API_KEY` in `.env.example` | Reuse OpenAlex auth headers, timeout patterns, and ISSN normalization rules. |
| **Client-Side PDF / DOCX Parsing** | `unpdf` (`^1.8.1`), `mammoth` (`^1.13.0`), `src/lib/shield/document-parser.ts` (`parseDocumentClientSide`) | Reuse `unpdf` directly in the browser for paywalled university PDFs (**0 VPS CPU/RAM, 0 copyright bytes stored**). Avoids adding heavy native Rust N-API bindings to ARM64 Docker on Day 1. |
| **Excel Export Engine** | `exceljs` (`^4.4.0`) in `package.json`, plus `src/lib/exports/` patterns | Generate multi-sheet `.xlsx` Literature Matrices + PRISMA Audit logs directly client-side (zero server load for <500 papers). |
| **Gemini & Groq Patterns** | `src/lib/openalex/generate-journal-about.ts` (`GEMINI_MODEL = "gemini-3.5-flash-lite"`, `GROQ_MODEL = "openai/gpt-oss-20b"`), `GEMINI_API_KEY` & `GROQ_API_KEY` in `.env.example` | Proven JSON validation, exponential backoff, and Redis lock patterns for Phase 2 AI extraction. |
| **Redis, Rate Limit & Quotas** | `@upstash/redis`, `@upstash/ratelimit`, `src/lib/rate-limit.ts` (`enforceRateLimit`, `onDegraded: "closed"`), `ShieldUsage` pattern in `src/lib/shield/usage.ts` | 24h OpenAlex search caching, `Journal` ISSN/OpenAlex lookup cache, per-user daily AI extraction quotas, strict mutation rate limiting. |
| **Local Embeddings / Semantic Matching** | `@huggingface/transformers` (`^4.3.0`), `src/lib/semantic/` (`model.ts`, `matching.ts`, `vector.ts`), `pgvector` in Postgres | Phase 1B/2 zero-API-cost relevance re-ranking of unscreened abstracts against included seed papers, and snowball similarity sorting. |
| **Auth, Security & Sitemaps** | `src/lib/auth.ts` (`getActiveUser`, `requireActiveUser`, `requireCurrentUser`), `src/lib/external-url.ts` (`validateExternalUrl`), `src/lib/csp.ts`, `src/proxy.ts`, `src/app/sitemap-index.xml/route.ts`, `src/app/robots.ts` | Standard active-user gates, SSRF-safe external URL checks, nonce-based CSP compliance, sharded sitemaps for Phase 3 SEO. |

### B. What We Need to Build

#### 1. Database Models (`prisma/schema.prisma` + migration)
Add a clean, Lazy-Mirror data model (never storing raw search results; only persisting papers added to a project or explicitly enriched):
- `LiteratureWork` — Canonical paper metadata keyed by `openAlexId` (nullable unique) and normalized `doi` (nullable unique): title, authors JSON, year, abstract, journal ISSN / `journalId` FK (nullable link to `Journal`), `oaPdfUrl`, `citationCount`, `referencedCount`, `sourceMetadata` JSON, `isEnriched`, `isIndexable`, `slug`.
- `ReviewProject` — Owner (`userId`), title, research question, PICO/SPIDER blocks JSON, inclusion/exclusion criteria JSON, `isBlindScreening` flag, `isPublicProtocol` / `slug`, materialized PRISMA counters (`recordsIdentified`, `duplicatesRemoved`, `screenedCount`, `excludedTitleAbstract`, `fullTextAssessed`, `excludedFullText`, `includedCount`).
- `ReviewCollaborator` — `projectId`, `userId`, `role` (`OWNER` | `REVIEWER` | `VIEWER`), `invitedAt`, `acceptedAt` (enables blind dual-screening & Cohen's $\kappa$).
- `ReviewSearchLog` — Immutable PRISMA-S audit rows: `projectId`, `userId`, `sourceDatabase` (`OPENALEX` | `SCOPUS_IMPORT` | `WOS_IMPORT` | `PUBMED_IMPORT` | `OTHER_IMPORT`), `queryString`, `filtersJson`, `totalHits`, `importedCount`, `executedAt`.
- `ReviewPaper` — Join between `ReviewProject` and `LiteratureWork`: `stage` (`TITLE_ABSTRACT` | `FULL_TEXT` | `INCLUDED`), `finalStatus` (`PENDING` | `INCLUDED` | `EXCLUDED` | `MAYBE` | `CONFLICT`), `exclusionReason`, `fullTextSource` (`NONE` | `OA_URL` | `LOCAL_BROWSER_PDF` | `ABSTRACT_ONLY`), `addedVia` (`SEARCH` | `IMPORT` | `BACKWARD_SNOWBALL` | `FORWARD_SNOWBALL`), `seedPaperId` (self/parent ref for snowball provenance).
- `ScreeningDecision` — Per-reviewer triage vote (`projectId`, `reviewPaperId`, `userId`, `stage`, `decision`, `reasonTag`, `notes`, `decidedAt`) with unique `(reviewPaperId, userId, stage)` for blind screening and conflict detection.
- `ExtractionColumn` — Custom matrix columns per project (`key`, `label`, `promptInstruction`, `dataType`, `sortOrder`).
- `ExtractionCell` — Grounded extraction output (`reviewPaperId`, `columnId`, `value`, `verbatimQuote`, `sectionHint`, `sourceBasis`, `isQuoteVerified`, `editedByUser`).
- `SynthUsage` — Daily/monthly server-key AI extraction quota tracking (isolated from `generate-journal-about` cron).

#### 2. Backend Libraries & API Routes (`src/lib/synth/` + `src/app/api/synth/`)
- **Journal Tier Lookup Cache (`src/lib/synth/journal-tiers.ts`):** Compact Redis-cached/in-memory map from `openAlexId` & normalized `issn`/`printIssn`/`electronicIssn` → `{ journalId, title, abdcRanking, scopusQuartile, wosIndex, wosQuartile, jcrImpactFactor, jcrQuartile }`.
- **OpenAlex Search & Snowball Client (`src/lib/synth/openalex.ts`):**
  - **Hybrid Filter Strategy (Crucial):** OpenAlex fails if hundreds of `primary_location.source.id` values are stuffed into one URL. When a filter narrows to `<= 50` journals, pass `primary_location.source.id` directly to OpenAlex; for broad tier filters (e.g., "All Scopus Q1" or "All ABDC A\*/A"), query OpenAlex by keywords/year/OA and filter/badge results in-memory against the `Journal` lookup map across pages.
  - **24h Redis Cache:** Cache OpenAlex search responses and snowballing (`referenced_works` / `cited_by`) pages in Upstash Redis.
- **Deterministic File Parsers (`src/lib/synth/parsers/`):**
  - `.ris` / `.bib` / `.csv` parser + DOI/title deduplicator + Journal-tier enricher (runs client-side for instant zero-VPS-load UX, with shared pure TypeScript utilities testable in Vitest).
  - Academic PDF Section Chunker (strips `References`/`Bibliography` and detects Abstract/Methods/Results/Discussion before Gemini extraction).
- **Grounded AI Extractor & Verifier (`src/lib/synth/extractor.ts`):**
  - Calls `gemini-3.5-flash-lite` with strict JSON schema (`value`, `verbatimQuote`, `sectionHint`).
  - **Post-LLM Deterministic Quote Verifier:** Normalizes whitespace/hyphens and checks substring/fuzzy presence of `verbatimQuote` inside the supplied paper text; marks `isQuoteVerified: boolean`.
  - **BYOK Handling + CSP Note:** `src/lib/csp.ts` enforces `connect-src 'self' ...` (does **not** allow `generativelanguage.googleapis.com` from the browser). Keep BYOK requests proxied through `POST /api/synth/extract` over HTTPS with `Cache-Control: no-store` and strict zero-logging/zero-persistence of the user's key, so CSP stays tight and the server runs the quote verifier and atomic DB write in one request.
- **OA Full-Text Resolver (`src/lib/synth/oa-resolver.ts`):**
  - Prefer clean XML/text endpoints where available (Europe PMC / PubMed Central / arXiv) before falling back to OA PDF fetch.
  - SSRF-guarded fetch (`validateExternalUrl` + private-IP block + 15–20 MB max size + `unpdf` in-memory extraction + immediate buffer discard).
- **PRISMA & Metrics Engine (`src/lib/synth/prisma.ts`):**
  - Exact PRISMA 2020 box counts, exclusion-reason breakdown, and Cohen's Kappa ($\kappa$) calculator.

#### 3. Frontend UI (`src/app/literature-review/` & `src/app/synth/`)
- `/literature-review` — SEO landing page + live interactive **Boolean Query Translator** & **`.ris/.bib` Journal-Tier Tagger** (usable immediately with zero login).
- `/synth` — Project list + active project workspace:
  1. **Search & Import Tab** (PICO/Boolean builder, OpenAlex + ABDC/Scopus/WoS filters, `.ris`/`.bib` import & deduplication, Search Audit Log).
  2. **Screening Cockpit** (Stage 1 Title/Abstract + Stage 2 Full-Text, keyboard shortcuts `I/E/M/J/K/S/Z`, keyword highlighter, exclusion reason tags, Blind Dual-Screening & Conflicts tab, Snowballing Drawer).
  3. **Extraction Matrix Tab** (Custom columns, "Drop Library PDF" zone via `parseDocumentClientSide`, verified verbatim-quote inspector, Contradiction & Gap Synthesis modal, BYOK key drawer).
  4. **PRISMA & Exports Tab** (Live PRISMA 2020 SVG/PNG diagram, copyable Methods text, Chapter-2 bibliometric charts, `.xlsx` / `.bib` / `.ris` exports).

---

## 4. Technical Risks & Guardrails to Enforce From Day 1

| Risk | Mitigation |
| --- | --- |
| **OpenAlex URL length error on broad ABDC/Scopus filters** | Hybrid filtering: direct `primary_location.source.id` only when `<= 50` matching journals; otherwise post-filter + badge via the `Journal` lookup map. |
| **Gemini Free Tier quota collision with `generate-journal-about` cron** | Dedicated `SynthUsage` daily cap on the server key + non-persisted BYOK passthrough for power users. |
| **VPS RAM spike from large OA PDFs (6 GB Oracle A1 Flex)** | Prefer client-side parsing (`unpdf`) for user PDFs, enforce 15–20 MB cap and single-flight/concurrency limit on server OA PDF fetching, discard buffers immediately, never store PDFs on disk or Supabase Storage. |
| **Hallucinated extraction cells** | Deterministic substring/normalized quote verification after every Gemini call (`isQuoteVerified` badge). |
| **Database bloat** | Lazy Mirror: never write raw OpenAlex search hits to Postgres; keep searches in Redis (24h TTL). |
| **Google SEO penalty on programmatic paper pages** | Default `isIndexable = false` (`noindex, follow`). Promote only high-value, full-text-enriched works and integrate into `sitemap-index.xml` gradually. |

---

## 5. Order-A Implementation Roadmap

### Phase 1A — Core Schema, Search & Viral Free Tools *(Next Up)*
1. **Schema & Migration:** Add `LiteratureWork`, `ReviewProject`, `ReviewCollaborator`, `ReviewSearchLog`, `ReviewPaper`, `ScreeningDecision`, `ExtractionColumn`, `ExtractionCell`, and `SynthUsage` to `prisma/schema.prisma` (including dual-screening tables upfront so we never retrofit later).
2. **Journal-Tier Lookup & OpenAlex Search API:** Build `src/lib/synth/journal-tiers.ts`, `src/lib/synth/openalex.ts`, and `GET /api/synth/search` with Redis 24h caching and hybrid ABDC/Scopus/WoS filtering.
3. **Zero-AI Viral Micro-Tools (Pure TS + Client):**
   - PICO / Boolean Query Builder + Multi-Database Syntax Translator (OpenAlex, Scopus, WoS, PubMed, IEEE).
   - Client-side `.ris` / `.bib` / `.csv` Parser, Deduplicator, and ABDC/Scopus/WoS Journal-Tier Tagger (`POST /api/synth/tag-journals` batch ISSN lookup).
4. **Public `/literature-review` + `/synth` Foundation:** Landing page hosting the free tools + authenticated project dashboard, Search & Import flow, and PRISMA-S Search Audit Log.
5. **Tests:** Unit tests in `test/synth/` for Boolean compilation, `.ris`/`.bib` parsing, deduplication math, and hybrid OpenAlex/Journal-tier filtering.

### Phase 1B — Publishable PRISMA 2020 Screening, Snowballing & Exports
1. Two-stage screening cockpit (`TITLE_ABSTRACT` → `FULL_TEXT`) with keyboard shortcuts (`I/E/M/J/K/S/Z`), inclusion/exclusion keyword highlights, and structured exclusion reasons.
2. Blind dual-screening collaborator invites, conflict queue, and Cohen's Kappa ($\kappa$) computation.
3. Backward (`referenced_works`) & Forward (`cited_by`) Snowballing Drawer with project deduplication + `Journal` badges + optional local `@huggingface/transformers` semantic relevance sorting.
4. Interactive PRISMA 2020 Flow Diagram (SVG/PNG + Methods text) and client-side `.xlsx` (`exceljs`) / `.bib` / `.ris` exports.

### Phase 2 — Section-Aware Full Text & Grounded AI Matrix
1. Reuse `parseDocumentClientSide` (`unpdf`) for "Drop University Library PDF" + academic section chunker (strip References).
2. SSRF-safe OA XML/PDF streaming parser for legal Open Access links.
3. Gemini Free Tier (`gemini-3.5-flash-lite`) structured JSON extraction + deterministic verbatim-quote verifier + BYOK key passthrough + `SynthUsage` quotas.
4. Contradiction, Consensus & Gap synthesis + Chapter-2 bibliometric charts.

### Phase 3 — Selective SEO & ScholarBase Ecosystem Loops
1. Public `/literature/[slug]` methodology pages gated behind strict `isIndexable` quality checks (full-text verified + journal-tier badged).
2. Sharded sitemap integration in `src/app/sitemap-index.xml/route.ts`.
3. Contextual "Search in Scholar Synth" entry points on `/journal-finder/[id]` and `/shield`.

---

## 6. Phase 1A Kickoff Checklist

Before writing the Phase 1A migration and API routes, verify:
- [ ] Confirm public SEO paper route slug (`/literature/[slug]` vs `/synth/papers/[slug]`) so it stays distinct from `/publications` and `/api/papers/[id]`.
- [ ] Confirm daily server-key extraction limit for `SynthUsage` (e.g., 10–15 papers/day free, unlimited with BYOK) before Phase 2.
- [ ] Run `npm run lint && npm run typecheck && npm run test:coverage` cleanly after each Phase 1A slice.
