/**
 * Journal Finder's filter surface.
 *
 * Kept as plain data so the catalogue bar, the URL parser, the Prisma `where`,
 * and the abstract matcher's SQL all read from the same definition. Every
 * option is backed by a source in the repository's `data/` folder:
 *
 *   Scopus indexing      ext_list_Oct_2026.xlsx
 *   Web of Science index wos-core_masterlistJournals-2024-03.csv
 *   JCR quartile         JCR_Journal_2026.xlsx
 *   SJR quartile         scimagojr 2025.csv
 *   ABDC tier            ABDC-JQL-2025-v3-210926.xlsx
 *   Open access          scimagojr 2025.csv (Open Access / Diamond)
 *
 * Scopus and WoS quartiles are deliberately absent: neither source file
 * carries them. Open access only offers tiers the source data can distinguish;
 * Gold vs Hybrid is not one of them.
 */
import type { FilterSpec } from "./types";

export const JOURNAL_FILTER_SPEC = [
  {
    key: "scopus",
    label: "Scopus",
    column: "scopusIndexStatus",
    options: [
      { value: "VERIFIED", label: "Indexed" },
      { value: "STALE", label: "Formerly indexed" },
    ],
  },
  {
    key: "wos",
    label: "Web of Science",
    column: "wosIndex",
    options: [
      {
        // Only the primary index is stored, so per-index filtering would miss
        // journals whose primary differs. One option until that changes.
        value: "INDEXED",
        label: "Indexed",
        matches: ["SCIE", "SSCI", "AHCI", "ESCI"],
      },
    ],
  },
  {
    key: "jcr",
    label: "JCR",
    column: "jcrQuartile",
    options: [
      { value: "Q1", label: "Q1" },
      { value: "Q2", label: "Q2" },
      { value: "Q3", label: "Q3" },
      { value: "Q4", label: "Q4" },
    ],
  },
  {
    key: "sjr",
    label: "SJR",
    column: "sjrQuartile",
    options: [
      { value: "Q1", label: "Q1" },
      { value: "Q2", label: "Q2" },
      { value: "Q3", label: "Q3" },
      { value: "Q4", label: "Q4" },
    ],
  },
  {
    key: "abdc",
    label: "ABDC",
    column: "abdcRanking",
    options: [
      { value: "A_STAR", label: "A*", sqlValue: "A*" },
      { value: "A", label: "A" },
      { value: "B", label: "B" },
      { value: "C", label: "C" },
    ],
  },
  {
    key: "oa",
    label: "Journal open access",
    column: "openAccess",
    options: [
      {
        value: "OPEN",
        label: "Open access",
        description: "Journal-level licence status; does not guarantee a downloadable PDF.",
        matches: ["GOLD", "HYBRID", "DIAMOND"],
      },
      {
        value: "DIAMOND",
        label: "Diamond",
        description: "Open access without author charges, where catalogued.",
      },
      { value: "CLOSED", label: "Closed", description: "Journal is not catalogued as open access." },
    ],
  },
] as const satisfies FilterSpec;
