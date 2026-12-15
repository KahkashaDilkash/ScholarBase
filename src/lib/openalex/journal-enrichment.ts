import type { Prisma } from "@prisma/client";

import type { JournalSourceData } from "@/lib/openalex/journal-source-data";

export type ExistingJournalSourceFields = {
  openAlexDoajListed: boolean | null;
  printIssn?: string | null;
  electronicIssn?: string | null;
  jcrImpactFactor?: number | null;
  jcrYear?: number | null;
  jcrQuartile?: string;
  jcrDisciplines?: string[];
  jcrCategoryQuartiles?: string[];
  jcrTotalCitations?: number | null;
  jcrSourceUrl?: string | null;
  aboutSourceUrl: string | null;
  subjectArea: string | null;
  scopusIndexStatus: string;
  scopusCheckedAt?: Date | null;
  scopusDataVersion?: string | null;
  abdcIndexStatus: string;
  abdcCheckedAt?: Date | null;
  abdcYear?: number | null;
  sjrScore: number | null;
  sjrQuartile: string;
  sjrYear?: number | null;
  sjrSourceUrl: string | null;
  doajDataVersion?: string | null;
  doajJournalUrl?: string | null;
  doajSubjects?: string | null;
  doajKeywords?: string | null;
  doajAcceptedLanguages?: string | null;
  doajLicense?: string | null;
  doajLicenseTermsUrl?: string | null;
  doajReviewProcess?: string | null;
  doajReviewProcessUrl?: string | null;
  doajHasPlagiarismScreening?: boolean | null;
  doajEditorialBoardUrl?: string | null;
  doajAuthorInstructionsUrl?: string | null;
  doajAverageWeeksToPublication?: number | null;
  doajHasApc?: boolean | null;
  doajApcAmount?: string | null;
  doajApcInformationUrl?: string | null;
  doajHasWaiverPolicy?: boolean | null;
  doajWaiverPolicyUrl?: string | null;
  doajHasOtherFees?: boolean | null;
  doajOtherFeesInformationUrl?: string | null;
  doajPreservationServices?: string | null;
  scopusCoverage?: string | null;
  scopusDiscontinuedTitles?: string | null;
  scopusLanguages?: string | null;
  scopusOpenAccessStatus?: string | null;
  scopusSubjectCodes?: string[];
  scopusSubjectAreas?: string[];
  abdcJournalStartYear?: number | null;
  abdcFieldOfResearch?: string | null;
  scimagoHIndex?: number | null;
  scimagoOpenAccess?: boolean | null;
  scimagoOpenAccessDiamond?: boolean | null;
  scimagoCategories?: string[];
  scimagoAreas?: string[];
  wosIndexStatus?: string;
  wosCheckedAt?: Date | null;
  wosDataVersion?: string | null;
  wosCategories?: string[];
  wosIndexes?: string[];
};

type JournalSourcePatch = Pick<
  Prisma.JournalUncheckedCreateInput,
  | "openAlexDoajListed"
  | "printIssn"
  | "electronicIssn"
  | "jcrImpactFactor"
  | "jcrYear"
  | "jcrQuartile"
  | "jcrDisciplines"
  | "jcrCategoryQuartiles"
  | "jcrTotalCitations"
  | "jcrSourceUrl"
  | "subjectArea"
  | "aboutSourceUrl"
  | "scopusIndexStatus"
  | "scopusCheckedAt"
  | "scopusSourceUrl"
  | "scopusDataVersion"
  | "abdcRanking"
  | "abdcIndexStatus"
  | "abdcCheckedAt"
  | "abdcSourceUrl"
  | "abdcYear"
  | "sjrScore"
  | "sjrQuartile"
  | "sjrYear"
  | "sjrSourceUrl"
  | "doajDataVersion"
  | "doajJournalUrl"
  | "doajSubjects"
  | "doajKeywords"
  | "doajAcceptedLanguages"
  | "doajLicense"
  | "doajLicenseTermsUrl"
  | "doajReviewProcess"
  | "doajReviewProcessUrl"
  | "doajHasPlagiarismScreening"
  | "doajEditorialBoardUrl"
  | "doajAuthorInstructionsUrl"
  | "doajAverageWeeksToPublication"
  | "doajHasApc"
  | "doajApcAmount"
  | "doajApcInformationUrl"
  | "doajHasWaiverPolicy"
  | "doajWaiverPolicyUrl"
  | "doajHasOtherFees"
  | "doajOtherFeesInformationUrl"
  | "doajPreservationServices"
  | "scopusCoverage"
  | "scopusDiscontinuedTitles"
  | "scopusLanguages"
  | "scopusOpenAccessStatus"
  | "scopusSubjectCodes"
  | "scopusSubjectAreas"
  | "abdcJournalStartYear"
  | "abdcFieldOfResearch"
  | "scimagoHIndex"
  | "scimagoOpenAccess"
  | "scimagoOpenAccessDiamond"
  | "scimagoCategories"
  | "scimagoAreas"
  | "wosIndex"
  | "wosIndexStatus"
  | "wosCheckedAt"
  | "wosSourceUrl"
  | "wosIndexes"
  | "wosCategories"
  | "wosDataVersion"
