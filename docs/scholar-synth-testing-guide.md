# Scholar Synth — Complete Beginner-Friendly QA & End-to-End Testing Guide

> **Audience:** QA testers, engineers, and product reviewers—**no prior knowledge of academic research or systematic literature reviews is required.**  
> **Purpose:** Walk through every single screen, button, keyboard shortcut, API endpoint, mobile layout, security rule, and edge case of **Scholar Synth** from start to finish.

---

## 1. Plain-English Glossary (Read First if You Are New to Academic Reviews)

Before testing, here is what every academic term inside Scholar Synth means in plain English:

| Term | Plain-English Meaning |
| --- | --- |
| **Systematic Literature Review (SLR)** | A strict, step-by-step research process where scholars search databases for *all* relevant studies on a topic, filter out unrelated papers using written rules, and summarize findings in a comparison table. Unlike casual Googling, every number must be documented so another researcher can repeat it. |
| **PRISMA 2020** | The universal scientific standard for reporting systematic reviews. It requires a **Flow Diagram** (a funnel chart showing: *Started with 100 papers → removed 10 duplicates → screened 90 titles → rejected 60 → read 30 full PDFs → rejected 15 with reasons → kept 15 final papers*). |
| **OpenAlex** | A free, open-access global database of 250M+ academic papers and journals (used instead of paid Scopus/Web of Science search APIs). |
| **ABDC (`A*`, `A`, `B`, `C`)** | *Australian Business Deans Council* journal ranking list. `A*` is the highest prestige tier, followed by `A`, `B`, and `C`. |
| **Scopus Quartile (`Q1`–`Q4`)** | Ranks academic journals by citation impact inside a subject area. `Q1` = top 25%, `Q4` = bottom 25%. |
| **WoS (`SSCI`, `SCIE`, `AHCI`, `ESCI`)** | *Web of Science* elite journal indexes (Social Sciences, Science, Arts & Humanities, Emerging Sources). |
| **JCR Impact Factor (`IF`)** | Average yearly citations per article in a journal (e.g., `IF 7.6`). |
| **DOI** | *Digital Object Identifier* — a permanent ID link for a paper (e.g., `10.1016/j.jcorpfin.2024.102`). Used to detect duplicate papers accurately. |
| **ISSN / ISSN-L** | An 8-digit ID number for a **journal** (e.g., `0929-1199`), similar to a book's ISBN. Scholar Synth matches paper ISSNs against ScholarBase's `Journal` table to attach ABDC/Scopus/WoS badges. |
| **`.ris` / `.bib` / `.csv` Exports** | Standard text file formats that research databases (Scopus, Web of Science, PubMed, Zotero) export when you download a list of search results. |
| **PICO / SPIDER / PCC** | Structured brainstorming templates for breaking a research question into keyword groups (e.g., **P**opulation + **I**ntervention + **C**omparator + **O**utcome) to build `AND` / `OR` search formulas (**Boolean queries**). |
| **Two-Stage Screening** | Real PRISMA reviews screen twice: **Stage 1 (`Title & Abstract`)** rejects obviously unrelated papers quickly; **Stage 2 (`Full-Text`)** checks the full PDF and requires choosing an **Exclusion Reason** (e.g., *"Wrong population"*). |
| **Blind Dual-Screening & Cohen's Kappa ($\kappa$)** | Two researchers screen the same papers *without seeing each other's votes*. If they agree, the paper moves on; if they disagree, it goes to **Conflicts** for the owner to break the tie. **Cohen's Kappa ($\kappa$)** measures agreement from `-1` to `1` (`> 0.8` = near-perfect agreement). |
| **Citation Snowballing** | Using 1 great paper to find more papers: **Backward Snowballing** = papers listed in its bibliography (`referenced_works`); **Forward Snowballing** = newer papers that cited it (`cited_by`). |
| **Active Learning (`AI Priority`)** | After you include a few good papers, local AI (`all-MiniLM-L6-v2` embeddings, no external LLM needed) scores remaining unscreened papers by topic similarity and bubbles the best ones to the top. |
| **OA PDF vs. Paywalled PDF** | **Open Access (OA) PDF** = legally free online PDF. **Paywalled PDF** = behind a university subscription; users drop this file locally into their browser so copyrighted PDFs **never** upload to ScholarBase's server. |
| **Verbatim Quote Verification** | When Gemini extracts a fact (e.g., `"Sample size: 1,240 firms"`), it must also return the exact sentence copied from the paper. Scholar Synth runs a deterministic text check to badge it **Verified Quote** (green) or **Check Source** (amber). |
| **BYOK (Bring Your Own Key)** | Free users get `15` AI extractions/day and `5` syntheses/day on ScholarBase's shared Gemini key. Power users can paste their own free Google AI Studio API key (stored only in browser `localStorage`) for unlimited extractions. |

