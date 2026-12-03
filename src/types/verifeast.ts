export type FoodCategory =
  | 'A2 Ghee'
  | 'Raw Honey'
  | 'Spices'
  | 'Cold-Pressed Oils'
  | 'Dairy & Pantry';

export type VerdictStatus = 'Verified Pass' | 'Caution' | 'Failed' | 'Untested';

export interface LabParameter {
  name: string;
  method: string;
  measured: string;
  limit: string;
  passed: boolean;
}

export interface VerifiedSku {
  id: string;
  name: string;
  shortTitle: string;
  category: FoodCategory;
  producer: string;
  origin: string;
  weight: string;
  barcode: string;
  priceInr: number;
  subscriptionDiscountPct: number;
  recommendedCadenceDays: 15 | 30 | 45;
  activeBatchId: string;
  packingDate: string;
  bestBeforeDate: string;
  nablLabName: string;
  nablCertNo: string;
  reportId: string;
  qrVerificationHash: string;
  fssaiLicense: string;
  imageUrl?: string;
  tastingNotes: string;
  labParameters: LabParameter[];
}

export interface LabReportRecord {
  reportId: string;
  brandName: string;
  productName: string;
  barcode: string;
  category: FoodCategory;
  procurementSource: string;
  batchSampled: string;
  testedDate: string;
  nablLab: string;
  nablCertNo: string;
  verdict: VerdictStatus;
  fssaiLicense: string;
  verifeastSkuId?: string;
  summaryFinding: string;
  keyMetrics: LabParameter[];
}

export type IndexEntry = LabReportRecord;

export interface FailWallEntry {
  id: string;
  brandName: string;
  productName: string;
  barcode: string;
  category: FoodCategory;
  batchId: string;
  sampledLocation: string;
  testedDate: string;
  nablLab: string;
  nablCertNo: string;
  reportId: string;
  adulterantsFound: string[];
  failedParameter: string;
  measuredReading: string;
  legalLimit: string;
  explanation: string;
  safeAlternativeSkuId: string;
  labParameters: LabParameter[];
}

export interface RecallNotice {
  recallId: string;
  batchId: string;
  barcode?: string;
  brandName: string;
  productName: string;
  category: FoodCategory;
  issuedDate: string;
  severity: 'High' | 'Advisory';
  reason: string;
  refundAmountInr: number;
  sourceAuthority: string;
}

export interface LiveOpenFoodFactsInfo {
  found: boolean;
  barcode?: string;
  productName?: string;
  brands?: string;
  ingredientsText?: string;
  allergens?: string;
  nutriScore?: string;
  novaGroup?: number;
  imageUrl?: string;
  sourceUrl?: string;
}

export interface GroundedWebSource {
  title: string;
  uri: string;
}

export interface LiveFssaiAlert {
  id: string;
  title: string;
  category: string;
  summary: string;
  adulterantOrIssue: string;
  publishedDate: string;
  sources: GroundedWebSource[];
}

export interface AiIngredientAudit {
  riskLevel: 'Low' | 'Moderate' | 'Elevated';
  flaggedIngredients: string[];
  adulterationRisks: string[];
  assessmentNote: string;
}

export interface PantryItem {
  pantryItemId: string;
  brandName: string;
  productName: string;
  barcode?: string;
  category: FoodCategory | 'Other';
  batchId: string;
  fssaiLicense: string;
  packingDate?: string;
  bestBeforeDate?: string;
  source: 'Scanned' | 'Barcode Lookup' | 'QR Verify' | 'Verifeast Order';
  verdict: VerdictStatus;
  summaryFinding: string;
  addedAt: string;
  matchedSkuId?: string;
  matchedReportId?: string;
  recallId?: string;
  recallRefundClaimed?: boolean;
  recallRefundRef?: string;
}

export interface OrderItemSnapshot {
  skuId: string;
  name: string;
  weight: string;
  quantity: number;
  unitPriceInr: number;
  isSubscription: boolean;
  cadenceDays?: 15 | 30 | 45;
  batchId: string;
  packingDate: string;
  bestBeforeDate: string;
}

export interface OrderRecord {
  orderId: string;
  items: OrderItemSnapshot[];
  subtotalInr: number;
  deliveryFeeInr: number;
  totalInr: number;
  paymentMethod: 'UPI' | 'Card' | 'COD' | 'Razorpay';
  paymentRef?: string;
  bengaluruPincode: string;
  neighbourhood: string;
  deliverySlot: string;
  status: string;
  createdAt: string;
}

export interface SubscriptionRecord {
  subId: string;
  skuId: string;
  productName: string;
  weight: string;
  priceInr: number;
  cadenceDays: 15 | 30 | 45;
  status: 'Active' | 'Paused' | 'Cancelled';
  nextDeliveryDate: string;
  skippedCount: number;
  activeBatchId: string;
  paymentMethodId?: string;
}

export interface UserProfile {
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  householdSize: number;
  defaultPincode: string;
  defaultAddress: string;
  recallAlertsEmail: boolean;
  recallAlertsSms: boolean;
  isAuthenticated: boolean;
}

export interface PaymentMethodRecord {
  methodId: string;
  type: 'UPI' | 'Card';
  label: string;
  upiId?: string;
  cardLast4?: string;
  cardNetwork?: string;
  cardExpiry?: string;
  isDefault: boolean;
}

