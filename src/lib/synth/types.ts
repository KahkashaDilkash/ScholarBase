import type {
  AbdcTier,
  JournalIndexStatus,
  OpenAccessStatus,
  Quartile,
  WosIndex,
} from "@prisma/client";
import type { FilterValues } from "@/lib/list-filters/types";

export type SynthFramework = "PICO" | "SPIDER" | "PCC" | "CUSTOM";

export type SearchDatabaseTarget =
  | "OPENALEX"
  | "SCOPUS"
  | "WOS"
  | "PUBMED"
  | "IEEE";

export interface ConceptBlock {
  id: string;
  role: string;
  terms: string[];
}

export interface JournalTierBadge {
  journalId: string;
  journalTitle: string;
  abdcRanking: AbdcTier;
  scopusQuartile: Quartile;
  scopusIndexStatus: JournalIndexStatus;
  sjrQuartile: Quartile;
  wosIndex: WosIndex;
  wosQuartile: Quartile;
  jcrImpactFactor: number | null;
  jcrQuartile: Quartile;
  openAccess: OpenAccessStatus;
  openAlexDoajListed: boolean | null;
  openAlexSourceId: string | null;
}

export interface SynthSearchFilters {
  journalFilters?: FilterValues;
  yearFrom?: number;
  yearTo?: number;
  openAccessOnly?: boolean;
  /**
   * Restrict to works OpenAlex has full text for. Used by the background
   * enrichment walk — an OA landing page without full text is a guaranteed
   * 403/HTML fetch failure.
   */
  hasFulltext?: boolean;
  journalIds?: string[];
  page?: number;
  perPage?: number;
}

export interface PaperCandidate {
  tempId: string;
  openAlexId: string | null;
  doi: string | null;
  title: string;
  authors: string[];
  publicationYear: number | null;
  abstract: string | null;
  journalName: string | null;
  journalIssn: string | null;
  openAlexSourceId: string | null;
  oaPdfUrl: string | null;
  /** Every OpenAlex OA PDF location, best first (the walk falls back through them). */
  oaPdfUrls?: string[];
  landingUrl: string | null;
  citationCount: number;
  referencedCount: number;
  referencedWorks: string[];
  journalTier: JournalTierBadge | null;
  sourceDb?: "OPENALEX" | "SCOPUS_IMPORT" | "WOS_IMPORT" | "PUBMED_IMPORT" | "OTHER_IMPORT";
}

export interface ParsedBibRecord {
  title: string;
  authors: string[];
  publicationYear: number | null;
  abstract: string | null;
  doi: string | null;
  journalName: string | null;
  journalIssn: string | null;
  landingUrl: string | null;
  keywords: string[];
  sourceFormat: "ris" | "bib" | "csv";
}

export interface DeduplicationResult<T extends { title: string; doi?: string | null; publicationYear?: number | null }> {
  unique: T[];
  duplicatesSkipped: number;
  duplicateTitles: string[];
}

export interface ExtractionColumnInput {
  key: string;
  label: string;
  promptInstruction: string;
  dataType: "TEXT" | "LIST" | "NUMBER" | "BOOLEAN";
}

export interface ExtractedCellPayload {
  columnKey: string;
  value: string;
  verbatimQuote: string | null;
  sectionHint: string | null;
  isQuoteVerified: boolean;
}

export interface SynthesisPaperInput {
  paperId: string;
  citationLabel: string;
  title: string;
  journalTierLabel: string | null;
  abstract: string | null;
  cells: Array<{ label: string; value: string; verbatimQuote: string | null }>;
}

export interface SynthesisTheme {
  theme: string;
  consensus: string;
  contradictions: string;
  researchGaps: string;
  supportingPapers: string[];
}

export interface SynthesisReport {
  executiveSummary: string;
  themes: SynthesisTheme[];
  methodologicalGaps: string[];
  recommendedNextStudies: string[];
}

export interface Prisma2020Counts {
  recordsIdentified: number;
  duplicatesRemoved: number;
  recordsScreened: number;
  excludedTitleAbstract: number;
  reportsSought: number;
  reportsNotRetrieved: number;
  reportsAssessed: number;
  excludedFullText: number;
  studiesIncluded: number;
  /** Reasons for exclusions made at the title/abstract stage. */
  titleAbstractExclusionReasons: Array<{ reason: string; count: number }>;
  /** Reasons for exclusions made at the full-text stage (retrieval failures excluded). */
  fullTextExclusionReasons: Array<{ reason: string; count: number }>;
  cohensKappa: number | null;
  agreementPercent: number | null;
  pairCount: number;
}