---

## 2. Pre-Test Environment Setup Checklist

Before testing live against a local, staging, or production database:

1. **Database Migration Applied:**
   - Ensure migration `20261211180000_scholar_synth_core` is applied (`npx prisma migrate deploy`).
   - Ensure the `Journal` table has seeded rows with `abdcRanking`, `scopusQuartile`, `wosIndex`, `issn`, and `openAlexId` so journal badges appear during search and `.ris` tagging.
2. **Environment Variables:**
   - `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` (login/auth)
   - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (24h OpenAlex caching, vector cache, rate limiting)
   - `GEMINI_API_KEY` (required for shared-tier AI extraction & synthesis; optional if testing BYOK only)
   - `OPENALEX_API_KEY` (optional but recommended for higher OpenAlex rate limits)
   - `CRON_SECRET` (required to test `/api/cron/enrich-synth-papers`)
3. **Test Accounts Needed:**
   - **Account A (Primary Tester / Project Owner):** Normal active ScholarBase account.
   - **Account B (Co-Reviewer):** Second normal active account (to test Blind Dual-Screening & Conflicts).
   - **Account C (Optional Frozen User):** Frozen account (`isFrozen = true`) to verify write blocks return clean error toasts.

---

## 3. Complete Route & Endpoint Map

| Surface | URL | Who Can Access |
| --- | --- | --- |
| Public Landing + Free Tools + Dashboard | `/synth` (`/literature-review` redirects here) | Anyone (creates open AuthModal if logged out) |
| Project Cockpit | `/synth/[projectId]` | Project Owner + Invited Collaborators |
| Public Protocol Page | `/synth/protocol/[slug]` | Anyone (only when `isPublicProtocol = true`) |
| Paper Methodology Page | `/synth/papers/[slug]` | Anyone (indexed only when `isIndexable = true`) |
| Journal Cross-Link | `/journal-finder/[id]` | Anyone (button: *"Screen papers from this journal in Scholar Synth →"*) |
| OpenAlex + Tier Search API | `GET /api/synth/search` | Public (IP rate-limited) & Logged-in |
| RIS/BIB Journal Tagger API | `POST /api/synth/tag-journals` | Public (IP rate-limited, max 500/batch) |
| DOI Metadata Backfill API | `POST /api/synth/enrich-dois` | Logged-in |
| Citation Snowballing API | `GET /api/synth/snowball` | Logged-in |
| Active-Learning Re-Rank API | `POST /api/synth/rerank` | Project `REVIEWER` / `OWNER` |
| OA PDF In-Memory Text API | `POST /api/synth/oa-text` | Active (non-frozen) logged-in users |
| Grounded AI Extract API | `POST /api/synth/extract` | Project `REVIEWER` / `OWNER` |
| Gap & Contradiction Synth API | `POST /api/synth/synthesize` | Project `REVIEWER` / `OWNER` |
| Background SEO Cron | `GET /api/cron/enrich-synth-papers` | Bearer `CRON_SECRET` only |

---

## 4. Copy-Paste Sample Test Files (Save Locally Before Testing)

### Sample File A: `sample-scopus.ris` (Includes 1 intentional duplicate!)
Save the text below as `sample-scopus.ris`:

```text
TY  - JOUR
TI  - Green Finance and Corporate Carbon Performance in Emerging Markets
AU  - Sharma, Priya
AU  - Verma, Kabir
PY  - 2024
JO  - Journal of Corporate Finance
SN  - 0929-1199
DO  - 10.1016/j.jcorpfin.2024.102500
AB  - Using a panel dataset of 1,120 listed firms from 2016 to 2023, we estimate two-step system GMM in Stata 18 and find that green bond issuance reduces carbon intensity by 14.2 percent (p < 0.01). Future studies should examine unlisted SMEs.
ER  -

TY  - JOUR
TI  - Green Finance and Corporate Carbon Performance in Emerging Markets
AU  - Sharma, P.
PY  - 2024
JO  - Journal of Corporate Finance
SN  - 0929-1199
DO  - https://doi.org/10.1016/J.JCORPFIN.2024.102500
AB  - Duplicate entry with uppercase DOI URL to verify PRISMA deduplication.
ER  -

TY  - JOUR
TI  - SmartPLS Adoption in Supply Chain Agility Research: An Empirical Study
AU  - Lee, Minjun
AU  - Chen, Wei
PY  - 2023
JO  - Journal of Business Research
SN  - 0148-2963
DO  - 10.1016/j.jbusres.2023.113900
AB  - We survey 340 manufacturing managers and run PLS-SEM using SmartPLS 4. Supply chain visibility positively mediates AI adoption and operational agility. Cross-sectional survey limits causal claims.
ER  -

TY  - JOUR
TI  - Unranked Workshop Note on Qualitative Interviews
AU  - Doe, Alex
PY  - 2022
JO  - Local Workshop Proceedings
AB  - Conceptual note with no dataset or empirical testing.
ER  -
```

