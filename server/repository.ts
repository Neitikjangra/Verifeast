import crypto from 'node:crypto';
import {
  FAIL_WALL_ENTRIES,
  RECALL_NOTICES,
  VERIFEAST_INDEX,
  VERIFIED_SKUS,
} from '../src/data/verifeastData.ts';
import type {
  ComplaintRecord,
  DatasetSyncStatus,
  ExternalCatalogRecord,
  ExternalRecallRecord,
  FailWallEntry,
  FoodCategory,
  GrievanceDeskConfig,
  LabReportRecord,
  LiveFssaiAlert,
  OrderItemSnapshot,
  OrderRecord,
  PantryItem,
  PaymentMethodRecord,
  RecallNotice,
  SubscriptionRecord,
  TransactionRecord,
  UserProfile,
  VerifiedSku,
} from '../src/types/verifeast.ts';
import {
  deletePantryItem,
  findExternalCatalogMatch,
  getDb,
  getUserProfile,
  insertOrder,
  insertPantryItem,
  insertTransaction,
  listDatasetSyncStatus,
  listExternalRecalls,
  listFailWall,
  listLabReports,
  listLiveFssaiAlerts,
  listOrders,
  listPantryItems,
  listPaymentMethods,
  listRecalls,
  listSubscriptions,
  listTransactions,
  listVerifiedSkus,
  saveLiveFssaiAlerts,
  searchExternalCatalog,
  searchExternalRecalls,
} from './db.ts';
import {
  getSupabaseAdmin,
  getSupabaseAuthClient,
  isPostgrestSchemaMissing,
  isSupabaseAdminConfigured,
} from './supabaseClient.ts';

const EPHEMERAL_OP_SECRET = crypto.randomBytes(32).toString('hex');

function getOperatorSigningSecret(): string {
  return (
    process.env.OPERATOR_TOKEN_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.ADMIN_PASSCODE?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    EPHEMERAL_OP_SECRET
  );
}

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signOperatorToken(ttlMs = 4 * 3600 * 1000): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'operator',
      exp: Date.now() + ttlMs,
      nonce: crypto.randomBytes(12).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOperatorSigningSecret())
    .update(payload)
    .digest('hex');
  return `vf-op-v1.${payload}.${sig}`;
}