>;

const WOS_INDEX_PRECEDENCE = ["SCIE", "SSCI", "AHCI", "ESCI"] as const;

/**
 * How long a "we looked" stamp stays fresh.
 *
 * The patch used to be fill-empty only, which meant a value was written once
 * and never revisited: a journal whose quartile changed, or whose Scopus
 * coverage was discontinued, kept the old value forever because the column was
 * no longer null. Each ranking source publishes on an annual-ish cadence (JCR
 * and SJR yearly, Scopus and WoS a few times a year, ABDC every few years), so
 * a quarter is long enough to catch a real change and short enough that a wrong
 * stored value is not permanent.
 */
export const SOURCE_RECHECK_AFTER_MS = 90 * 24 * 60 * 60 * 1_000;

/** No stamp at all, or one older than the recheck window. */
function isStale(checkedAt: Date | null | undefined, now: Date): boolean {
  return (
    !checkedAt || now.getTime() - checkedAt.getTime() >= SOURCE_RECHECK_AFTER_MS
  );
}

/** The source published a version this row has not seen yet. */
function versionChanged(
  incoming: string | undefined,
  stored: string | null | undefined,
): boolean {
  return Boolean(incoming) && incoming !== stored;
}

/** The source published a newer year: refreshes, never downgrades. */
function yearAdvanced(
  incoming: number | undefined,
  stored: number | null | undefined,
): boolean {
  return incoming !== undefined && stored != null && incoming > stored;
}

function primaryWosIndex(
  indexes: NonNullable<JournalSourceData["wosIndexes"]>,
): NonNullable<JournalSourcePatch["wosIndex"]> {
  return (
    WOS_INDEX_PRECEDENCE.find((index) => indexes.includes(index)) ?? "NONE"
  );
}