### Sample File B: `sample-wos.bib`
Save the text below as `sample-wos.bib`:

```bibtex
@article{patel2025esg,
  title = {ESG Disclosure Quality and Cost of Equity Capital},
  author = {Patel, Aarav and Nair, Meera},
  journal = {Finance Research Letters},
  year = {2025},
  issn = {1544-6123},
  doi = {10.1016/j.frl.2025.105001},
  abstract = {Examining 850 firms in Python statsmodels using fixed-effects regression, high ESG transparency lowers cost of equity by 48 basis points.}
}
```

### Sample File C: `sample-paper.txt` (or print any 2-page PDF to test local PDF upload)
Save as `sample-library-paper.txt` (Note: the local dropzone accepts `.pdf`, `.docx`, `.txt`, and `.md`—for real PDF testing, download any free PDF from arXiv or print a webpage to `.pdf`).

---

## 5. Step-by-Step End-to-End Test Scenarios

### Suite 1: Unified Landing & Zero-Login Free Toolkit (`/synth`)

1. **Open `/synth` in an incognito/logged-out browser (also verify `/literature-review` redirects permanently to `/synth`).**
   - **Expect:** Hero section, creation form, and **Instant PRISMA Prep Tools** (`#free-tools`) load cleanly.
   - **Check Sidebar:** Confirm **Scholar Synth** points directly to `/synth` in the left sidebar (desktop) and mobile drawer, right below Scholar Shield.
2. **Test `Boolean Query Translator` (Default Tab in Free Toolkit):**
   - Switch between **PICO**, **SPIDER**, **PCC**, and **CUSTOM** pills → block titles update.
   - Type `"carbon pricing"` into one block and press `Enter` → pill appears; click trash icon on a pill → removes it.
   - Verify the 5 syntax boxes (**OpenAlex**, **Scopus**, **Web of Science**, **PubMed**, **IEEE Xplore**) update live with database-specific operators (`TITLE-ABS-KEY(...)`, `TS=(...)`, `[Title/Abstract]`, `"All Metadata":...`).
   - Click **Copy** on Scopus → verify clipboard holds the exact string.
   - Toggle any combination of checkboxes in the Journal Finder quality bar (**Scopus**, **Web of Science**, **JCR**, **SJR**, **ABDC**, **Open access**) and click **Preview OpenAlex Hits** → verify up to 10 real OpenAlex papers render with matching journal badges and citation counts.
3. **Test `.RIS / .BIB Tier Tagger` Tab:**
   - Switch to **.RIS / .BIB Tier Tagger**.
   - Click the upload dropzone and upload `sample-scopus.ris` + `sample-wos.bib` together.
   - **Expect:**
     - Toast reports **5 records parsed, 4 unique, 1 duplicate removed** (it detects that the second `sample-scopus.ris` entry has the same DOI despite `https://doi.org/` and uppercase letters).
     - Stat tiles show: `Unique Records = 4`, `Duplicates Removed = 1`.
     - Records whose ISSN (`0929-1199`, `0148-2963`, `1544-6123`) matches your seeded `Journal` table display colored **ABDC / SJR / JCR / Scopus / WoS / Open Access** badges.
     - Use the Journal Finder multi-select checkbox filter chips (**Scopus** `Indexed`/`Formerly indexed`, **Web of Science** `Indexed`, **JCR** `Q1–Q4`, **SJR** `Q1–Q4`, **ABDC** `A*–C`, **Open access** `Open access`/`Diamond`/`Closed`) → list updates immediately and **Clear** resets filters.
     - Click **Export .xlsx**, **.RIS**, and **.BIB** → verify all 3 files download cleanly and open without errors (open `.xlsx` in Excel/LibreOffice/Google Sheets to check columns).

---

### Suite 2: Auth Gate & Project Dashboard (`/synth`)

1. **Logged-Out Auth Guard Modal:** On `/synth` while logged out, fill in a title and click **Create & Open Workspace** → **Expect:** ScholarBase's `AuthModal` opens prompting sign-in (with callback to `/synth`).
2. **Log in as Account A** and navigate to `/synth`.
   - **Expect:** Header displays `AI Quota Today: 0 / 15 Free (+ Unlimited BYOK)`.
