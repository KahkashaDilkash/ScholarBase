import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2, History, Sparkles } from "lucide-react";
import { JournalTierBadges } from "@/components/synth/JournalTierBadges";
import { PrismaDiagram } from "@/components/synth/PrismaDiagram";
import { buildMetadata, buildNoindexMetadata } from "@/lib/seo";
import { loadPublicProtocolBySlug } from "@/lib/synth/access";
import { computePrisma2020Counts } from "@/lib/synth/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = await loadPublicProtocolBySlug(slug);
  if (!project) {
    return buildNoindexMetadata("Protocol Not Found | Scholar Synth");
  }

  return buildMetadata({
    title: `${project.title} — PRISMA 2020 Protocol`,
    description:
      project.researchQuestion?.slice(0, 155) ||
      `Public PRISMA 2020 systematic literature review protocol (${project.framework}) published on Scholar Synth.`,
    path: `/synth/protocol/${slug}`,
    type: "article",
    section: "Scholar Synth Protocols",
  });
}

export default async function PublicProtocolPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const project = await loadPublicProtocolBySlug(slug);
  if (!project) {
    notFound();
  }

  const counts = computePrisma2020Counts({
    recordsIdentified: project.recordsIdentified,
    duplicatesRemoved: project.duplicatesRemoved,
    papers: project.papers.map((p) => ({
      id: p.id,
      stage: p.stage,
      finalStatus: p.finalStatus,
      exclusionReason: p.exclusionReason,
      fullTextSource: p.fullTextSource,
    })),
    decisions: project.decisions,
  });

  const included = project.papers.filter(
    (p) => p.stage === "INCLUDED" && p.finalStatus === "INCLUDED",
  );

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-3 py-6 sm:px-6 sm:py-10">
      <header className="space-y-4 rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900/85">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 sm:text-sm">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Public PRISMA 2020 Protocol · {project.framework}
          </span>
          <span className="text-xs text-slate-500 sm:text-sm">
            Curated by {project.owner.name || project.owner.handle || "ScholarBase Researcher"}
          </span>
        </div>

        <h1 className="text-2xl font-extrabold leading-tight text-slate-950 wrap-anywhere sm:text-3xl dark:text-white">
          {project.title}
        </h1>

        {project.researchQuestion && (
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <strong>Research Question:</strong> {project.researchQuestion}
          </p>
        )}

        <div className="flex flex-wrap gap-2.5 pt-1">
          <Link
            href="/synth"
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:text-sm"
            prefetch={false}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Run Your Own Review in Scholar Synth
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {/* Eligibility Rubric */}
      {(project.inclusionCriteria.length > 0 || project.exclusionCriteria.length > 0) && (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
            <h2 className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
              Inclusion Criteria
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
              {project.inclusionCriteria.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
            <h2 className="text-sm font-bold text-rose-700 dark:text-rose-300">
              Exclusion Criteria
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300 sm:text-sm">
              {project.exclusionCriteria.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* PRISMA Flow Diagram */}
      <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
        <PrismaDiagram
          projectTitle={project.title}
          counts={counts}
          searchLogs={project.searchLogs}
        />
      </section>

      {/* Search Audit Log */}
      {project.searchLogs.length > 0 && (
        <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
          <h2 className="mb-3 flex items-start gap-2 text-base font-bold leading-snug text-slate-950 dark:text-white">
            <History className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
            <span>PRISMA-S Search Audit Log</span>
          </h2>
          <div className="space-y-2">
            {project.searchLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl border border-slate-100 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950 sm:text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-200">
                  <span>
                    {log.sourceDatabase} · {new Date(log.executedAt).toISOString().slice(0, 10)}
                  </span>
                  <span>
                    Hits: {log.totalHits} · Imported: {log.importedCount} · Dedup:{" "}
                    {log.duplicatesSkipped}
                  </span>
                </div>
                <code className="mt-1 block wrap-break-word text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                  {log.queryString}
                </code>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Included Studies */}
      {included.length > 0 && (
        <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/85">
          <h2 className="mb-3 text-base font-bold text-slate-950 dark:text-white">
            Included Studies ({included.length})
          </h2>
          <div className="space-y-2.5">
            {included.map((item) => {
              const authors = Array.isArray(item.work.authorsJson)
                ? (item.work.authorsJson as string[])
                : [];
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      {item.work.isIndexable && item.work.slug ? (
                        <Link
                          href={`/synth/papers/${item.work.slug}`}
                          className="text-sm font-semibold text-sky-700 hover:underline dark:text-sky-400"
                          prefetch={false}
                        >
                          {item.work.title}
                        </Link>
                      ) : (
                        <p className="text-sm font-semibold text-slate-950 dark:text-white">
                          {item.work.title}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                        {authors.slice(0, 3).join(", ")}
                        {item.work.publicationYear ? ` · ${item.work.publicationYear}` : ""}
                        {item.work.journalName ? ` · ${item.work.journalName}` : ""}
                      </p>
                    </div>
                    <JournalTierBadges
                      abdcRanking={item.work.abdcSnapshot}
                      scopusQuartile={item.work.scopusSnapshot}
                      wosIndex={item.work.wosSnapshot}
                      jcrImpactFactor={item.work.jcrIfSnapshot}
                      compact
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
