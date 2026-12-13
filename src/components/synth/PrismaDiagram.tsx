"use client";

import { useRef, useState } from "react";
import { Check, Copy, Download, FileCode2 } from "lucide-react";
import { buildPrismaMethodsParagraph } from "@/lib/synth/prisma";
import type { Prisma2020Counts } from "@/lib/synth/types";
import { triggerBlobDownload } from "./clientExports";

export function PrismaDiagram({
  projectTitle,
  counts,
  searchLogs,
}: {
  projectTitle: string;
  counts: Prisma2020Counts;
  searchLogs: Array<{
    sourceDatabase: string;
    queryString: string;
    executedAt: Date | string;
    totalHits: number;
  }>;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [copiedMethods, setCopiedMethods] = useState(false);

  const methodsParagraph = buildPrismaMethodsParagraph({
    projectTitle,
    counts,
    searchLogs,
  });

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgRef.current);
    triggerBlobDownload(svgString, "prisma-2020-flow.svg", "image/svg+xml;charset=utf-8");
  };

  const downloadPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgRef.current);
    const img = new Image();
    const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1440;
      canvas.height = 1040;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) {
            triggerBlobDownload(pngBlob, "prisma-2020-flow.png", "image/png");
          }
          URL.revokeObjectURL(url);
        }, "image/png");
      } else {
        URL.revokeObjectURL(url);
      }
    };
    img.src = url;
  };

  const copyMethods = async () => {
    await navigator.clipboard.writeText(methodsParagraph);
    setCopiedMethods(true);
    setTimeout(() => setCopiedMethods(false), 2000);
  };

  const topFullTextReasons = counts.fullTextExclusionReasons.slice(0, 4);
  const topTitleAbstractReasons = counts.titleAbstractExclusionReasons.slice(0, 2);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            PRISMA 2020 Flow Diagram
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
            Publication-ready SVG &amp; high-resolution PNG synced with your screening log.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={downloadSvg}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 sm:text-sm"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            SVG
          </button>
          <button
            type="button"
            onClick={downloadPng}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800">
        <svg
          ref={svgRef}
          viewBox="0 0 720 520"
          className="mx-auto w-full min-w-180 max-w-240"
          role="img"
          aria-label="PRISMA 2020 Flow Diagram"
        >
          <defs>
            <marker
              id="prisma-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#334155" />
            </marker>
          </defs>

          {/* Phase Band Labels */}
          <rect x="12" y="20" width="28" height="92" rx="6" fill="#dbeafe" />
          <text x="26" y="66" textAnchor="middle" transform="rotate(-90 26 66)" fontSize="13" fontWeight="700" fill="#1e3a8a">
            IDENTIFY
          </text>

          <rect x="12" y="132" width="28" height="236" rx="6" fill="#e0f2fe" />
          <text x="26" y="250" textAnchor="middle" transform="rotate(-90 26 250)" fontSize="13" fontWeight="700" fill="#0c4a6e">
            SCREENING
          </text>

          <rect x="12" y="388" width="28" height="100" rx="6" fill="#dcfce7" />
          <text x="26" y="438" textAnchor="middle" transform="rotate(-90 26 438)" fontSize="13" fontWeight="700" fill="#14532d">
            INCLUDED
          </text>

          {/* Box 1: Identified */}
          <rect x="58" y="22" width="280" height="86" rx="8" fill="#f8fafc" stroke="#334155" strokeWidth="1.5" />
          <text x="72" y="46" fontSize="13" fontWeight="700" fill="#0f172a">
            Records identified from databases:
          </text>
          <text x="72" y="68" fontSize="13" fill="#334155">
            Total records (n = {counts.recordsIdentified})
          </text>
          <text x="72" y="88" fontSize="13" fill="#64748b">
            Queries / imports logged: {searchLogs.length || 1}
          </text>

          {/* Box 2: Duplicates removed */}
          <rect x="392" y="22" width="308" height="86" rx="8" fill="#fff7ed" stroke="#9a3412" strokeWidth="1.5" />
          <text x="406" y="46" fontSize="13" fontWeight="700" fill="#7c2d12">
            Records removed before screening:
          </text>
          <text x="406" y="70" fontSize="13" fill="#7c2d12">
            Duplicate records removed (n = {counts.duplicatesRemoved})
          </text>

          <line x1="338" y1="65" x2="390" y2="65" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />
          <line x1="198" y1="108" x2="198" y2="136" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />

          {/* Box 3: Title & Abstract Screened */}
          <rect x="58" y="138" width="280" height="68" rx="8" fill="#f8fafc" stroke="#334155" strokeWidth="1.5" />
          <text x="72" y="164" fontSize="13" fontWeight="700" fill="#0f172a">
            Records screened (Title &amp; Abstract)
          </text>
          <text x="72" y="186" fontSize="13" fill="#334155">
            n = {counts.recordsScreened}
          </text>

          {/* Box 4: Excluded Title/Abstract */}
          <rect x="392" y="138" width="308" height="90" rx="8" fill="#fef2f2" stroke="#991b1b" strokeWidth="1.5" />
          <text x="406" y="164" fontSize="13" fontWeight="700" fill="#7f1d1d">
            Records excluded (Title/Abstract)
          </text>
          <text x="406" y="186" fontSize="13" fill="#7f1d1d">
            n = {counts.excludedTitleAbstract}
          </text>
          {topTitleAbstractReasons.map((r, idx) => (
            <text key={r.reason} x="406" y={204 + idx * 16} fontSize="12" fill="#991b1b">
              • {r.reason.slice(0, 38)} (n = {r.count})
            </text>
          ))}

          <line x1="338" y1="172" x2="390" y2="172" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />
          <line x1="198" y1="206" x2="198" y2="230" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />

          {/* Box 5: Reports sought */}
          <rect x="58" y="232" width="280" height="58" rx="8" fill="#f8fafc" stroke="#334155" strokeWidth="1.5" />
          <text x="72" y="256" fontSize="13" fontWeight="700" fill="#0f172a">
            Reports sought for retrieval
          </text>
          <text x="72" y="276" fontSize="13" fill="#334155">
            n = {counts.reportsSought}
          </text>

          {/* Box 6: Not retrieved */}
          <rect x="392" y="232" width="308" height="58" rx="8" fill="#fef2f2" stroke="#991b1b" strokeWidth="1.5" />
          <text x="406" y="256" fontSize="13" fontWeight="700" fill="#7f1d1d">
            Reports not retrieved
          </text>
          <text x="406" y="276" fontSize="13" fill="#7f1d1d">
            n = {counts.reportsNotRetrieved}
          </text>

          <line x1="338" y1="261" x2="390" y2="261" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />
          <line x1="198" y1="290" x2="198" y2="310" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />

          {/* Box 7: Reports assessed */}
          <rect x="58" y="312" width="280" height="60" rx="8" fill="#f8fafc" stroke="#334155" strokeWidth="1.5" />
          <text x="72" y="336" fontSize="13" fontWeight="700" fill="#0f172a">
            Reports assessed for eligibility
          </text>
          <text x="72" y="356" fontSize="13" fill="#334155">
            n = {counts.reportsAssessed}
          </text>

          {/* Box 8: Excluded Full Text with reasons */}
          <rect x="392" y="312" width="308" height="106" rx="8" fill="#fef2f2" stroke="#991b1b" strokeWidth="1.5" />
          <text x="406" y="334" fontSize="13" fontWeight="700" fill="#7f1d1d">
            Reports excluded (Full-Text): n = {counts.excludedFullText}
          </text>
          {topFullTextReasons.length === 0 ? (
            <text x="406" y="358" fontSize="13" fill="#991b1b">
              No full-text exclusions recorded
            </text>
          ) : (
            topFullTextReasons.map((r, idx) => (
              <text key={r.reason} x="406" y={356 + idx * 17} fontSize="13" fill="#7f1d1d">
                • {r.reason.slice(0, 36)} (n = {r.count})
              </text>
            ))
          )}

          <line x1="338" y1="342" x2="390" y2="342" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />
          <line x1="198" y1="372" x2="198" y2="396" stroke="#334155" strokeWidth="1.5" markerEnd="url(#prisma-arrow)" />

          {/* Box 9: Studies included */}
          <rect x="58" y="398" width="280" height="84" rx="8" fill="#f0fdf4" stroke="#166534" strokeWidth="2" />
          <text x="72" y="424" fontSize="13" fontWeight="700" fill="#14532d">
            Studies included in review
          </text>
          <text x="72" y="448" fontSize="16" fontWeight="700" fill="#15803d">
            n = {counts.studiesIncluded}
          </text>
          {counts.cohensKappa !== null && (
            <text x="72" y="468" fontSize="13" fill="#166534">
              Cohen&apos;s κ = {counts.cohensKappa} ({counts.agreementPercent}% agreement)
            </text>
          )}
        </svg>
      </div>

      {/* Methods Paragraph */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 sm:text-sm">
            Ready-to-Cite Methods Section Draft
          </span>
          <button
            type="button"
            onClick={copyMethods}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:text-sm"
          >
            {copiedMethods ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Text
              </>
            )}
          </button>
        </div>
        <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {methodsParagraph}
        </p>
      </div>
    </div>
  );
}