3. **Create Review Project Form Validation:**
   - Verify **Review Title** shows a character counter (`0 / 120`) and tooltip `(i)` icon; **Research Question** shows `0 / 500` and `(i)` icon.
   - Try submitting with 2 characters (`"Hi"`) → **Expect:** browser/server validation rejects cleanly.
   - Fill in:
     - **Title:** `ESG Disclosure and Firm Performance SLR`
     - **Matrix Template:** `Empirical Quantitative`
     - **Research Question:** `How does ESG disclosure affect carbon performance and cost of capital?`
     - **Query Framework:** `PICO`
     - **Check** `Enable Blind Dual-Screening (Cohen's κ)`
   - Click **Create & Open Workspace** → redirects to `/synth/[projectId]`.
4. **Verify Dashboard & Delete Modal:**
   - Click **← All Scholar Synth Reviews** → confirm the new card shows `PICO · OWNER`, `0 Queued`, `0 Included`, `1 Reviewer`.
   - (Optional) Create a dummy second project, click its Trash icon → verify `ConfirmationModal` opens → confirm deletion removes it cleanly.

---

### Suite 3: Search, `.ris` Import, DOI Backfill & Audit Log (`Tab 1: Search & Import`)

Inside your project (`/synth/[projectId]`):

1. **PICO Search & Quality Filtering:**
   - Add terms to Concept Blocks (e.g., Block 1: `ESG disclosure`, `green bonds`; Block 2: `firm value`, `cost of capital`) OR type `"green finance" AND "firm performance"` directly in the search input.
   - Set **Year:** `2020` – `2026`.
   - Test **1) Unfiltered Search**, **2) Narrow Filter** using multi-select checkboxes (e.g., **ABDC** `A*` + **SJR** `Q1`), **3) Broad/Indexing Filter** (e.g., **Scopus** `Indexed` + **Web of Science** `Indexed` + **Open access** `Diamond`), and **4) `OA PDFs Only` checkbox**.
   - Click **Search OpenAlex** → verify results appear with `OpenAlex total hits`, checkboxes, `Legal OA PDF` tags, and ABDC/Scopus/WoS badges.
   - Uncheck 2 papers, leave 8 checked, click **Add 8 to Screening Queue**.
   - **Expect:** Toast confirms imported count (`8`), workspace auto-switches to **2. Screening**, and **PRISMA-S Search Audit Log** (back on Tab 1) now lists the exact query string, date, hits, and imported count.
2. **Upload `.ris` / `.bib` into Project + Automatic DOI Backfill (V2):**
   - Return to **1. Search & Import** and drop `sample-scopus.ris` + `sample-wos.bib` into the bottom import dropzone.
   - **Expect:**
     - Deduplication skips the duplicate inside `sample-scopus.ris` (and any paper already imported!).
     - Behind the scenes, `/api/synth/enrich-dois` queries OpenAlex by DOI and backfills `openAlexId`, `oaPdfUrl`, `citationCount`, and `journalTier` for matching DOIs.
     - PRISMA-S Audit Log adds a `SCOPUS_IMPORT` entry with exact `+imported` and `dedup` counts.

---

### Suite 4: Two-Stage Screening, Keyboard Shortcuts, AI Priority & Snowballing (`Tab 2: Screening`)

1. **Test Queue Sorting & Keyword Highlights:**
   - Check the sort dropdown:
     - `Sort: Journal Tier First` (puts ABDC A*/A and Scopus Q1 papers at index 1).
     - `Sort: Highest Citations`
     - `Sort: Legal OA PDF First`
   - Look at the Abstract box: words matching your search query/concept blocks should be highlighted in green `<mark>` tags!
2. **Test Keyboard Shortcuts (Desktop):**
   - Make sure cursor is *not* inside a text box.
   - Press `J` (or `→`) → moves to next paper; press `K` (or `←`) → moves back.
   - Type `"Strong GMM methodology"` in **Optional screening note**, then press `I` (**Include**).
     - **Expect:** Paper moves from `1. Title/Abstract` queue into `2. Full-Text` queue!
   - Press `Z` (**Undo**).
     - **Expect:** Toast `"Reverted last screening decision."`, and the paper immediately reappears in `1. Title/Abstract`!
   - Press `I` again on 3 relevant papers so you have at least 3 seeds in `2. Full-Text` (and press `M` on 1 paper for **Maybe**).
   - Press `E` (**Exclude**) on an irrelevant paper (like the Workshop Note) → Exclusion Reason picker opens → pick `"No empirical data / conceptual only"` or type a custom reason → click **Confirm Exclusion**.
     - **Expect:** Paper moves to `Excluded` tab and increments PRISMA `Excluded (Title/Abstract)`.
