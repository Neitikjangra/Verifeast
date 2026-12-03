import type {
  ExternalRecallRecord,
  FailWallEntry,
  LabReportRecord,
  RecallNotice,
  VerifiedSku,
} from '../types/verifeast';

export interface VerifiedTrustBadge {
  id: 'nabl-lab' | 'batch-validated' | 'fssai-checked' | 'recall-protected';
  label: string;
  countDisplay: string;
  sublabel: string;
  targetSection: 'ledger' | 'index' | 'failwall';
}

export interface LiveTrustMetrics {
  verifiedSkuCount: number;
  batchValidatedCount: number;
  fssaiSkuCount: number;
  fssaiReportCount: number;
  totalReportsCount: number;
  passedReportsCount: number;
  nablAccreditedCount: number;
  totalChecksPassed: number;
  recallFeedsCount: number;
  failWallCount: number;
  badges: VerifiedTrustBadge[];
}

const FSSAI_14_REGEX = /^\d{14}$/;
const NABL_REGEX = /nabl|iso\/iec\s*17025|\btc-\d{3,}/i;

export function isNablRecord(labName?: string, certNo?: string): boolean {
  return NABL_REGEX.test(`${labName ?? ''} ${certNo ?? ''}`);
}

export function isValidFssaiLicense(license?: string): boolean {
  return FSSAI_14_REGEX.test((license ?? '').replace(/\s+/g, ''));
}

export function computeLiveTrustMetrics(params: {
  skus: VerifiedSku[];
  reports: LabReportRecord[];
  failWallEntries: FailWallEntry[];
  recalls: RecallNotice[];
  externalRecalls: ExternalRecallRecord[];
}): LiveTrustMetrics {
  const { skus, reports, failWallEntries, recalls, externalRecalls } = params;

  const verifiedSkuCount = skus.length;
  const batchValidatedCount = skus.filter(
    (s) => Boolean(s.activeBatchId?.trim()) && Boolean(s.qrVerificationHash?.trim())
  ).length;

  const fssaiSkuCount = skus.filter((s) =>
    isValidFssaiLicense(s.fssaiLicense)
  ).length;
  const fssaiReportCount = reports.filter((r) =>
    isValidFssaiLicense(r.fssaiLicense)
  ).length;

  const totalReportsCount = reports.length;
  const passedReportsCount = reports.filter(
    (r) => r.verdict === 'Verified Pass'
  ).length;

  const nablSkuIds = new Set(
    skus
      .filter((s) => isNablRecord(s.nablLabName, s.nablCertNo))
      .map((s) => s.reportId)
  );
  const nablReportIds = new Set(
    reports
      .filter((r) => isNablRecord(r.nablLab, r.nablCertNo))
      .map((r) => r.reportId)
  );
  const nablAccreditedCount = new Set([...nablSkuIds, ...nablReportIds]).size;

  const skuChecksPassed = skus.reduce(
    (acc, sku) => acc + sku.labParameters.filter((p) => p.passed).length,
    0
  );
  const linkedReportIds = new Set(skus.map((s) => s.reportId));
  const nonSkuReportChecksPassed = reports
    .filter((r) => !linkedReportIds.has(r.reportId))
    .reduce(
      (acc, rep) => acc + rep.keyMetrics.filter((m) => m.passed).length,
      0
    );
  const totalChecksPassed = skuChecksPassed + nonSkuReportChecksPassed;

  const recallFeedsCount = recalls.length + externalRecalls.length;
  const failWallCount = failWallEntries.length;

  const badges: VerifiedTrustBadge[] = [];

  if (nablAccreditedCount > 0 || totalReportsCount > 0) {
    badges.push({
      id: 'nabl-lab',
      label:
        nablAccreditedCount > 0 ? 'NABL-Accredited' : 'Lab & Registry Verified',
      countDisplay:
        nablAccreditedCount > 0
          ? `${nablAccreditedCount} NABL COA · ${totalReportsCount} Reports`
          : `${passedReportsCount}/${totalReportsCount} Reports Clean`,
      sublabel: `${totalChecksPassed} parameter checks verified`,
      targetSection: 'index',
    });
  }

  if (batchValidatedCount > 0) {
    badges.push({
      id: 'batch-validated',
      label: 'Batch-Validated',
      countDisplay: `${batchValidatedCount} Verified SKUs`,
      sublabel: 'Active lot codes & scannable QR hashes',
      targetSection: 'ledger',
    });
  }

  if (fssaiSkuCount > 0 || fssaiReportCount > 0) {
    badges.push({
      id: 'fssai-checked',
      label: 'FSSAI-Checked',
      countDisplay: `${fssaiSkuCount} SKUs · ${fssaiReportCount} Reports`,
      sublabel: '14-digit FSSAI license & statutory limits',
      targetSection: 'ledger',
    });
  }

  if (recallFeedsCount > 0 || failWallCount > 0) {
    badges.push({
      id: 'recall-protected',
      label: 'Recall-Monitored',
      countDisplay: `${recallFeedsCount} Recall Feeds · ${failWallCount} Flagged`,
      sublabel: 'Live openFDA & FSSAI enforcement watch',
      targetSection: 'failwall',
    });
  }

  return {
    verifiedSkuCount,
    batchValidatedCount,
    fssaiSkuCount,
    fssaiReportCount,
    totalReportsCount,
    passedReportsCount,
    nablAccreditedCount,
    totalChecksPassed,
    recallFeedsCount,
    failWallCount,
    badges,
  };
}