export function verifyOperatorToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'vf-op-v1') return false;
  const [, payload, sigHex] = parts;
  if (!payload || !sigHex || !/^[0-9a-f]{64}$/i.test(sigHex)) return false;

  const expectedHex = crypto
    .createHmac('sha256', getOperatorSigningSecret())
    .update(payload)
    .digest('hex');
  const sigBuf = Buffer.from(sigHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'operator' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function sanitizePostgrestToken(input: string): string {
  return input.replace(/[,()*%\\:"'{}]/g, ' ').trim();
}

function throwSupabaseError(
  table: string,
  error: { code?: string; message?: string }
): never {
  if (isPostgrestSchemaMissing(error)) {
    throw Object.assign(
      new Error(
        `Supabase table public.${table} is missing. Run updated supabase/schema.sql in Supabase SQL Editor.`
      ),
      { statusCode: 503 }
    );
  }
  throw new Error(`Supabase ${table} error: ${error.message ?? 'unknown error'}`);
}

function mapSkuRow(r: Record<string, unknown>): VerifiedSku {
  return {
    id: String(r.id),
    name: String(r.name),
    shortTitle: String(r.short_title),
    category: r.category as FoodCategory,
    producer: String(r.producer),
    origin: String(r.origin),
    weight: String(r.weight),
    barcode: String(r.barcode),
    priceInr: Number(r.price_inr),
    subscriptionDiscountPct: Number(r.subscription_discount_pct),
    recommendedCadenceDays: Number(r.recommended_cadence_days) as 15 | 30 | 45,
    activeBatchId: String(r.active_batch_id),
    packingDate: String(r.packing_date),
    bestBeforeDate: String(r.best_before_date),
    nablLabName: String(r.nabl_lab_name),
    nablCertNo: String(r.nabl_cert_no),
    reportId: String(r.report_id),
    qrVerificationHash: String(r.qr_verification_hash),
    fssaiLicense: String(r.fssai_license),
    imageUrl: r.image_url ? String(r.image_url) : undefined,
    tastingNotes: String(r.tasting_notes),
    labParameters:
      typeof r.lab_parameters_json === 'string'
        ? JSON.parse(r.lab_parameters_json)
        : ((r.lab_parameters_json as VerifiedSku['labParameters']) ?? []),
  };
}

function mapReportRow(r: Record<string, unknown>): LabReportRecord {
  return {
    reportId: String(r.report_id),
    brandName: String(r.brand_name),
    productName: String(r.product_name),
    barcode: String(r.barcode),
    category: r.category as FoodCategory,
    procurementSource: String(r.procurement_source),
    batchSampled: String(r.batch_sampled),
    testedDate: String(r.tested_date),
    nablLab: String(r.nabl_lab),
    nablCertNo: String(r.nabl_cert_no),
    verdict: r.verdict as LabReportRecord['verdict'],
    fssaiLicense: String(r.fssai_license),
    verifeastSkuId: r.verifeast_sku_id ? String(r.verifeast_sku_id) : undefined,
    summaryFinding: String(r.summary_finding),
    keyMetrics:
      typeof r.key_metrics_json === 'string'
        ? JSON.parse(r.key_metrics_json)
        : ((r.key_metrics_json as LabReportRecord['keyMetrics']) ?? []),
  };
}

function mapFailWallRow(r: Record<string, unknown>): FailWallEntry {
  return {
    id: String(r.id),
    brandName: String(r.brand_name),
    productName: String(r.product_name),
    barcode: String(r.barcode),
    category: r.category as FoodCategory,
    batchId: String(r.batch_id),
    sampledLocation: String(r.sampled_location),
    testedDate: String(r.tested_date),
    nablLab: String(r.nabl_lab),
    nablCertNo: String(r.nabl_cert_no),
    reportId: String(r.report_id),
    adulterantsFound:
      typeof r.adulterants_json === 'string'
        ? JSON.parse(r.adulterants_json)
        : ((r.adulterants_json as string[]) ?? []),
    failedParameter: String(r.failed_parameter),
    measuredReading: String(r.measured_reading),
    legalLimit: String(r.legal_limit),
    explanation: String(r.explanation),
    safeAlternativeSkuId: String(r.safe_alternative_sku_id),
    labParameters:
      typeof r.lab_parameters_json === 'string'
        ? JSON.parse(r.lab_parameters_json)
        : ((r.lab_parameters_json as FailWallEntry['labParameters']) ?? []),
  };
}

function mapRecallRow(r: Record<string, unknown>): RecallNotice {
  return {
    recallId: String(r.recall_id),
    batchId: String(r.batch_id),
    barcode: r.barcode ? String(r.barcode) : undefined,
    brandName: String(r.brand_name),
    productName: String(r.product_name),
    category: r.category as FoodCategory,
    issuedDate: String(r.issued_date),
    severity: r.severity as 'High' | 'Advisory',
    reason: String(r.reason),
    refundAmountInr: Number(r.refund_amount_inr),
    sourceAuthority: String(r.source_authority),
  };
}

function mapUserRow(r: Record<string, unknown>): UserProfile {
  return {
    userId: String(r.user_id),
    fullName: String(r.full_name),
    email: String(r.email),
    phone: String(r.phone ?? ''),
    householdSize: Number(r.household_size ?? 2),
    defaultPincode: String(r.default_pincode ?? '560038'),
    defaultAddress: String(r.default_address ?? ''),
    recallAlertsEmail: Boolean(r.recall_alerts_email),
    recallAlertsSms: Boolean(r.recall_alerts_sms),
    isAuthenticated: true,
  };
}

function mapPaymentMethodRow(r: Record<string, unknown>): PaymentMethodRecord {
  return {
    methodId: String(r.method_id),
    type: r.type as 'UPI' | 'Card',
    label: String(r.label),
    upiId: r.upi_id ? String(r.upi_id) : undefined,
    cardLast4: r.card_last4 ? String(r.card_last4) : undefined,
    cardNetwork: r.card_network ? String(r.card_network) : undefined,
    cardExpiry: r.card_expiry ? String(r.card_expiry) : undefined,
    isDefault: Boolean(r.is_default),
  };
}

function mapPantryRow(r: Record<string, unknown>): PantryItem {
  return {
    pantryItemId: String(r.pantry_item_id),
    brandName: String(r.brand_name),
    productName: String(r.product_name),
    barcode: r.barcode ? String(r.barcode) : undefined,
    category: r.category as PantryItem['category'],
    batchId: String(r.batch_id),
    fssaiLicense: String(r.fssai_license),
    packingDate: r.packing_date ? String(r.packing_date) : undefined,
    bestBeforeDate: r.best_before_date ? String(r.best_before_date) : undefined,
    source: r.source as PantryItem['source'],
    verdict: r.verdict as PantryItem['verdict'],
    summaryFinding: String(r.summary_finding),
    addedAt: String(r.added_at),
    matchedSkuId: r.matched_sku_id ? String(r.matched_sku_id) : undefined,
    matchedReportId: r.matched_report_id ? String(r.matched_report_id) : undefined,
    recallId: r.recall_id ? String(r.recall_id) : undefined,
    recallRefundClaimed: Boolean(r.recall_refund_claimed),
    recallRefundRef: r.recall_refund_ref ? String(r.recall_refund_ref) : undefined,
  };
}

function mapOrderRow(r: Record<string, unknown>): OrderRecord {
  return {
    orderId: String(r.order_id),
    items:
      typeof r.items_json === 'string'
        ? (JSON.parse(r.items_json) as OrderItemSnapshot[])
        : ((r.items_json as OrderItemSnapshot[]) ?? []),
    subtotalInr: Number(r.subtotal_inr),
    deliveryFeeInr: Number(r.delivery_fee_inr),
    totalInr: Number(r.total_inr),
    paymentMethod: r.payment_method as OrderRecord['paymentMethod'],
    paymentRef: r.payment_ref ? String(r.payment_ref) : undefined,
    bengaluruPincode: String(r.bengaluru_pincode),
    neighbourhood: String(r.neighbourhood),
    deliverySlot: String(r.delivery_slot),
    status: String(r.status),
    createdAt: String(r.created_at),
  };
}

function mapSubscriptionRow(r: Record<string, unknown>): SubscriptionRecord {
  return {
    subId: String(r.sub_id),
    skuId: String(r.sku_id),
    productName: String(r.product_name),
    weight: String(r.weight),
    priceInr: Number(r.price_inr),
    cadenceDays: Number(r.cadence_days) as 15 | 30 | 45,
    status: r.status as SubscriptionRecord['status'],
    nextDeliveryDate: String(r.next_delivery_date),
    skippedCount: Number(r.skipped_count),
    activeBatchId: String(r.active_batch_id),
    paymentMethodId: r.payment_method_id ? String(r.payment_method_id) : undefined,
  };
}

function mapTransactionRow(r: Record<string, unknown>): TransactionRecord {
  return {
    txId: String(r.tx_id),
    kind: r.kind as TransactionRecord['kind'],
    amountInr: Number(r.amount_inr),
    direction: r.direction as 'Debit' | 'Credit',
    methodLabel: String(r.method_label),
    gatewayRef: String(r.gateway_ref),
    status: String(r.status),
    createdAt: String(r.created_at),
  };
}

/* ---------- Public Registry Queries (Supabase Primary + SQLite Fallback) ---------- */

export async function repoListVerifiedSkus(): Promise<VerifiedSku[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('verified_skus').select('*');
    if (error) throwSupabaseError('verified_skus', error);
    const hasStalePlaceholder =
      !data ||
      data.length === 0 ||
      data.some(
        (r) =>
          String((r as Record<string, unknown>).packing_date ?? '') ===
            'Current Retail Lot' ||
          String((r as Record<string, unknown>).tasting_notes ?? '').includes(
            'Arachis hypogaea'
          )
      );
    if (hasStalePlaceholder) {
      const seedRows = VERIFIED_SKUS.map((s) => ({
        id: s.id,
        name: s.name,
        short_title: s.shortTitle,
        category: s.category,
        producer: s.producer,
        origin: s.origin,
        weight: s.weight,
        barcode: s.barcode,
        price_inr: s.priceInr,
        subscription_discount_pct: s.subscriptionDiscountPct,
        recommended_cadence_days: s.recommendedCadenceDays,
        active_batch_id: s.activeBatchId,
        packing_date: s.packingDate,
        best_before_date: s.bestBeforeDate,
        nabl_lab_name: s.nablLabName,
        nabl_cert_no: s.nablCertNo,
        report_id: s.reportId,
        qr_verification_hash: s.qrVerificationHash,
        fssai_license: s.fssaiLicense,
        image_url: s.imageUrl ?? null,
        tasting_notes: s.tastingNotes,
        lab_parameters_json: s.labParameters,
      }));
      const { error: seedErr } = await sb
        .from('verified_skus')
        .upsert(seedRows, { onConflict: 'id' });
      if (seedErr) throwSupabaseError('verified_skus', seedErr);
      const { data: refreshed } = await sb.from('verified_skus').select('*');
      if (refreshed && refreshed.length > 0) {
        return refreshed.map((r) => mapSkuRow(r as Record<string, unknown>));
      }
      return VERIFIED_SKUS;
    }
    return data.map((r) => mapSkuRow(r as Record<string, unknown>));
  }
  return listVerifiedSkus(getDb());
}

export async function repoListLabReports(): Promise<LabReportRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('lab_reports').select('*');
    if (error) throwSupabaseError('lab_reports', error);
    const hasStalePlaceholder =
      !data ||
      data.length === 0 ||
      data.some(
        (r) =>
          String((r as Record<string, unknown>).tested_date ?? '') ===
          'Live Registry'
      );
    if (hasStalePlaceholder) {
      const seedRows = VERIFEAST_INDEX.map((r) => ({
        report_id: r.reportId,
        brand_name: r.brandName,
        product_name: r.productName,
        barcode: r.barcode,
        category: r.category,
        procurement_source: r.procurementSource,
        batch_sampled: r.batchSampled,
        tested_date: r.testedDate,
        nabl_lab: r.nablLab,
        nabl_cert_no: r.nablCertNo,
        verdict: r.verdict,
        fssai_license: r.fssaiLicense,
        verifeast_sku_id: r.verifeastSkuId ?? null,
        summary_finding: r.summaryFinding,
        key_metrics_json: r.keyMetrics,
      }));
      const { error: seedErr } = await sb
        .from('lab_reports')
        .upsert(seedRows, { onConflict: 'report_id' });
      if (seedErr) throwSupabaseError('lab_reports', seedErr);
      const { data: refreshed } = await sb.from('lab_reports').select('*');
      if (refreshed && refreshed.length > 0) {
        return refreshed.map((r) => mapReportRow(r as Record<string, unknown>));
      }
      return VERIFEAST_INDEX;
    }
    return data.map((r) => mapReportRow(r as Record<string, unknown>));
  }
  return listLabReports(getDb());
}

