"use client";

import type {
  AbdcTier,
  JournalIndexStatus,
  OpenAccessStatus,
  Quartile,
  WosIndex,
} from "@prisma/client";

const BADGE_BASE =
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight";

export function formatAbdcLabel(tier: AbdcTier | null | undefined): string | null {
  if (!tier || tier === "NONE") return null;
  return tier === "A_STAR" ? "ABDC A*" : `ABDC ${tier}`;
}

export function JournalTierBadges({
  abdcRanking,
  scopusQuartile,
  scopusIndexStatus,
  sjrQuartile,
  jcrQuartile,
  wosIndex,
  jcrImpactFactor,
  openAccess,
  openAlexDoajListed,
  compact = false,
}: {
  abdcRanking?: AbdcTier | null;
  scopusQuartile?: Quartile | null;
  scopusIndexStatus?: JournalIndexStatus | null;
  sjrQuartile?: Quartile | null;
  jcrQuartile?: Quartile | null;
  wosIndex?: WosIndex | null;
  jcrImpactFactor?: number | null;
  openAccess?: OpenAccessStatus | null;
  openAlexDoajListed?: boolean | null;
  compact?: boolean;
}) {
  const abdc = formatAbdcLabel(abdcRanking);
  const scopusQ =
    scopusQuartile && scopusQuartile !== "NONE" ? `Scopus ${scopusQuartile}` : null;
  const scopusIndexed =
    !scopusQ && scopusIndexStatus === "VERIFIED"
      ? "Scopus indexed"
      : !scopusQ && scopusIndexStatus === "STALE"
        ? "Formerly Scopus"
        : null;
  const sjr = sjrQuartile && sjrQuartile !== "NONE" ? `SJR ${sjrQuartile}` : null;
  const jcrQ = jcrQuartile && jcrQuartile !== "NONE" ? `JCR ${jcrQuartile}` : null;
  const wos = wosIndex && wosIndex !== "NONE" ? `WoS ${wosIndex}` : null;
  const jcr =
    jcrImpactFactor != null && jcrImpactFactor > 0
      ? `IF ${jcrImpactFactor.toFixed(1)}`
      : null;
  const oaLabel =
    openAccess === "DIAMOND"
      ? "Diamond OA"
      : openAccess === "GOLD" || openAccess === "HYBRID"
        ? "Open access"
        : null;

  if (
    !abdc &&
    !scopusQ &&
    !scopusIndexed &&
    !sjr &&
    !jcrQ &&
    !wos &&
    !jcr &&
    !oaLabel &&
    !openAlexDoajListed
  ) {
    return compact ? null : (
      <span className={`${BADGE_BASE} bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300`}>
        Not in Ranking Lists
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {abdc && (
        <span
          className={`${BADGE_BASE} ${
            abdcRanking === "A_STAR" || abdcRanking === "A"
              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
          }`}
        >
          {abdc}
        </span>
      )}
      {scopusQ && (
        <span
          className={`${BADGE_BASE} ${
            scopusQuartile === "Q1"
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200"
              : "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200"
          }`}
        >
          {scopusQ}
        </span>
      )}
      {scopusIndexed && (
        <span
          className={`${BADGE_BASE} ${
            scopusIndexStatus === "STALE"
              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200"
          }`}
        >
          {scopusIndexed}
        </span>
      )}
      {sjr && (
        <span
          className={`${BADGE_BASE} ${
            sjrQuartile === "Q1"
              ? "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200"
              : "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-200"
          }`}
        >
          {sjr}
        </span>
      )}
      {jcrQ && (
        <span className={`${BADGE_BASE} bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200`}>
          {jcrQ}
        </span>
      )}
      {wos && (
        <span className={`${BADGE_BASE} bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-200`}>
          {wos}
        </span>
      )}
      {jcr && (
        <span className={`${BADGE_BASE} bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200`}>
          {jcr}
        </span>
      )}
      {oaLabel && (
        <span className={`${BADGE_BASE} bg-lime-100 text-lime-800 dark:bg-lime-500/20 dark:text-lime-200`}>
          {oaLabel}
        </span>
      )}
      {openAlexDoajListed && (
        <span className={`${BADGE_BASE} bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200`}>
          DOAJ listed
        </span>
      )}
    </div>
  );
}