3. **Test V2 Active-Learning AI Priority Re-Ranker:**
   - Click the **AI Priority** button (or choose `Sort: AI Relevance (Active Learning)`).
   - **Expect:**
     - Button spins briefly (first call downloads/warms `Xenova/all-MiniLM-L6-v2` on the server; subsequent calls run in milliseconds).
     - Toast confirms *"Queue ranked by semantic match to X included studies."*
     - Each remaining `Title/Abstract` card displays an **`AI Match: XX%`** pill, and papers closest in topic to your included papers move to the front of the queue.
4. **Test Citation Snowballing Drawer:**
   - On any paper showing a **Snowball Citations (S)** button (or press `S`), open the Snowballing Drawer.
   - Test **Backward (References)** and **Forward (Cited By)** tabs.
   - Verify papers already in your project show a disabled **In Review** badge (preventing accidental re-imports).
   - Click **+ Add** on a new snowballed paper → verify it enters `1. Title/Abstract` and updates counts.
5. **Test Stage 2 Full-Text Eligibility:**
   - Click **2. Full-Text (X)** pill.
   - Include 2+ papers here (moving them to `Included`!) and exclude 1 paper with reason `"Full text unavailable"` (notice PRISMA separates *"Reports not retrieved"* vs *"Reports excluded with reasons"* automatically!).
6. **Test Blind Dual-Screening & Cohen's Kappa (With Account B):**
   - Click **Reviewers (1)** → invite **Account B** using their email or `@handle`.
   - Log in as **Account B** in a second browser/incognito window and open `/synth/[projectId]`.
   - Import 2 fresh papers (or reset/use pending papers).
   - As **Account A**, press `I` (Include) on Paper X and `E` (Exclude) on Paper Y.
     - **Expect:** In Blind Mode, Paper X and Y stay `PENDING` waiting for Reviewer 2, and **Account B cannot see Account A's vote** before voting!
   - As **Account B**, vote `I` (Include) on Paper X (agreement!) and `I` (Include) on Paper Y (**disagreement!**).
   - **Expect:**
     - Paper X advances cleanly!
     - Paper Y moves to **Conflicts (1)**!
     - A **`κ = ... (...%)`** badge appears in the screening bar!
   - Switch back to **Account A (Owner)** → open **Conflicts (1)** → see both reviewers' votes side-by-side → click **Include** or **Exclude** to resolve the tie.

---

### Suite 5: Full-Text Resolution, Grounded Extraction, Verbatim Quotes, BYOK & Synthesis (`Tab 3: Matrix`)

Switch to **3. Matrix (X)**:

1. **Add Custom Extraction Column:**
   - Click **Add Column**, enter Label `Country / Geography` and Prompt `Country or region of the dataset`, click **Save Column** → column appears immediately in the matrix.
2. **Test Method 1 — Legal Open Access PDF (`OA PDF` button):**
   - On an included paper that has an `OA PDF` button, click **OA PDF**.
   - **Expect:** Server fetches PDF strictly in memory (blocks any private/non-PDF URLs), strips References, calls `gemini-3.5-flash-lite`, populates every column, and updates source basis to `OA_URL`.
3. **Test Method 2 — Paywalled Local PDF (`Local PDF` dropzone):**
   - Open Browser DevTools → **Network tab** (filter by `extract`).
   - Click **Local PDF** on a paper and choose a real `.pdf` (or `.docx`/`.txt`) from your computer.
   - **Verify Zero-Liability Privacy:** Watch the Network request payload to `POST /api/synth/extract` — **no binary PDF file is ever uploaded**; `unpdf` parses the text inside your browser first and only sends extracted plain text (`sourceBasis: "LOCAL_BROWSER_PDF"`).
4. **Test Method 3 — `Abstract` Fallback & `Batch Extract (Next 5)`:**
   - Click **Abstract** on a paper without a PDF → extracts cells with `sourceBasis: "ABSTRACT_ONLY"`.
   - Click **Batch Extract (Next 5)** when 2+ papers are still empty → watch progress (`Extracting 1/2 (Stop)`), test clicking **Stop** mid-run if desired.
5. **Verify Grounded Quotes & Manual Edit:**
   - Notice each populated cell shows **`Verified Quote`** (green check) or **`Check Source`** (amber shield).
   - Click any cell → **Verbatim Quote Inspector** modal opens showing the exact quoted sentence and section hint (`Methodology`, `Results`, etc.).
   - Edit the value text and click **Save Edit** → cell updates and saves to Postgres.
6. **Test Quality Appraisal Stars (1–5):**
   - Click the 4th star on a paper → saves `qualityScore = 4`. Click the 4th star again → clears back to null.