export async function repoListFailWall(): Promise<FailWallEntry[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('fail_wall').select('*');
    if (error) throwSupabaseError('fail_wall', error);
    const hasStaleCopy =
      !data ||
      data.length === 0 ||
      data.some((r) =>
        String((r as Record<string, unknown>).measured_reading ?? '').includes(
          'Class II Ongoing Enforcement Recall'
        )
      );
    if (hasStaleCopy) {
      const seedRows = FAIL_WALL_ENTRIES.map((f) => ({
        id: f.id,
        brand_name: f.brandName,
        product_name: f.productName,
        barcode: f.barcode,
        category: f.category,
        batch_id: f.batchId,
        sampled_location: f.sampledLocation,
        tested_date: f.testedDate,
        nabl_lab: f.nablLab,
        nabl_cert_no: f.nablCertNo,
        report_id: f.reportId,
        adulterants_json: f.adulterantsFound,
        failed_parameter: f.failedParameter,
        measured_reading: f.measuredReading,
        legal_limit: f.legalLimit,
        explanation: f.explanation,
        safe_alternative_sku_id: f.safeAlternativeSkuId,
        lab_parameters_json: f.labParameters,
      }));
      const { error: seedErr } = await sb
        .from('fail_wall')
        .upsert(seedRows, { onConflict: 'id' });
      if (seedErr) throwSupabaseError('fail_wall', seedErr);
      const { data: refreshed } = await sb.from('fail_wall').select('*');
      if (refreshed && refreshed.length > 0) {
        return refreshed.map((r) => mapFailWallRow(r as Record<string, unknown>));
      }
      return FAIL_WALL_ENTRIES;
    }
    return data.map((r) => mapFailWallRow(r as Record<string, unknown>));
  }
  return listFailWall(getDb());
}

export async function repoListRecalls(): Promise<RecallNotice[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('recalls').select('*');
    if (error) throwSupabaseError('recalls', error);
    if (!data || data.length === 0) {
      const seedRows = RECALL_NOTICES.map((rec) => ({
        recall_id: rec.recallId,
        batch_id: rec.batchId,
        barcode: rec.barcode ?? null,
        brand_name: rec.brandName,
        product_name: rec.productName,
        category: rec.category,
        issued_date: rec.issuedDate,
        severity: rec.severity,
        reason: rec.reason,
        refund_amount_inr: rec.refundAmountInr,
        source_authority: rec.sourceAuthority,
      }));
      const { error: seedErr } = await sb
        .from('recalls')
        .upsert(seedRows, { onConflict: 'recall_id' });
      if (seedErr) throwSupabaseError('recalls', seedErr);
      return RECALL_NOTICES;
    }
    return data.map((r) => mapRecallRow(r as Record<string, unknown>));
  }
  return listRecalls(getDb());
}

export async function repoListDatasetSyncStatus(): Promise<DatasetSyncStatus[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('dataset_sync_meta')
      .select('*')
      .order('dataset_key', { ascending: true });
    if (error) throwSupabaseError('dataset_sync_meta', error);
    return (data ?? []).map((r) => ({
      datasetKey: String(r.dataset_key),
      label: String(r.label),
      sourcePlatform: String(r.source_platform) as DatasetSyncStatus['sourcePlatform'],
      recordCount: Number(r.record_count),
      lastSyncedAt: String(r.last_synced_at),
      sourceUrl: String(r.source_url),
    }));
  }
  return process.env.VERCEL ? [] : listDatasetSyncStatus(getDb());
}

export async function repoListExternalRecalls(limit = 12): Promise<ExternalRecallRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('external_recalls')
      .select('*')
      .order('report_date', { ascending: false })
      .limit(limit);
    if (error) throwSupabaseError('external_recalls', error);
    return (data ?? []).map((r) => ({
      recallNumber: String(r.recall_number),
      source: 'openFDA:FoodEnforcement',
      recallingFirm: String(r.recalling_firm),
      productDescription: String(r.product_description),
      reasonForRecall: String(r.reason_for_recall),
      classification: String(r.classification),
      status: String(r.status),
      reportDate: String(r.report_date),
      codeInfo: r.code_info ? String(r.code_info) : undefined,
      distributionPattern: r.distribution_pattern ? String(r.distribution_pattern) : undefined,
      category: String(r.category),
      sourceUrl: String(r.source_url),
    }));
  }
  return process.env.VERCEL ? [] : listExternalRecalls(getDb(), limit);
}

export async function repoSearchExternalRecalls(opts: {
  query?: string;
  brandName?: string;
  productName?: string;
}): Promise<ExternalRecallRecord[]> {
  const sb = getSupabaseAdmin();
  const all = await repoListExternalRecalls(60);
  if (!sb && all.length === 0 && !process.env.VERCEL) {
    return searchExternalRecalls(getDb(), opts);
  }
  const genericWords = new Set([
    'powder', 'pack', 'india', 'food', 'foods', 'pure', 'product', 'products',
    'spice', 'spices', 'chilli', 'chili', 'turmeric', 'pepper', 'mustard',
    'sesame', 'coconut', 'groundnut', 'oil', 'oils', 'jaggery', 'ragi',
    'salt', 'black', 'red', 'cold', 'pressed', 'virgin', 'masala', 'organic',
    'natural', 'brand', 'agro', 'flour', 'rice', 'ltd', 'pvt', 'llc', 'inc',
    'mills', 'sugar', 'green', 'retail', 'consumer', 'simply', 'better',
  ]);
  const rawBrand = (opts.brandName ?? '').trim().toLowerCase();
  const brandTokens =
    rawBrand && rawBrand !== 'unknown brand' && rawBrand !== 'retail brand'
      ? rawBrand.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !genericWords.has(w))
      : [];
  const otherText = `${opts.productName ?? ''} ${opts.query ?? ''}`.toLowerCase();
  const specificTokens = Array.from(
    new Set([
      ...brandTokens,
      ...otherText
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !genericWords.has(w) && !/^\d+$/.test(w)),
    ])
  );
  if (specificTokens.length === 0) return [];
  const matchesWord = (hay: string, tok: string) => {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(hay);
  };
  return all
    .filter((rec) => {
      const hay = `${rec.recallingFirm} ${rec.productDescription} ${rec.reasonForRecall}`;
      if (brandTokens.length > 0) {
        return brandTokens.some((tok) => matchesWord(hay, tok));
      }
      return specificTokens.some((tok) => matchesWord(hay, tok));
    })
    .slice(0, 4);
}