export function journalSourceFieldPatch(
  sourceData: JournalSourceData,
  existing?: ExistingJournalSourceFields,
  checkedAt = new Date(),
): JournalSourcePatch {
  const patch: JournalSourcePatch = {};

  // `scopusRefresh` / `abdcRefresh` / `wosRefresh` are the three conditions under
  // which a stored value may be replaced rather than only filled: the row has
  // no check stamp yet, the stamp aged past the window, or the source shipped a
  // newer version. A value with a fresh stamp and an unchanged version is left
  // alone, so a full pass over 185k journals does not rewrite what it already
  // verified.
  const scopusRefresh =
    !existing ||
    existing.scopusIndexStatus === "UNKNOWN" ||
    isStale(existing.scopusCheckedAt, checkedAt) ||
    versionChanged(sourceData.scopusDataVersion, existing.scopusDataVersion);
  const abdcRefresh =
    !existing ||
    existing.abdcIndexStatus === "UNKNOWN" ||
    isStale(existing.abdcCheckedAt, checkedAt) ||
    yearAdvanced(sourceData.abdcYear, existing.abdcYear);
  const wosRefresh =
    !existing ||
    existing.wosIndexStatus !== "VERIFIED" ||
    isStale(existing.wosCheckedAt, checkedAt) ||
    versionChanged(sourceData.wosDataVersion, existing.wosDataVersion);
  const jcrRefresh = yearAdvanced(sourceData.jcrYear, existing?.jcrYear);
  const sjrRefresh = yearAdvanced(sourceData.sjrYear, existing?.sjrYear);

  if (sourceData.doajListed && existing?.openAlexDoajListed !== true) {
    patch.openAlexDoajListed = true;
  }
  if (sourceData.printIssn && !existing?.printIssn) {
    patch.printIssn = sourceData.printIssn;
  }
  if (sourceData.electronicIssn && !existing?.electronicIssn) {
    patch.electronicIssn = sourceData.electronicIssn;
  }
  if (
    sourceData.impactFactor !== undefined &&
    (existing?.jcrImpactFactor == null || jcrRefresh)
  ) {
    patch.jcrImpactFactor = sourceData.impactFactor;
  }
  if (
    sourceData.jcrYear !== undefined &&
    (existing?.jcrYear == null || jcrRefresh)
  ) {
    patch.jcrYear = sourceData.jcrYear;
  }
  if (
    sourceData.jcrQuartile &&
    (existing?.jcrQuartile === "NONE" || !existing || jcrRefresh)
  ) {
    patch.jcrQuartile = sourceData.jcrQuartile;
  }
  if (
    sourceData.jcrDisciplines?.length &&
    (!existing?.jcrDisciplines?.length || jcrRefresh)
  ) {
    patch.jcrDisciplines = sourceData.jcrDisciplines;
  }
  if (
    sourceData.jcrCategoryQuartiles?.length &&
    (!existing?.jcrCategoryQuartiles?.length || jcrRefresh)
  ) {
    patch.jcrCategoryQuartiles = sourceData.jcrCategoryQuartiles;
  }
  if (
    sourceData.jcrTotalCitations !== undefined &&
    (existing?.jcrTotalCitations == null || jcrRefresh)
  ) {
    patch.jcrTotalCitations = sourceData.jcrTotalCitations;
  }
  if (sourceData.jcrSourceUrl && !existing?.jcrSourceUrl) {
    patch.jcrSourceUrl = sourceData.jcrSourceUrl;
  }
  const primaryDoajSubject = sourceData.doajSubjects
    ?.split(/[;|]/)
    .map((subject) => subject.trim())
    .find(Boolean);
  if (primaryDoajSubject && !existing?.subjectArea) {
    patch.subjectArea = primaryDoajSubject;
  }
  if (sourceData.aimsScopeUrl && !existing?.aboutSourceUrl) {
    patch.aboutSourceUrl = sourceData.aimsScopeUrl;
  }
  if (sourceData.doajDataVersion && !existing?.doajDataVersion) {
    patch.doajDataVersion = sourceData.doajDataVersion;
  }
  if (sourceData.doajJournalUrl && !existing?.doajJournalUrl) {
    patch.doajJournalUrl = sourceData.doajJournalUrl;
  }
  if (sourceData.doajSubjects && !existing?.doajSubjects) {
    patch.doajSubjects = sourceData.doajSubjects;
  }
  if (sourceData.doajKeywords && !existing?.doajKeywords) {
    patch.doajKeywords = sourceData.doajKeywords;
  }
  if (sourceData.doajAcceptedLanguages && !existing?.doajAcceptedLanguages) {
    patch.doajAcceptedLanguages = sourceData.doajAcceptedLanguages;
  }
  if (sourceData.doajLicense && !existing?.doajLicense) {
    patch.doajLicense = sourceData.doajLicense;
  }
  if (sourceData.doajLicenseTermsUrl && !existing?.doajLicenseTermsUrl) {
    patch.doajLicenseTermsUrl = sourceData.doajLicenseTermsUrl;
  }
  if (sourceData.doajReviewProcess && !existing?.doajReviewProcess) {
    patch.doajReviewProcess = sourceData.doajReviewProcess;
  }
  if (sourceData.doajReviewProcessUrl && !existing?.doajReviewProcessUrl) {
    patch.doajReviewProcessUrl = sourceData.doajReviewProcessUrl;
  }
  if (
    sourceData.doajHasPlagiarismScreening !== undefined &&
    existing?.doajHasPlagiarismScreening == null
  ) {
    patch.doajHasPlagiarismScreening = sourceData.doajHasPlagiarismScreening;
  }
  if (sourceData.doajEditorialBoardUrl && !existing?.doajEditorialBoardUrl) {
    patch.doajEditorialBoardUrl = sourceData.doajEditorialBoardUrl;
  }
  if (
    sourceData.doajAuthorInstructionsUrl &&
    !existing?.doajAuthorInstructionsUrl
  ) {
    patch.doajAuthorInstructionsUrl = sourceData.doajAuthorInstructionsUrl;
  }
  if (
    sourceData.doajAverageWeeksToPublication !== undefined &&
    existing?.doajAverageWeeksToPublication == null
  ) {
    patch.doajAverageWeeksToPublication =
      sourceData.doajAverageWeeksToPublication;
  }
  if (sourceData.doajHasApc !== undefined && existing?.doajHasApc == null) {
    patch.doajHasApc = sourceData.doajHasApc;
  }
  if (sourceData.doajApcAmount && !existing?.doajApcAmount) {
    patch.doajApcAmount = sourceData.doajApcAmount;
  }
  if (sourceData.doajApcInformationUrl && !existing?.doajApcInformationUrl) {
    patch.doajApcInformationUrl = sourceData.doajApcInformationUrl;
  }
  if (
    sourceData.doajHasWaiverPolicy !== undefined &&
    existing?.doajHasWaiverPolicy == null
  ) {
    patch.doajHasWaiverPolicy = sourceData.doajHasWaiverPolicy;
  }
  if (sourceData.doajWaiverPolicyUrl && !existing?.doajWaiverPolicyUrl) {
    patch.doajWaiverPolicyUrl = sourceData.doajWaiverPolicyUrl;
  }
  if (
    sourceData.doajHasOtherFees !== undefined &&
    existing?.doajHasOtherFees == null
  ) {
    patch.doajHasOtherFees = sourceData.doajHasOtherFees;
  }
  if (
    sourceData.doajOtherFeesInformationUrl &&
    !existing?.doajOtherFeesInformationUrl
  ) {
    patch.doajOtherFeesInformationUrl =
      sourceData.doajOtherFeesInformationUrl;
  }
  if (
    sourceData.doajPreservationServices &&
    !existing?.doajPreservationServices
  ) {
    patch.doajPreservationServices = sourceData.doajPreservationServices;
  }
  if (sourceData.scopusStatus && scopusRefresh) {
    patch.scopusIndexStatus = sourceData.scopusStatus;
    patch.scopusCheckedAt = checkedAt;
    patch.scopusSourceUrl = sourceData.scopusSourceUrl;
    patch.scopusDataVersion = sourceData.scopusDataVersion;
  }
  if (sourceData.scopusCoverage && (!existing?.scopusCoverage || scopusRefresh)) {
    patch.scopusCoverage = sourceData.scopusCoverage;
  }
  if (
    sourceData.scopusDiscontinuedTitles &&
    !existing?.scopusDiscontinuedTitles
  ) {
    patch.scopusDiscontinuedTitles = sourceData.scopusDiscontinuedTitles;
  }
  if (sourceData.scopusLanguages && (!existing?.scopusLanguages || scopusRefresh)) {
    patch.scopusLanguages = sourceData.scopusLanguages;
  }
  if (
    sourceData.scopusOpenAccessStatus &&
    !existing?.scopusOpenAccessStatus
  ) {
    patch.scopusOpenAccessStatus = sourceData.scopusOpenAccessStatus;
  }
  if (
    sourceData.scopusSubjectCodes?.length &&
    (!existing?.scopusSubjectCodes?.length || scopusRefresh)
  ) {
    patch.scopusSubjectCodes = sourceData.scopusSubjectCodes;
  }
  if (
    sourceData.scopusSubjectAreas?.length &&
    (!existing?.scopusSubjectAreas?.length || scopusRefresh)
  ) {
    patch.scopusSubjectAreas = sourceData.scopusSubjectAreas;
  }
  if (sourceData.abdcRanking && abdcRefresh) {
    patch.abdcRanking = sourceData.abdcRanking;
    patch.abdcIndexStatus = "VERIFIED";
    patch.abdcCheckedAt = checkedAt;
    patch.abdcSourceUrl = "https://abdc.edu.au/abdc-journal-quality-list/";
    patch.abdcYear = sourceData.abdcYear;
  }
  if (
    sourceData.abdcJournalStartYear !== undefined &&
    (existing?.abdcJournalStartYear == null || abdcRefresh)
  ) {
    patch.abdcJournalStartYear = sourceData.abdcJournalStartYear;
  }
  if (
    sourceData.abdcFieldOfResearch &&
    (!existing?.abdcFieldOfResearch || abdcRefresh)
  ) {
    patch.abdcFieldOfResearch = sourceData.abdcFieldOfResearch;
  }
  // A stored SJR above 100 cannot be a real SJR: the metric is a per-document
  // average citation count. That is a known bad import, not a curated value, so
  // it is repaired regardless of the year.
  const sjrNeedsRepair =
    existing != null &&
    existing.sjrScore != null &&
    existing.sjrScore > 100 &&
    Boolean(existing.sjrSourceUrl?.startsWith("https://www.scimagojr.com/"));
  if (
    sourceData.sjrScore !== undefined &&
    (existing?.sjrScore == null || sjrRefresh || sjrNeedsRepair)
  ) {
    patch.sjrScore = sourceData.sjrScore;
    patch.sjrYear = sourceData.sjrYear;
    patch.sjrSourceUrl = sourceData.sjrSourceUrl;
  }
  if (
    sourceData.sjrQuartile &&
    (existing?.sjrQuartile === "NONE" ||
      !existing ||
      sjrRefresh ||
      sjrNeedsRepair)
  ) {
    patch.sjrQuartile = sourceData.sjrQuartile;
    patch.sjrYear = sourceData.sjrYear;
    patch.sjrSourceUrl = sourceData.sjrSourceUrl;
  }
  if (
    sourceData.scimagoHIndex !== undefined &&
    existing?.scimagoHIndex == null
  ) {
    patch.scimagoHIndex = sourceData.scimagoHIndex;
  }
  if (
    sourceData.scimagoOpenAccess !== undefined &&
    existing?.scimagoOpenAccess == null
  ) {
    patch.scimagoOpenAccess = sourceData.scimagoOpenAccess;
  }
  if (
    sourceData.scimagoOpenAccessDiamond !== undefined &&
    existing?.scimagoOpenAccessDiamond == null
  ) {
    patch.scimagoOpenAccessDiamond = sourceData.scimagoOpenAccessDiamond;
  }
  if (
    sourceData.scimagoCategories?.length &&
    !existing?.scimagoCategories?.length
  ) {
    patch.scimagoCategories = sourceData.scimagoCategories;
  }
  if (sourceData.scimagoAreas?.length && !existing?.scimagoAreas?.length) {
    patch.scimagoAreas = sourceData.scimagoAreas;
  }
  const wosCategories = sourceData.wosCategories?.length
    ? sourceData.wosCategories
    : undefined;
  const wosIndexes = sourceData.wosIndexes?.length
    ? sourceData.wosIndexes
    : undefined;
  if (wosCategories || wosIndexes) {
    if (wosRefresh) {
      patch.wosIndexStatus = "VERIFIED";
      patch.wosCheckedAt = checkedAt;
      patch.wosSourceUrl = "https://mjl.clarivate.com/";
      if (sourceData.wosDataVersion) {
        patch.wosDataVersion = sourceData.wosDataVersion;
      }
      if (wosCategories) patch.wosCategories = wosCategories;
      if (wosIndexes) {
        patch.wosIndexes = wosIndexes;
        patch.wosIndex = primaryWosIndex(wosIndexes);
      }
    }
  }

  return patch;
}
