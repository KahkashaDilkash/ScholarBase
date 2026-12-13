"use client";

import { useState } from "react";
import { Check, Copy, Download, Quote } from "lucide-react";
import type { AbdcTier, Quartile, WosIndex } from "@prisma/client";
import { useToast } from "@/components/ui/Toast";
import { formatApaCitation } from "@/lib/synth/paper-seo";
import { serializeToBibtex, serializeToRis } from "@/lib/synth/parsers";
import { exportCitationsBibtex, exportCitationsRis } from "./clientExports";

export function PaperCitationTools({
  title,
  authors,
  publicationYear,
  journalName,
  journalIssn,
  doi,
  abstract,
  landingUrl,
  slug,
  abdcRanking,
  scopusQuartile,
  wosIndex,
  jcrImpactFactor,
}: {
  title: string;
  authors: string[];
  publicationYear: number | null;
  journalName: string | null;
  journalIssn: string | null;
  doi: string | null;
  abstract: string | null;
  landingUrl: string | null;
  slug: string;
  abdcRanking?: AbdcTier | null;
  scopusQuartile?: Quartile | null;
  wosIndex?: WosIndex | null;
  jcrImpactFactor?: number | null;
}) {
  const { toast } = useToast();
  const [copiedMode, setCopiedMode] = useState<"bib" | "apa" | null>(null);

  const exportRow = {
    title,
    authors,
    publicationYear,
    journalName,
    journalIssn,
    doi,
    abstract,
    landingUrl,
    abdcRanking,
    scopusQuartile,
    wosIndex,
    jcrImpactFactor,
  };

  const copyBibtex = async () => {
    try {
      const bib = serializeToBibtex([exportRow]);
      await navigator.clipboard.writeText(bib);
      setCopiedMode("bib");
      toast("BibTeX citation copied to clipboard.", "success");
      setTimeout(() => setCopiedMode(null), 1800);
    } catch {
      toast("Clipboard permission denied.", "error");
    }
  };

  const copyApa = async () => {
    try {
      const apa = formatApaCitation({
        authors,
        publicationYear,
        title,
        journalName,
        doi,
      });
      await navigator.clipboard.writeText(apa);
      setCopiedMode("apa");
      toast("APA citation copied to clipboard.", "success");
      setTimeout(() => setCopiedMode(null), 1800);
    } catch {
      toast("Clipboard permission denied.", "error");
    }
  };

  const copyRisDirect = () => {
    exportCitationsRis([exportRow], `${slug}.ris`);
  };

  const downloadBib = () => {
    exportCitationsBibtex([exportRow], `${slug}.bib`);
  };

  // Pre-build RIS cleanly so unused import isn't flagged if helpful later
  void serializeToRis;

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 sm:text-sm">
        <Quote className="h-3.5 w-3.5" />
        Cite this paper:
      </span>
      <button
        type="button"
        onClick={copyBibtex}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 sm:text-sm"
      >
        {copiedMode === "bib" ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        {copiedMode === "bib" ? "Copied BibTeX" : "Copy BibTeX"}
      </button>
      <button
        type="button"
        onClick={copyApa}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 sm:text-sm"
      >
        {copiedMode === "apa" ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        {copiedMode === "apa" ? "Copied APA" : "Copy APA"}
      </button>
      <button
        type="button"
        onClick={downloadBib}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:text-sm"
      >
        <Download className="h-3.5 w-3.5" />
        .BIB
      </button>
      <button
        type="button"
        onClick={copyRisDirect}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:text-sm"
      >
        <Download className="h-3.5 w-3.5" />
        .RIS
      </button>
    </div>
  );
}
