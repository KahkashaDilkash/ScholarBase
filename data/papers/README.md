# Exam Paper Input Directory

Papers are grouped by exam, then by subject code, then by year:

- `data/papers/ugc-net/00/2026/` — UGC-NET Paper 1 (Code 00: Teaching & Research Aptitude), 2026 papers
- `data/papers/ugc-net/08/` — UGC-NET Commerce (Code 08)
- `data/papers/ugc-net/17/` — UGC-NET Management (Code 17)
- `data/papers/csir-net/` — Joint CSIR-UGC NET (5 science subjects, code 701–705), with official answer-key bundles, subject-wise papers from public archives, and a `download_manifest.json`

The exam folder names match the `ExamType` values (`UGC_NET`, `CSIR_NET`) in lowercase: `ugc-net` and `csir-net`. NTA is the conducting agency, not the exam name, so `nta-ugc` is not used; `ugc-csir` is the legacy joint name and is not used either.

Each subject-code folder may contain year subfolders (e.g. `2026/`, `2025/`) holding that year's question PDFs, answer keys, and extracted output:

```
data/papers/ugc-net/00/
├── 2026/
│   └── ugc-net-paper-1-22-june-morning/   # completed papers: per-paper folder
│       ├── UGC_NET_Paper_1_22_June_Morning_Questions.pdf
│       ├── UGC_NET_Paper_1_22_June_Morning_Answer_Key.pdf
│       └── out-22-june-morning/          # extracted.json + review.html + pages/
├── 2025/                             # future years get their own folders
│   └── ...
├── .gitkeep
└── README.md
```

Commerce (`08`) and Management (`17`) follow the same layout: completed papers live in `<exam>/<code>/<year>/<paper-slug>/` subfolders holding both PDFs and the `out-*/` extraction (e.g. `08/2026/ugc-net-commerce-24-june-evening/out-24-june-2026/`). Incomplete/backlog papers keep their PDFs (and any partial `out-*/`) directly in the year folder until extraction completes. The undated scanned `Commerce-Code-08.pdf` / `Managementy-Code-17.pdf` pairs remain at the subject roots until their year is identified.

PDFs and extracted output inside `data/papers/` are gitignored so large source files stay out of version control.

## Quick Runbook

1. Seed the 3 subjects and 30 syllabus units (also auto-seeded on first `/learn` visit):
   ```bash
   node scripts/exam-prep/import-pyq.mjs --seed-syllabus
   ```
2. Extract a paper + answer key locally:
   ```bash
   python3 scripts/exam-prep/extract_pyq.py \
     --pdf data/papers/ugc-net/00/2026/ugc-net-paper-1-22-june-morning/UGC_NET_Paper_1_22_June_Morning_Questions.pdf \
     --answer-key-pdf data/papers/ugc-net/00/2026/ugc-net-paper-1-22-june-morning/UGC_NET_Paper_1_22_June_Morning_Answer_Key.pdf \
     --subject ugc-net-paper-1 \
     --paper-title "UGC-NET Paper 1 22 June Morning" \
     --year 2026 \
     --session "June 2026" \
     --shift Morning \
     --with-explanations \
     --out-dir data/papers/ugc-net/00/2026/ugc-net-paper-1-22-june-morning/out-22-june-morning
   ```
   Extractor notes: run without `--force` to resume from cached `windows/*.json`
   (a resumed run only pays for missing windows); add `--plan-only` to print the
   cache-aware Gemini/Groq call budget first. Answer keys are parsed from the PDF
   text layer when born-digital (0 API calls) with vision as fallback. Free-tier
   quotas bind per Google project / Groq organization, not per key — the extractor
   rotates keys on 429s and fails fast with checkpoints intact when a pool is spent.
3. Visually verify `data/papers/ugc-net/00/2026/ugc-net-paper-1-22-june-morning/out-22-june-morning/review.html`, then import to PostgreSQL:
   ```bash
   node scripts/exam-prep/import-pyq.mjs \
     --file data/papers/ugc-net/00/2026/ugc-net-paper-1-22-june-morning/out-22-june-morning/extracted.json \
     --author-id <your-user-id> \
     --publish
   ```
   Or deploy directly to staging via the deploy script:
   ```bash
   npm run deploy:pyq:staging -- \
     --file data/papers/ugc-net/00/2026/ugc-net-paper-1-22-june-morning/out-22-june-morning/extracted.json --publish
   ```