7. **Test BYOK Gemini Key & Quota:**
   - Click **BYOK Gemini Key**, paste a Google AI Studio key (`AIza...`). Verify in DevTools Application → `localStorage` (`scholarsynth_byok_gemini_key`) that it is stored locally. Extracting with BYOK does not increment `SynthUsage.extractionsCount`.
8. **Test Contradiction & Gap Synthesis:**
   - Check the **Synth** checkbox on 2–5 extracted papers → click **Synthesize Gaps (N)**.
   - **Expect:** Panel renders **Executive Summary**, themed **Consensus / Contradictions / Research Gaps** cards citing `[Author, Year]`.

---

### Suite 6: PRISMA 2020 Diagram, Charts & Exports (`Tab 4: PRISMA & Exports`)

Switch to **4. PRISMA & Exports**:

1. **Verify PRISMA Math Integrity:**
   - Check every box in the SVG diagram:
     - `Total records` ≥ `Records screened + Duplicates removed`
     - `Records screened` = `Excluded (Title/Abstract) + Reports sought`
     - `Reports sought` = `Reports not retrieved + Reports assessed`
     - `Reports assessed` = `Excluded (Full-Text) + Studies included`
   - Verify full-text exclusion reasons list inside the red box matches your actual reasons.
2. **Test Diagram & Methods Exports:**
   - Click **SVG** → opens cleanly in browser/Illustrator.
   - Click **PNG** → crisp 1440×1040 white-background image downloads.
   - Click **Copy Text** on **Ready-to-Cite Methods Section Draft** → verify numbers and Cohen's $\kappa$ match the diagram.
3. **Verify Chapter-2 Descriptive Charts:**
   - Confirm **Included Studies by Publication Year** bar chart and **Journal Quality Breakdown** (`ABDC A*/A`, `Scopus Q1`, `WoS Indexed`) match your included studies.