export async function repoSearchExternalCatalog(
  query: string,
  limit = 15
): Promise<ExternalCatalogRecord[]> {
  const clean = sanitizePostgrestToken(query);
  if (!clean) return [];
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('external_catalog')
      .select('*')
      .or(`barcode.eq.${clean},product_name.ilike.%${clean}%,brand_name.ilike.%${clean}%`)
      .limit(limit);
    if (error) {
      if (isPostgrestSchemaMissing(error)) {
        return [];
      }
      throwSupabaseError('external_catalog', error);
    }
    return (data ?? []).map((r) => ({
      id: String(r.id),
      source: String(r.source) as ExternalCatalogRecord['source'],
      barcode: r.barcode ? String(r.barcode) : undefined,
      productName: String(r.product_name),
      brandName: String(r.brand_name),
      category: String(r.category),
      subCategory: r.sub_category ? String(r.sub_category) : undefined,
      quantity: r.quantity ? String(r.quantity) : undefined,
      priceInr: typeof r.price_inr === 'number' ? r.price_inr : undefined,
      ingredientsText: r.ingredients_text ? String(r.ingredients_text) : undefined,
      nutriScore: r.nutri_score ? String(r.nutri_score) : undefined,
      novaGroup: typeof r.nova_group === 'number' ? r.nova_group : undefined,
      sourceUrl: r.source_url ? String(r.source_url) : undefined,
    }));
  }
  return process.env.VERCEL ? [] : searchExternalCatalog(getDb(), query, limit);
}

export async function repoFindExternalCatalogMatch(opts: {
  barcode?: string;
  brandName?: string;
  productName?: string;
  query?: string;
}): Promise<ExternalCatalogRecord | undefined> {
  const sb = getSupabaseAdmin();
  const cleanCode = (opts.barcode ?? '').replace(/\D/g, '');
  if (sb) {
    if (cleanCode) {
      const { data, error } = await sb
        .from('external_catalog')
        .select('*')
        .eq('barcode', cleanCode)
        .limit(1);
      if (error) {
        if (isPostgrestSchemaMissing(error)) {
          return undefined;
        }
        throwSupabaseError('external_catalog', error);
      }
      if (data && data.length > 0) {
        const r = data[0];
        return {
          id: String(r.id),
          source: String(r.source) as ExternalCatalogRecord['source'],
          barcode: r.barcode ? String(r.barcode) : undefined,
          productName: String(r.product_name),
          brandName: String(r.brand_name),
          category: String(r.category),
          subCategory: r.sub_category ? String(r.sub_category) : undefined,
          quantity: r.quantity ? String(r.quantity) : undefined,
          priceInr: typeof r.price_inr === 'number' ? r.price_inr : undefined,
          ingredientsText: r.ingredients_text ? String(r.ingredients_text) : undefined,
          nutriScore: r.nutri_score ? String(r.nutri_score) : undefined,
          novaGroup: typeof r.nova_group === 'number' ? r.nova_group : undefined,
          sourceUrl: r.source_url ? String(r.source_url) : undefined,
        };
      }
    }
    const term = (opts.query || opts.productName || opts.brandName || '').trim();
    if (term && term.length >= 3 && term !== 'Unknown Brand') {
      const rows = await repoSearchExternalCatalog(term, 1);
      if (rows.length > 0) return rows[0];
    }
    return undefined;
  }
  const term = (opts.query || opts.productName || opts.brandName || '').trim();
  if (term && term.length >= 3 && term !== 'Unknown Brand') {
    const rows = await repoSearchExternalCatalog(term, 1);
    if (rows.length > 0) return rows[0];
  }
  return process.env.VERCEL ? undefined : findExternalCatalogMatch(getDb(), opts);
}

export async function repoListLiveFssaiAlerts(): Promise<LiveFssaiAlert[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('live_fssai_alerts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(8);
    if (error) {
      if (isPostgrestSchemaMissing(error)) {
        return [];
      }
      throwSupabaseError('live_fssai_alerts', error);
    }
    return (data ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      category: String(r.category),
      summary: String(r.summary),
      adulterantOrIssue: String(r.adulterant_or_issue),
      publishedDate: String(r.published_date),
      sources:
        typeof r.sources_json === 'string'
          ? JSON.parse(r.sources_json)
          : ((r.sources_json as LiveFssaiAlert['sources']) ?? []),
    }));
  }
  return process.env.VERCEL ? [] : listLiveFssaiAlerts(getDb());
}

export async function repoSaveLiveFssaiAlerts(alerts: LiveFssaiAlert[]): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    if (alerts.length === 0) return;
    const { error } = await sb.from('live_fssai_alerts').upsert(
      alerts.map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        summary: a.summary,
        adulterant_or_issue: a.adulterantOrIssue,
        published_date: a.publishedDate,
        sources_json: a.sources,
      })),
      { onConflict: 'id' }
    );
    if (error) throwSupabaseError('live_fssai_alerts', error);
    return;
  }
  saveLiveFssaiAlerts(getDb(), alerts);
}

/* ---------- Customer Auth (Supabase Auth Primary + Scrypt Fallback) ---------- */

export async function repoResolveUserIdFromBearer(
  authHeader: string | undefined
): Promise<string | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return null;
    const uid = data.user.id;
    const { data: existing } = await sb
      .from('users')
      .select('user_id')
      .eq('user_id', uid)
      .maybeSingle();
    if (!existing && data.user.email) {
      const emailLower = data.user.email.toLowerCase();
      const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
      // Clear any stale legacy row holding the same email under a different user_id
      await sb
        .from('users')
        .delete()
        .eq('email', emailLower)
        .neq('user_id', uid);
      const { error: syncErr } = await sb.from('users').upsert(
        {
          user_id: uid,
          full_name: String(meta.full_name || emailLower.split('@')[0]),
          email: emailLower,
          phone: String(meta.phone || ''),
          password_hash: 'supabase-auth-managed',
          household_size: 2,
          default_pincode: String(meta.default_pincode || '560038'),
          default_address: String(meta.default_address || ''),
          recall_alerts_email: 1,
          recall_alerts_sms: 1,
          created_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (syncErr) {
        console.warn('Supabase user profile auto-sync warning:', syncErr.message);
      }
    }
    return uid;
  }

  // Local SQLite session fallback only when Supabase is not configured
  const db = getDb();
  const row = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?')
    .get(token) as { user_id: string; expires_at: number } | undefined;
  if (row && row.expires_at > Date.now()) {
    return row.user_id;
  }
  return null;
}