export interface TransactionRecord {
  txId: string;
  kind: 'Order Payment' | 'Subscription Renewal' | 'Recall Auto-Refund';
  amountInr: number;
  direction: 'Debit' | 'Credit';
  methodLabel: string;
  gatewayRef: string;
  status: string;
  createdAt: string;
}

export interface ExternalCatalogRecord {
  id: string;
  source:
    | 'HuggingFace:PackSense-India'
    | 'Kaggle:BigBasket-Products'
    | 'Kaggle:Indian-Packaged-Foods-2026';
  barcode?: string;
  productName: string;
  brandName: string;
  category: string;
  subCategory?: string;
  quantity?: string;
  priceInr?: number;
  ingredientsText?: string;
  nutriScore?: string;
  novaGroup?: number;
  sourceUrl?: string;
}

export interface ExternalRecallRecord {
  recallNumber: string;
  source: 'openFDA:FoodEnforcement';
  recallingFirm: string;
  productDescription: string;
  reasonForRecall: string;
  classification: string;
  status: string;
  reportDate: string;
  codeInfo?: string;
  distributionPattern?: string;
  category: string;
  sourceUrl: string;
}

export interface DatasetSyncStatus {
  datasetKey: string;
  label: string;
  sourcePlatform: 'Hugging Face' | 'Kaggle' | 'openFDA' | 'Open Food Facts';
  recordCount: number;
  lastSyncedAt: string;
  sourceUrl: string;
}

export interface ScanAnalysisResult {
  extracted: {
    brandName: string;
    productName: string;
    barcode: string;
    category: FoodCategory | 'Other';
    batchId: string;
    fssaiLicense: string;
    packingDate: string;
    bestBeforeDate: string;
    netWeight: string;
    confidenceNote: string;
  };
  verdict: VerdictStatus;
  summaryFinding: string;
  matchedLabReport?: LabReportRecord;
  recallHistory: RecallNotice[];
  liveProductInfo?: LiveOpenFoodFactsInfo;
  externalCatalogMatch?: ExternalCatalogRecord;
  externalRecalls?: ExternalRecallRecord[];
  aiIngredientAudit?: AiIngredientAudit;
  liveSafetySummary?: string;
  liveSafetySources?: GroundedWebSource[];
  alternativeSkus: VerifiedSku[];
}

export interface BatchSafetyTrendPoint {
  reportId: string;
  batchLabel: string;
  testedDate: string;
  sourceAuthority: string;
  productLabel: string;
  verdict: VerdictStatus;
  safetyScore: number;
  checksPassedPct: number;
  recallAlerts: number;
  novaGroup?: number;
  completenessPct?: number;
  isDirectSkuReport: boolean;
}

export interface BatchSafetyTrendResponse {
  skuId: string;
  barcode: string;
  directReportCount: number;
  points: BatchSafetyTrendPoint[];
  methodologyNote: string;
}

export interface LiveReportChartMetric {
  metric: string;
  score: number;
  benchmark: number;
  detail: string;
}

export interface LiveReportNutriment {
  label: string;
  valuePer100g: number;
  unit: string;
}

export interface LiveReportTelemetry {
  reportId: string;
  sourceType: 'openfoodfacts' | 'openfda' | 'nabl';
  fetchedAt: string;
  plainEnglishSummary: string;
  whatItMeansForYou: string;
  offRecord?: {
    found: boolean;
    barcode: string;
    productName?: string;
    brands?: string;
    quantity?: string;
    lastModifiedDate?: string;
    completenessPct?: number;
    novaGroup?: number;
    nutriScore?: string;
    ingredientsText?: string;
    allergens?: string;
    additivesTags?: string[];
    rev?: number;
    sourceUrl: string;
    nutriments?: LiveReportNutriment[];
  };
  fdaRecord?: {
    recallNumber: string;
    recallingFirm: string;
    classification: string;
    status: string;
    reportDate: string;
    distributionPattern?: string;
    reasonForRecall: string;
    codeInfo?: string;
    voluntaryMandated?: string;
    sourceUrl: string;
  };
  chartBreakdown: LiveReportChartMetric[];
}

export interface ComplaintRecord {
  complaintId: string;
  complainantName: string;
  email: string;
  referenceCode?: string;
  issueType: string;
  description: string;
  status: string;
  createdAt: string;
}

export interface PolicyAuthorityLink {
  id: string;
  lawOrAuthority: string;
  citationOrRule: string;
  effectiveDate: string;
  helplineOrContact: string;
  officialUrl: string;
  whatItCovers: string;
}

export interface PolicyAuditCheck {
  id: string;
  category: string;
  ruleCitation: string;
  status: 'Verified Pass' | 'Pending Setup';
  liveMeasuredEvidence: string;
  proofEndpointOrSource: string;
}

export interface GrievanceDeskConfig {
  officerName: string;
  designation: string;
  email: string;
  officeAddress: string;
  updatedAt: string;
}

export interface PolicyAuditResponse {
  auditedAt: string;
  databaseEngine: 'supabase' | 'sqlite';
  liveCounts: {
    verifiedSkus: number;
    labReports: number;
    failWall: number;
    recalls: number;
    externalRecalls: number;
    complaints: number;
    users: number;
    orders: number;
    pantryItems: number;
    subscriptions: number;
  };
  pricingPolicy: {
    freeDeliveryThresholdInr: number;
    flatDeliveryFeeInr: number;
    subscriptionControls: string[];
  };
  grievanceDesk: GrievanceDeskConfig | null;
  darkPatternChecks: PolicyAuditCheck[];
  statutoryProofs: PolicyAuthorityLink[];
}