4. **Verify `.xlsx`, `.bib`, and `.ris` Exports:**
   - Click **Export Matrix (.xlsx)** → verify **3 tabs** inside the Excel workbook:
     1. `PRISMA Audit` (all PRISMA counts + search audit log queries)
     2. `Literature Matrix` (authors, year, journal, tier, quality, plus every column & `[Verified] "..."` verbatim quote)
     3. `Screening Log` (every paper's stage, decision, and exclusion reason)
   - Click **BibTeX (.bib)** and **RIS (.ris)** → import into Zotero or inspect in a text editor to confirm valid formatting and `ABDC` / `Scopus` tags.

---

### Suite 7: Public Protocol Page, SEO Paper Pages & Cross-Links

1. **Public PRISMA Protocol (`/synth/protocol/[slug]`):**
   - While `Public Read-Only PRISMA Protocol Page` is **OFF** in Settings, visit `/synth/protocol/<your-project-slug>` → **Expect: `404 Not Found`**.
   - Open **Settings**, check **Public Read-Only PRISMA Protocol Page**, click **Save Settings**.
   - Click the green **Public Protocol** button in the header → paste URL into an incognito window.
   - **Expect:** Read-only page loads with eligibility criteria, PRISMA 2020 diagram, search audit log, and included studies list (zero private notes or unscreened papers leaked!).
2. **Public Analyzed Papers Hub & Methodology Pages (`/synth/papers` & `/synth/papers/[slug]`):**
   - Visit `/synth/papers` → **Expect:** browseable directory with Journal Finder multi-select filters (`Scopus`, `Web of Science`, `JCR`, `SJR`, `ABDC`, `Open access`), keyword search (`?q=` automatically marked `noindex, follow`), sort (`Recently Analyzed` / `Most Cited`), and quick tier links (`ABDC A*`, `SJR Q1`, `JCR Q1`, `Web of Science Indexed`, `Diamond OA`).
   - Find a paper you extracted using **OA PDF** or **Local PDF** from a ranked journal (so `isIndexable = true` and `slug` is populated), or click any paper card on `/synth/papers`:
     - **Expect:** Complete ABDC/SJR/JCR/Scopus/WoS badges, **Copy BibTeX / Copy APA / .BIB / .RIS** citation tools, quick **Review Dimension | Extracted Evidence** comparison table, **Structured Methodology & Evidence Breakdown** cards with verbatim quotes, clickable **Journal Profile** bridge back to `/journal-finder/[id]`, **More Analyzed Top-Tier Papers**, and **Extract & Add to Scholar Synth Matrix** CTA.
     - View Page Source (`Ctrl+U`): confirm `<meta name="robots" content="index, follow" />` and `<script type="application/ld+json">` (`ScholarlyArticle` + `BreadcrumbList`) when `isIndexable = true`.
   - Visit `/sitemap-index.xml` and `/synth/papers/sitemap/0.xml` → verify indexable `/synth/papers/...` URLs appear cleanly in the dedicated paper sitemap shard (and `/synth/papers` appears in `/sitemap.xml`).
3. **Journal Finder Cross-Link:**
   - Open any journal at `/journal-finder/[id]` → confirm **"Screen papers from this journal in Scholar Synth →"** link appears under the journal title, and **"Analyzed Top-Tier Papers in [Journal]"** lists any indexed papers belonging to that journal.

---

### Suite 8: Mobile Responsiveness, Security & Edge Cases

1. **Mobile Viewport Testing (`360px × 800px` and `340px` min width):**
   - Check `/synth`, `/synth/[projectId]`, `/synth/protocol/[slug]`, `/synth/papers/[slug]`:
     - Zero horizontal page scrollbar (`scrollWidth <= innerWidth`).
     - Tabs in workspace header scroll cleanly horizontally.
     - In **2. Screening**, confirm the **sticky bottom 4-button triage bar** (`Exclude`, `Maybe`, `Include`, `Snowball`) stays pinned at the bottom without hiding card text (`pb-24`).
     - In **3. Matrix**, confirm the desktop spreadsheet switches cleanly to **stacked mobile study cards** (`md:hidden`).
     - Test dark mode toggle (`ThemeToggle`) across all tabs for readable contrast.
2. **Security & Abuse Checks:**
   - **SSRF Protection:** `POST /api/synth/oa-text` with `{"url": "http://127.0.0.1/test.pdf"}` or `{"url": "http://169.254.169.254/latest/meta-data"}` → **Expect: `422` / blocked error** (must never fetch internal hosts).
   - **Non-PDF Rejection:** `POST /api/synth/oa-text` with a normal HTML webpage URL (e.g. `https://example.com`) → **Expect: `422` error** (*HTML landing page / not a valid PDF*).
   - **Cross-Project Authorization:** Log in as Account B (not invited to Project 1) and try `POST /api/synth/extract` or `/api/synth/rerank` with Project 1's ID → **Expect: `403 Forbidden`**.
   - **Frozen Account Check:** With a frozen account (`isFrozen = true`), try creating a project or submitting a vote → **Expect: `{ success: false }` / `403`** error toast, no crash.

---

### Suite 9: Background SEO Enrichment Cron & Coolify Scheduled Task (`V2`)

#### How the Background Paper Enrichment Worker Operates
Only this optional SEO enrichment endpoint (`GET /api/cron/enrich-synth-papers`) runs as a background scheduled task—all interactive Scholar Synth tools work live on demand without any cron. When triggered, each invocation performs these bounded steps:

1. **Security & Dual-API Availability Check:** Validates `Authorization: Bearer <CRON_SECRET>` (`verifyCronSecret()`) and reads `GEMINI_API_KEY` and `GROQ_API_KEY` (plus numbered `_1`…`_10` keys). There is no app-level provider cooldown: a `429` is handled per key by `callWithAiKeyRotation` (60 s), and the paper falls back to the other provider.
2. **Distributed Lock:** Acquires `synth:seo-enrich:lock` (10-minute Redis TTL) so overlapping schedules return `409 locked` instead of racing.
3. **Rotating Journal Cursor (All-Time + Recent Mix):** Reads `synth:seo-enrich:cursor` and selects 10 top-ranked journals (`ABDC A*/A`, `SJR Q1`, `JCR Q1`, or `Scopus Q1` with `openAlexId`), alternating between `all_time` most-cited classics (`citationCount >= 10`) and `recent_2020` high-cited studies (`yearFrom: 2020`, `citationCount >= 5`). Candidates are requested with `is_oa:true` **and** `has_fulltext:true`, because an OA landing page OpenAlex has no full text for is a guaranteed `403`/HTML fetch failure.
4. **Resilient In-Memory PDF Fetching & Parallel Dual-AI Extraction:** Pulls up to `50` OpenAlex OA candidates, walks past publisher `403`/`HTML` blocks until `limit` readable PDFs succeed in memory (`15 MB` cap, SSRF-blocked, buffer discarded immediately), extracts the 5 default columns **in parallel** across Gemini (`gemini-3.5-flash-lite`) + Groq (`openai/gpt-oss-20b`) with cross-provider fallback, runs verbatim-quote verification, and **only** saves rows that pass `shouldPromoteWorkIndexable` (ranked journal tier + `>= 3` verified quotes) with `isIndexable = true`.
   The walk is bounded to exactly the passed, clamped `limit` of candidate papers / 45 s because PDF.js parsing happens inside the single shared `node server.js` process. The 45 s budget is threaded into each fetch as a hard deadline and each redirect hop gets a 10 s request timeout, so one slow publisher link can no longer overrun the run. A run also holds the process-wide heavy-job guard (`src/lib/background-jobs.ts`), so it never overlaps `embed-content`; a busy queue returns `409` and the next tick retries.
5. **Forward-Only Failure Ledger:** A paper whose every OA location failed is recorded on `LiteratureWork` (`enrichAttempts`, `lastEnrichError`, `lastEnrichAt`, migration `20261214120000_synth_enrich_attempt_ledger`). At `enrichAttempts >= 3` the work stays out of the crawl for 30 days, so the rotating cursor advances over new papers instead of re-walking the same dead links on every wrap. Fresh candidates are walked **before** entries from the bounded Redis retry queue (`RETRY_BATCH = 2`), and a successful upsert resets the ledger.

#### Coolify Scheduled Task Configuration
Matches the exact Coolify scheduled-task pattern used for `/api/cron/import-openalex-journals`:

```bash
set -eu
: "${SYNTH_APP_URL:?Set this to this task's app URL}"
: "${CRON_SECRET:?Set this to this task's app CRON_SECRET}"
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  "${SYNTH_APP_URL%/}/api/cron/enrich-synth-papers?limit=${SYNTH_ENRICH_LIMIT:-2}"
```

| Coolify Task Env Variable | Staging Task | Production Task |
| --- | --- | --- |
| `SYNTH_APP_URL` | `http://scholarbase-staging-app:3000` | `http://scholarbase-production-app:3000` |
| `CRON_SECRET` | Staging app's `CRON_SECRET` | Production app's `CRON_SECRET` |
| `SYNTH_ENRICH_LIMIT` | `1` (pilot) / `2` | `2` (clamped `1–10`) |

- **Recommended Pilot:** Create the Staging Coolify task first, leave the recurring schedule paused, and click **Execute Now** with `SYNTH_ENRICH_LIMIT=1`.
- **Recommended Cadence:** `*/15 * * * *` with `SYNTH_ENRICH_LIMIT=10` (~960 papers/day) is the practical ceiling for one 2-OCPU `node server.js`. A 1-minute schedule mostly yields `409 locked`, because a run holds `synth:seo-enrich:lock` for its whole duration (up to 45 s of PDF walk plus the AI calls), so consecutive ticks overlap. Raise the limit and the interval together, not the frequency alone.

#### Manual Smoke-Test Commands
```bash
# 1. Without Authorization header -> MUST return 401 Unauthorized
curl -i https://your-host/api/cron/enrich-synth-papers

# 2. With CRON_SECRET -> runs bounded enrichment (limit=1 for safe smoke test)
curl -i -H "Authorization: Bearer YOUR_CRON_SECRET" \
  "https://your-host/api/cron/enrich-synth-papers?limit=1"
```

- **Expect:**
  - Request 1 returns `HTTP 401`.
  - Request 2 returns `HTTP 200` with JSON `{ success: true, processed, promotedIndexable, enrichedNoindex }` (or `409 locked`, `409 Another background job is running (embed-content)`).
  - Verify any promoted row (`isIndexable: true`) renders cleanly at `/synth/papers/[slug]` and appears in `/sitemap.xml`.

---

## 6. Final QA Sign-Off Checklist

- [ ] `/synth` free `.ris`/`.bib` tagger + Boolean translator work while logged out, and `Create & Open Workspace` triggers AuthModal when logged out.
- [ ] `/synth` creates projects, enforces field limits/counters, and deletes cleanly.
- [ ] OpenAlex search filters (`ABDC`, `Scopus`, `WoS`, `Years`, `OA Only`) and `.ris`/`.bib` DOI backfill import cleanly and log PRISMA-S audit records.
- [ ] Screening supports `I/E/M/Z/J/K/S`, keyword highlighting, `AI Priority` active-learning re-ranking, Snowballing, and Blind Dual-Screening + Cohen's $\kappa$.
- [ ] Matrix supports `OA PDF`, client-side `Local PDF` (zero server bytes uploaded), `Abstract` fallback, `Batch Extract`, Verbatim Quote verification, Quality Stars, BYOK, and Contradiction/Gap Synthesis.
- [ ] PRISMA 2020 SVG/PNG, Methods paragraph, Chapter-2 charts, `.xlsx`, `.bib`, and `.ris` exports all match live project counts.
- [ ] `/synth/protocol/[slug]` and `/synth/papers/[slug]` enforce privacy (`404` when private) and SEO rules (`noindex` unless `isIndexable = true`).
- [ ] Mobile (`340px–390px`) and Dark Mode pass with zero horizontal overflow or unreadable text.
- [ ] Security gates (`401`, `403`, SSRF IP/DNS/redirect blocks, `CRON_SECRET`) all pass.