export async function repoRegisterCustomer(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  defaultPincode: string;
  defaultAddress: string;
}): Promise<{ userId: string; token: string }> {
  const sbAdmin = getSupabaseAdmin();
  const sbAuth = getSupabaseAuthClient();

  if (sbAdmin && sbAuth) {
    const { data: created, error: createErr } = await sbAdmin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: {
        full_name: input.fullName,
        phone: input.phone,
        default_pincode: input.defaultPincode,
        default_address: input.defaultAddress,
      },
    });
    if (createErr || !created.user) {
      const msg = createErr?.message ?? 'Unable to create Supabase account.';
      throw Object.assign(new Error(msg), {
        statusCode: msg.toLowerCase().includes('already') ? 409 : 400,
      });
    }

    const userId = created.user.id;
    const emailLower = input.email.toLowerCase();
    await sbAdmin
      .from('users')
      .delete()
      .eq('email', emailLower)
      .neq('user_id', userId);
    const { error: profErr } = await sbAdmin.from('users').upsert(
      {
        user_id: userId,
        full_name: input.fullName,
        email: emailLower,
        phone: input.phone,
        password_hash: 'supabase-auth-managed',
        household_size: 2,
        default_pincode: input.defaultPincode,
        default_address: input.defaultAddress,
        recall_alerts_email: 1,
        recall_alerts_sms: 1,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (profErr) {
      throw new Error(`Failed saving profile record: ${profErr.message}`);
    }

    const { data: signedIn, error: signInErr } = await sbAuth.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });
    if (signInErr || !signedIn.session?.access_token) {
      throw new Error(signInErr?.message ?? 'Account created, but session initialization failed.');
    }
    return { userId, token: signedIn.session.access_token };
  }

  // Local SQLite fallback
  const db = getDb();
  const existing = db.prepare('SELECT user_id FROM users WHERE email = ?').get(input.email);
  if (existing) {
    throw Object.assign(new Error('An account with this email already exists.'), {
      statusCode: 409,
    });
  }
  const userId = `usr-${Date.now()}`;
  const passwordHash = hashSecret(input.password);
  db.prepare(`
    INSERT INTO users (
      user_id, full_name, email, phone, password_hash, household_size,
      default_pincode, default_address, recall_alerts_email, recall_alerts_sms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    input.fullName,
    input.email,
    input.phone,
    passwordHash,
    2,
    input.defaultPincode,
    input.defaultAddress,
    1,
    1,
    new Date().toISOString()
  );
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    Date.now() + 7 * 86400000
  );
  return { userId, token };
}

export async function repoLoginCustomer(input: {
  email: string;
  password: string;
}): Promise<{ userId: string; token: string }> {
  const sbAdmin = getSupabaseAdmin();
  const sbAuth = getSupabaseAuthClient();

  if (sbAdmin && sbAuth) {
    const firstTry = await sbAuth.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });
    if (!firstTry.error && firstTry.data.session?.access_token && firstTry.data.user) {
      // Ensure public.users row exists for this Supabase Auth user
      const uid = firstTry.data.user.id;
      const emailLower = (firstTry.data.user.email || input.email).toLowerCase();
      const { data: existingProf } = await sbAdmin
        .from('users')
        .select('user_id')
        .eq('user_id', uid)
        .maybeSingle();
      if (!existingProf) {
        const meta = (firstTry.data.user.user_metadata ?? {}) as Record<string, unknown>;
        await sbAdmin.from('users').upsert(
          {
            user_id: uid,
            full_name: String(meta.full_name || emailLower.split('@')[0]),
            email: emailLower,
            phone: String(meta.phone || ''),
            password_hash: 'supabase-auth-managed',
            household_size: 2,
            default_pincode: String(meta.default_pincode || '560038'),
            default_address: String(meta.default_address || ''),
            recall_alerts_email: 1,
            recall_alerts_sms: 1,
            created_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );
      }
      return {
        userId: uid,
        token: firstTry.data.session.access_token,
      };
    }

    // Check legacy public.users password_hash migration strategy
    const { data: legacyUser } = await sbAdmin
      .from('users')
      .select('user_id, full_name, password_hash')
      .eq('email', input.email)
      .maybeSingle();

    if (
      legacyUser &&
      legacyUser.password_hash &&
      verifySecret(input.password, String(legacyUser.password_hash))
    ) {
      await sbAdmin.auth.admin.createUser({
        email: input.email,
        password: input.password,
        email_confirm: true,
        user_metadata: { full_name: legacyUser.full_name },
      });
      const migrated = await sbAuth.auth.signInWithPassword({
        email: input.email,
        password: input.password,
      });
      if (!migrated.error && migrated.data.session?.access_token && migrated.data.user) {
        return {
          userId: migrated.data.user.id,
          token: migrated.data.session.access_token,
        };
      }
    }

    throw Object.assign(new Error('Invalid email or password.'), { statusCode: 401 });
  }

  // Local SQLite fallback
  const db = getDb();
  const userRow = db
    .prepare('SELECT user_id, password_hash FROM users WHERE email = ?')
    .get(input.email) as { user_id: string; password_hash: string | null } | undefined;

  if (!userRow || !userRow.password_hash || !verifySecret(input.password, userRow.password_hash)) {
    throw Object.assign(new Error('Invalid email or password.'), { statusCode: 401 });
  }

  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userRow.user_id,
    Date.now() + 7 * 86400000
  );
  return { userId: userRow.user_id, token };
}

export async function repoLogoutCustomer(authHeader: string | undefined): Promise<void> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice(7).trim();
  if (!token) return;
  if (!isSupabaseAdminConfigured()) {
    getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
}

export async function repoRequestPasswordReset(
  email: string,
  redirectTo?: string
): Promise<boolean> {
  const sbAuth = getSupabaseAuthClient();
  if (!sbAuth) return false;
  const { error } = await sbAuth.auth.resetPasswordForEmail(email, { redirectTo });
  return !error;
}

/* ---------- Customer Data Queries & Mutations (Supabase Primary + SQLite Fallback) ---------- */

export async function repoGetUserProfile(userId: string): Promise<UserProfile | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('users')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throwSupabaseError('users', error);
    return data ? mapUserRow(data as Record<string, unknown>) : null;
  }
  return process.env.VERCEL ? null : getUserProfile(getDb(), userId);
}

export async function repoUpdateUserProfile(
  userId: string,
  patch: {
    fullName: string;
    phone: string;
    householdSize: number;
    defaultPincode: string;
    defaultAddress: string;
    recallAlertsEmail: boolean;
    recallAlertsSms: boolean;
  }
): Promise<UserProfile | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('users')
      .update({
        full_name: patch.fullName,
        phone: patch.phone,
        household_size: patch.householdSize,
        default_pincode: patch.defaultPincode,
        default_address: patch.defaultAddress,
        recall_alerts_email: patch.recallAlertsEmail ? 1 : 0,
        recall_alerts_sms: patch.recallAlertsSms ? 1 : 0,
      })
      .eq('user_id', userId);
    if (error) throwSupabaseError('users', error);
    return repoGetUserProfile(userId);
  }
  const db = getDb();
  db.prepare(`
    UPDATE users SET
      full_name = ?, phone = ?, household_size = ?, default_pincode = ?,
      default_address = ?, recall_alerts_email = ?, recall_alerts_sms = ?
    WHERE user_id = ?
  `).run(
    patch.fullName,
    patch.phone,
    patch.householdSize,
    patch.defaultPincode,
    patch.defaultAddress,
    patch.recallAlertsEmail ? 1 : 0,
    patch.recallAlertsSms ? 1 : 0,
    userId
  );
  return getUserProfile(db, userId);
}

export async function repoListPaymentMethods(userId: string): Promise<PaymentMethodRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('payment_methods')
      .select('*')
      .eq('user_id', userId)
      .order('is_default', { ascending: false });
    if (error) throwSupabaseError('payment_methods', error);
    return (data ?? []).map((r) => mapPaymentMethodRow(r as Record<string, unknown>));
  }
  return process.env.VERCEL ? [] : listPaymentMethods(getDb(), userId);
}

export async function repoAddPaymentMethod(
  userId: string,
  pm: PaymentMethodRecord
): Promise<PaymentMethodRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    if (pm.isDefault) {
      const { error: resetErr } = await sb
        .from('payment_methods')
        .update({ is_default: 0 })
        .eq('user_id', userId);
      if (resetErr) throwSupabaseError('payment_methods', resetErr);
    }
    const { error } = await sb.from('payment_methods').insert({
      method_id: pm.methodId,
      user_id: userId,
      type: pm.type,
      label: pm.label,
      upi_id: pm.upiId ?? null,
      card_last4: pm.cardLast4 ?? null,
      card_network: pm.cardNetwork ?? null,
      card_expiry: pm.cardExpiry ?? null,
      is_default: pm.isDefault ? 1 : 0,
    });
    if (error) throwSupabaseError('payment_methods', error);
    return repoListPaymentMethods(userId);
  }
  const db = getDb();
  if (pm.isDefault) {
    db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(userId);
  }
  db.prepare(`
    INSERT INTO payment_methods (
      method_id, user_id, type, label, upi_id, card_last4, card_network, card_expiry, is_default
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    pm.methodId,
    userId,
    pm.type,
    pm.label,
    pm.upiId ?? null,
    pm.cardLast4 ?? null,
    pm.cardNetwork ?? null,
    pm.cardExpiry ?? null,
    pm.isDefault ? 1 : 0
  );
  return listPaymentMethods(db, userId);
}

