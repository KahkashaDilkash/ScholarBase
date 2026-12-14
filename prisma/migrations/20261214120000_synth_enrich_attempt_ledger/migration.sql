-- Forward-only enrichment crawl: record per-work failures so the rotating
-- journal cursor stops re-walking the same dead Open Access links every wrap.
ALTER TABLE "LiteratureWork" ADD COLUMN "enrichAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LiteratureWork" ADD COLUMN "lastEnrichError" TEXT;
ALTER TABLE "LiteratureWork" ADD COLUMN "lastEnrichAt" TIMESTAMP(3);