export async function repoSetDefaultPaymentMethod(
  userId: string,
  methodId: string
): Promise<PaymentMethodRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error: e1 } = await sb
      .from('payment_methods')
      .update({ is_default: 0 })
      .eq('user_id', userId);
    if (e1) throwSupabaseError('payment_methods', e1);
    const { error: e2 } = await sb
      .from('payment_methods')
      .update({ is_default: 1 })
      .eq('method_id', methodId)
      .eq('user_id', userId);
    if (e2) throwSupabaseError('payment_methods', e2);
    return repoListPaymentMethods(userId);
  }
  const db = getDb();
  db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(userId);
  db.prepare(
    'UPDATE payment_methods SET is_default = 1 WHERE method_id = ? AND user_id = ?'
  ).run(methodId, userId);
  return listPaymentMethods(db, userId);
}

export async function repoDeletePaymentMethod(
  userId: string,
  methodId: string
): Promise<PaymentMethodRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('payment_methods')
      .delete()
      .eq('method_id', methodId)
      .eq('user_id', userId);
    if (error) throwSupabaseError('payment_methods', error);
    return repoListPaymentMethods(userId);
  }
  const db = getDb();
  db.prepare('DELETE FROM payment_methods WHERE method_id = ? AND user_id = ?').run(
    methodId,
    userId
  );
  return listPaymentMethods(db, userId);
}

export async function repoListPantryItems(userId: string): Promise<PantryItem[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('pantry_items')
      .select('*')
      .eq('user_id', userId)
      .order('added_at', { ascending: false });
    if (error) throwSupabaseError('pantry_items', error);
    return (data ?? []).map((r) => mapPantryRow(r as Record<string, unknown>));
  }
  return process.env.VERCEL ? [] : listPantryItems(getDb(), userId);
}

export async function repoInsertPantryItem(
  userId: string,
  item: PantryItem
): Promise<PantryItem[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('pantry_items').insert({
      pantry_item_id: item.pantryItemId,
      user_id: userId,
      brand_name: item.brandName,
      product_name: item.productName,
      barcode: item.barcode ?? null,
      category: item.category,
      batch_id: item.batchId,
      fssai_license: item.fssaiLicense,
      packing_date: item.packingDate ?? null,
      best_before_date: item.bestBeforeDate ?? null,
      source: item.source,
      verdict: item.verdict,
      summary_finding: item.summaryFinding,
      added_at: item.addedAt,
      matched_sku_id: item.matchedSkuId ?? null,
      matched_report_id: item.matchedReportId ?? null,
      recall_id: item.recallId ?? null,
      recall_refund_claimed: item.recallRefundClaimed ? 1 : 0,
      recall_refund_ref: item.recallRefundRef ?? null,
    });
    if (error) throwSupabaseError('pantry_items', error);
    return repoListPantryItems(userId);
  }
  const db = getDb();
  insertPantryItem(db, item, userId);
  return listPantryItems(db, userId);
}

export async function repoDeletePantryItem(
  userId: string,
  pantryItemId: string
): Promise<PantryItem[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('pantry_items')
      .delete()
      .eq('pantry_item_id', pantryItemId)
      .eq('user_id', userId);
    if (error) throwSupabaseError('pantry_items', error);
    return repoListPantryItems(userId);
  }
  const db = getDb();
  deletePantryItem(db, pantryItemId, userId);
  return listPantryItems(db, userId);
}

export async function repoMarkPantryRecallClaimed(
  userId: string,
  pantryItemId: string,
  refundRef: string
): Promise<PantryItem[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('pantry_items')
      .update({ recall_refund_claimed: 1, recall_refund_ref: refundRef })
      .eq('pantry_item_id', pantryItemId)
      .eq('user_id', userId);
    if (error) throwSupabaseError('pantry_items', error);
    return repoListPantryItems(userId);
  }
  const db = getDb();
  db.prepare(
    'UPDATE pantry_items SET recall_refund_claimed = 1, recall_refund_ref = ? WHERE pantry_item_id = ? AND user_id = ?'
  ).run(refundRef, pantryItemId, userId);
  return listPantryItems(db, userId);
}

export async function repoListOrders(userId: string): Promise<OrderRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('orders')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throwSupabaseError('orders', error);
    return (data ?? []).map((r) => mapOrderRow(r as Record<string, unknown>));
  }
  return process.env.VERCEL ? [] : listOrders(getDb(), userId);
}

export async function repoInsertOrder(
  userId: string,
  order: OrderRecord
): Promise<OrderRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('orders').insert({
      order_id: order.orderId,
      user_id: userId,
      items_json: order.items,
      subtotal_inr: order.subtotalInr,
      delivery_fee_inr: order.deliveryFeeInr,
      total_inr: order.totalInr,
      payment_method: order.paymentMethod,
      payment_ref: order.paymentRef ?? null,
      bengaluru_pincode: order.bengaluruPincode,
      neighbourhood: order.neighbourhood,
      delivery_slot: order.deliverySlot,
      status: order.status,
      created_at: order.createdAt,
    });
    if (error) throwSupabaseError('orders', error);
    return repoListOrders(userId);
  }
  const db = getDb();
  insertOrder(db, order, userId);
  return listOrders(db, userId);
}

export async function repoListSubscriptions(userId: string): Promise<SubscriptionRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId);
    if (error) throwSupabaseError('subscriptions', error);
    return (data ?? []).map((r) => mapSubscriptionRow(r as Record<string, unknown>));
  }
  return process.env.VERCEL ? [] : listSubscriptions(getDb(), userId);
}

export async function repoInsertSubscription(
  userId: string,
  sub: SubscriptionRecord
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('subscriptions').insert({
      sub_id: sub.subId,
      user_id: userId,
      sku_id: sub.skuId,
      product_name: sub.productName,
      weight: sub.weight,
      price_inr: sub.priceInr,
      cadence_days: sub.cadenceDays,
      status: sub.status,
      next_delivery_date: sub.nextDeliveryDate,
      skipped_count: sub.skippedCount,
      active_batch_id: sub.activeBatchId,
      payment_method_id: sub.paymentMethodId ?? null,
    });
    if (error) throwSupabaseError('subscriptions', error);
    return;
  }
  getDb()
    .prepare(`
      INSERT INTO subscriptions (
        sub_id, user_id, sku_id, product_name, weight, price_inr, cadence_days,
        status, next_delivery_date, skipped_count, active_batch_id, payment_method_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      sub.subId,
      userId,
      sub.skuId,
      sub.productName,
      sub.weight,
      sub.priceInr,
      sub.cadenceDays,
      sub.status,
      sub.nextDeliveryDate,
      sub.skippedCount,
      sub.activeBatchId,
      sub.paymentMethodId ?? null
    );
}

export async function repoUpdateSubscription(
  userId: string,
  subId: string,
  patch: Partial<{
    status: SubscriptionRecord['status'];
    skippedCount: number;
    nextDeliveryDate: string;
    cadenceDays: 15 | 30 | 45;
    paymentMethodId: string;
  }>
): Promise<SubscriptionRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const payload: Record<string, unknown> = {};
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.skippedCount !== undefined) payload.skipped_count = patch.skippedCount;
    if (patch.nextDeliveryDate !== undefined) payload.next_delivery_date = patch.nextDeliveryDate;
    if (patch.cadenceDays !== undefined) payload.cadence_days = patch.cadenceDays;
    if (patch.paymentMethodId !== undefined) payload.payment_method_id = patch.paymentMethodId;
    const { error } = await sb
      .from('subscriptions')
      .update(payload)
      .eq('sub_id', subId)
      .eq('user_id', userId);
    if (error) throwSupabaseError('subscriptions', error);
    return repoListSubscriptions(userId);
  }
  const db = getDb();
  if (patch.skippedCount !== undefined && patch.nextDeliveryDate !== undefined) {
    db.prepare(
      'UPDATE subscriptions SET skipped_count = ?, next_delivery_date = ? WHERE sub_id = ? AND user_id = ?'
    ).run(patch.skippedCount, patch.nextDeliveryDate, subId, userId);
  } else if (patch.status !== undefined) {
    db.prepare(
      'UPDATE subscriptions SET status = ? WHERE sub_id = ? AND user_id = ?'
    ).run(patch.status, subId, userId);
  } else if (patch.cadenceDays !== undefined && patch.nextDeliveryDate !== undefined) {
    db.prepare(
      'UPDATE subscriptions SET cadence_days = ?, next_delivery_date = ? WHERE sub_id = ? AND user_id = ?'
    ).run(patch.cadenceDays, patch.nextDeliveryDate, subId, userId);
  } else if (patch.paymentMethodId !== undefined) {
    db.prepare(
      'UPDATE subscriptions SET payment_method_id = ? WHERE sub_id = ? AND user_id = ?'
    ).run(patch.paymentMethodId, subId, userId);
  }
  return listSubscriptions(db, userId);
}

export async function repoListTransactions(userId: string): Promise<TransactionRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throwSupabaseError('transactions', error);
    return (data ?? []).map((r) => mapTransactionRow(r as Record<string, unknown>));
  }
  return process.env.VERCEL ? [] : listTransactions(getDb(), userId);
}

export async function repoInsertTransaction(
  userId: string,
  tx: TransactionRecord
): Promise<TransactionRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('transactions').insert({
      tx_id: tx.txId,
      user_id: userId,
      kind: tx.kind,
      amount_inr: tx.amountInr,
      direction: tx.direction,
      method_label: tx.methodLabel,
      gateway_ref: tx.gatewayRef,
      status: tx.status,
      created_at: tx.createdAt,
    });
    if (error) throwSupabaseError('transactions', error);
    return repoListTransactions(userId);
  }
  const db = getDb();
  insertTransaction(db, userId, tx);
  return listTransactions(db, userId);
}

/* ---------- Operator Lab Publisher, Recall Issuer & Config ---------- */

export async function repoGetOperatorPasscodeHash(): Promise<string | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('operator_config')
      .select('value')
      .eq('key', 'passcode_hash')
      .maybeSingle();
    if (error) {
      if (isPostgrestSchemaMissing(error)) {
        return null;
      }
      throwSupabaseError('operator_config', error);
    }
    return data?.value ? String(data.value) : null;
  }
  if (process.env.VERCEL) return null;
  const row = getDb()
    .prepare("SELECT value FROM operator_config WHERE key = 'passcode_hash'")
    .get() as { value: string } | undefined;
  return row?.value ?? null;
}

export async function repoSetOperatorPasscodeHash(hash: string): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('operator_config')
      .upsert({ key: 'passcode_hash', value: hash }, { onConflict: 'key' });
    if (error) throwSupabaseError('operator_config', error);
    return;
  }
  getDb()
    .prepare("INSERT OR REPLACE INTO operator_config (key, value) VALUES ('passcode_hash', ?)")
    .run(hash);
}

export async function repoPublishLabReport(
  report: LabReportRecord,
  failWallEntry?: FailWallEntry
): Promise<{ index: LabReportRecord[]; failWall: FailWallEntry[] }> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error: repErr } = await sb.from('lab_reports').upsert(
      {
        report_id: report.reportId,
        brand_name: report.brandName,
        product_name: report.productName,
        barcode: report.barcode,
        category: report.category,
        procurement_source: report.procurementSource,
        batch_sampled: report.batchSampled,
        tested_date: report.testedDate,
        nabl_lab: report.nablLab,
        nabl_cert_no: report.nablCertNo,
        verdict: report.verdict,
        fssai_license: report.fssaiLicense,
        verifeast_sku_id: report.verifeastSkuId ?? null,
        summary_finding: report.summaryFinding,
        key_metrics_json: report.keyMetrics,
      },
      { onConflict: 'report_id' }
    );
    if (repErr) throwSupabaseError('lab_reports', repErr);

    if (failWallEntry) {
      const { error: fwErr } = await sb.from('fail_wall').upsert(
        {
          id: failWallEntry.id,
          brand_name: failWallEntry.brandName,
          product_name: failWallEntry.productName,
          barcode: failWallEntry.barcode,
          category: failWallEntry.category,
          batch_id: failWallEntry.batchId,
          sampled_location: failWallEntry.sampledLocation,
          tested_date: failWallEntry.testedDate,
          nabl_lab: failWallEntry.nablLab,
          nabl_cert_no: failWallEntry.nablCertNo,
          report_id: failWallEntry.reportId,
          adulterants_json: failWallEntry.adulterantsFound,
          failed_parameter: failWallEntry.failedParameter,
          measured_reading: failWallEntry.measuredReading,
          legal_limit: failWallEntry.legalLimit,
          explanation: failWallEntry.explanation,
          safe_alternative_sku_id: failWallEntry.safeAlternativeSkuId,
          lab_parameters_json: failWallEntry.labParameters,
        },
        { onConflict: 'id' }
      );
      if (fwErr) throwSupabaseError('fail_wall', fwErr);
    }
    const [index, failWall] = await Promise.all([repoListLabReports(), repoListFailWall()]);
    return { index, failWall };
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO lab_reports (
      report_id, brand_name, product_name, barcode, category,
      procurement_source, batch_sampled, tested_date, nabl_lab,
      nabl_cert_no, verdict, fssai_license, verifeast_sku_id,
      summary_finding, key_metrics_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    report.reportId,
    report.brandName,
    report.productName,
    report.barcode,
    report.category,
    report.procurementSource,
    report.batchSampled,
    report.testedDate,
    report.nablLab,
    report.nablCertNo,
    report.verdict,
    report.fssaiLicense,
    report.verifeastSkuId ?? null,
    report.summaryFinding,
    JSON.stringify(report.keyMetrics)
  );
  if (failWallEntry) {
    db.prepare(`
      INSERT INTO fail_wall (
        id, brand_name, product_name, barcode, category, batch_id,
        sampled_location, tested_date, nabl_lab, nabl_cert_no, report_id,
        adulterants_json, failed_parameter, measured_reading, legal_limit,
        explanation, safe_alternative_sku_id, lab_parameters_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      failWallEntry.id,
      failWallEntry.brandName,
      failWallEntry.productName,
      failWallEntry.barcode,
      failWallEntry.category,
      failWallEntry.batchId,
      failWallEntry.sampledLocation,
      failWallEntry.testedDate,
      failWallEntry.nablLab,
      failWallEntry.nablCertNo,
      failWallEntry.reportId,
      JSON.stringify(failWallEntry.adulterantsFound),
      failWallEntry.failedParameter,
      failWallEntry.measuredReading,
      failWallEntry.legalLimit,
      failWallEntry.explanation,
      failWallEntry.safeAlternativeSkuId,
      JSON.stringify(failWallEntry.labParameters)
    );
  }
  return { index: listLabReports(db), failWall: listFailWall(db) };
}

export async function repoIssueRecall(recall: RecallNotice): Promise<RecallNotice[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error: recErr } = await sb.from('recalls').upsert(
      {
        recall_id: recall.recallId,
        batch_id: recall.batchId,
        barcode: recall.barcode ?? null,
        brand_name: recall.brandName,
        product_name: recall.productName,
        category: recall.category,
        issued_date: recall.issuedDate,
        severity: recall.severity,
        reason: recall.reason,
        refund_amount_inr: recall.refundAmountInr,
        source_authority: recall.sourceAuthority,
      },
      { onConflict: 'recall_id' }
    );
    if (recErr) throwSupabaseError('recalls', recErr);

    const { error: panErr } = await sb
      .from('pantry_items')
      .update({
        verdict: 'Failed',
        recall_id: recall.recallId,
        summary_finding: `Active Recall ${recall.recallId}: ${recall.reason}`,
      })
      .ilike('batch_id', recall.batchId);
    if (panErr) throwSupabaseError('pantry_items', panErr);
    return repoListRecalls();
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO recalls (
      recall_id, batch_id, barcode, brand_name, product_name, category,
      issued_date, severity, reason, refund_amount_inr, source_authority
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    recall.recallId,
    recall.batchId,
    recall.barcode ?? null,
    recall.brandName,
    recall.productName,
    recall.category,
    recall.issuedDate,
    recall.severity,
    recall.reason,
    recall.refundAmountInr,
    recall.sourceAuthority
  );
  db.prepare(
    "UPDATE pantry_items SET verdict = 'Failed', recall_id = ?, summary_finding = ? WHERE lower(batch_id) = lower(?)"
  ).run(recall.recallId, `Active Recall ${recall.recallId}: ${recall.reason}`, recall.batchId);
  return listRecalls(db);
}

/* ---------- Supabase Storage Upload for Pantry Scans ---------- */

export async function repoUploadPantryScan(
  userId: string | null,
  mimeType: string,
  base64Data: string
): Promise<string | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;
  try {
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const folder = userId || 'anonymous-scans';
    const objectPath = `${folder}/scan-${Date.now()}.${ext}`;
    const buffer = Buffer.from(base64Data, 'base64');
    const { error } = await sb.storage.from('pantry-scans').upload(objectPath, buffer, {
      contentType: mimeType,
      upsert: false,
    });
    return error ? null : objectPath;
  } catch {
    return null;
  }
}

/* ---------- Consumer Complaints & Grievance Redressal (Supabase Primary) ---------- */

function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const local = parts[0];
  const domain = parts[1];
  const prefix = local.length <= 2 ? local[0] || '*' : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function mapComplaintRow(
  r: Record<string, unknown>,
  redactPii = false
): ComplaintRecord {
  const rawEmail = String(r.email ?? '');
  const rawName = String(r.complainant_name ?? '');
  return {
    complaintId: String(r.complaint_id),
    complainantName: redactPii ? 'Verified Complainant' : rawName,
    email: redactPii ? maskEmailAddress(rawEmail) : rawEmail,
    referenceCode: r.reference_code ? String(r.reference_code) : undefined,
    issueType: String(r.issue_type),
    description: String(r.description),
    status: String(r.status),
    createdAt: String(r.created_at),
  };
}

export async function repoListComplaints(opts: {
  userId?: string | null;
  ticketId?: string;
}): Promise<ComplaintRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    let query = sb
      .from('complaints')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20);
    if (opts.ticketId) {
      query = query.eq('complaint_id', opts.ticketId);
    } else if (opts.userId) {
      query = query.eq('user_id', opts.userId);
    } else {
      return [];
    }
    const { data, error } = await query;
    if (error) {
      if (isPostgrestSchemaMissing(error)) {
        return [];
      }
      throwSupabaseError('complaints', error);
    }
    return (data ?? []).map((raw) => {
      const row = raw as Record<string, unknown>;
      const isOwner = Boolean(opts.userId && row.user_id && String(row.user_id) === opts.userId);
      const redact = Boolean(opts.ticketId && !isOwner);
      return mapComplaintRow(row, redact);
    });
  }
  return [];
}

export async function repoInsertComplaint(
  userId: string | null,
  complaint: ComplaintRecord
): Promise<ComplaintRecord> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    throw Object.assign(
      new Error('Supabase database must be configured to submit complaints.'),
      { statusCode: 503 }
    );
  }
  const { error } = await sb.from('complaints').insert({
    complaint_id: complaint.complaintId,
    user_id: userId,
    complainant_name: complaint.complainantName,
    email: complaint.email,
    reference_code: complaint.referenceCode ?? null,
    issue_type: complaint.issueType,
    description: complaint.description,
    status: complaint.status,
    created_at: complaint.createdAt,
  });
  if (error) throwSupabaseError('complaints', error);
  return complaint;
}

export async function repoGetGrievanceDeskConfig(): Promise<GrievanceDeskConfig | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('operator_config')
      .select('value')
      .eq('key', 'grievance_desk')
      .maybeSingle();
    if (error) {
      if (isPostgrestSchemaMissing(error)) return null;
      throwSupabaseError('operator_config', error);
    }
    if (!data?.value) return null;
    try {
      return JSON.parse(String(data.value)) as GrievanceDeskConfig;
    } catch {
      return null;
    }
  }
  return null;
}

export async function repoSetGrievanceDeskConfig(
  cfg: GrievanceDeskConfig
): Promise<GrievanceDeskConfig> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    throw Object.assign(
      new Error('Supabase must be configured to store grievance desk details.'),
      { statusCode: 503 }
    );
  }
  const { error } = await sb.from('operator_config').upsert(
    {
      key: 'grievance_desk',
      value: JSON.stringify(cfg),
    },
    { onConflict: 'key' }
  );
  if (error) throwSupabaseError('operator_config', error);
  return cfg;
}

export async function repoGetLiveTableCounts(): Promise<{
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
}> {
  const sb = getSupabaseAdmin();
  const countTable = async (table: string): Promise<number> => {
    if (sb) {
      const { count, error } = await sb
        .from(table)
        .select('*', { count: 'exact' })
        .limit(1);
      if (error) return 0;
      return count ?? 0;
    }
    try {
      const row = getDb()
        .prepare(`SELECT COUNT(*) as c FROM ${table}`)
        .get() as { c?: number } | undefined;
      return row?.c ?? 0;
    } catch {
      return 0;
    }
  };

  const [
    verifiedSkus,
    labReports,
    failWall,
    recalls,
    externalRecalls,
    complaints,
    users,
    orders,
    pantryItems,
    subscriptions,
  ] = await Promise.all([
    countTable('verified_skus'),
    countTable('lab_reports'),
    countTable('fail_wall'),
    countTable('recalls'),
    countTable('external_recalls'),
    countTable('complaints'),
    countTable('users'),
    countTable('orders'),
    countTable('pantry_items'),
    countTable('subscriptions'),
  ]);

  return {
    verifiedSkus,
    labReports,
    failWall,
    recalls,
    externalRecalls,
    complaints,
    users,
    orders,
    pantryItems,
    subscriptions,
  };
}


