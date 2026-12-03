import type { DatabaseSync } from 'node:sqlite';
import {
  listDatasetSyncStatus,
  listExternalRecalls,
  listFailWall,
  listLabReports,
  listRecalls,
  listVerifiedSkus,
} from './db.ts';

interface SupabaseConfig {
  baseUrl: string;
  serviceKey: string;
}

function resolveSupabaseConfig(): SupabaseConfig | null {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !serviceKey) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      console.warn('SUPABASE_URL must use https://');
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      console.warn('Blocked private/loopback SUPABASE_URL host.');
      return null;
    }
    return {
      baseUrl: parsed.origin,
      serviceKey,
    };
  } catch {
    console.warn('Invalid SUPABASE_URL format.');
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  return resolveSupabaseConfig() !== null;
}

class SupabaseSchemaNotInitializedError extends Error {
  constructor(table: string) {
    super(`Supabase table public.${table} is not initialized yet (PGRST205).`);
    this.name = 'SupabaseSchemaNotInitializedError';
  }
}

let schemaNotInitializedWarned = false;

function handleSchemaNotInitialized(err: unknown): boolean {
  if (err instanceof SupabaseSchemaNotInitializedError) {
    if (!schemaNotInitializedWarned) {
      schemaNotInitializedWarned = true;
      console.info(
        'Supabase connected; run supabase/schema.sql in your Supabase SQL Editor to activate cloud PostgreSQL sync.'
      );
    }
    return true;
  }
  return false;
}

async function sbRequest<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  table: string,
  options?: {
    query?: string;
    body?: unknown;
    prefer?: string;
  }
): Promise<T | null> {
  const cfg = resolveSupabaseConfig();
  if (!cfg) return null;

  const qs = options?.query ? `?${options.query}` : '';
  const url = `${cfg.baseUrl}/rest/v1/${encodeURIComponent(table)}${qs}`;

  const headers: Record<string, string> = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    'Content-Type': 'application/json',
  };
  if (options?.prefer) {
    headers.Prefer = options.prefer;
  }

  const res = await fetch(url, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 404 && errText.includes('PGRST205')) {
      throw new SupabaseSchemaNotInitializedError(table);
    }
    throw new Error(
      `Supabase ${method} ${table} failed (${res.status}): ${errText.slice(0, 180)}`
    );
  }

  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  return JSON.parse(text) as T;
}

export async function supabaseUpsert(
  table: string,
  rows: Record<string, unknown> | Array<Record<string, unknown>>,
  onConflict: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const arr = Array.isArray(rows) ? rows : [rows];
  if (arr.length === 0) return;

  await sbRequest('POST', table, {
    query: `on_conflict=${encodeURIComponent(onConflict)}`,
    body: arr,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export async function supabaseDelete(
  table: string,
  filters: Record<string, string>
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const params = new URLSearchParams();
  for (const [col, val] of Object.entries(filters)) {
    params.set(col, `eq.${val}`);
  }
  await sbRequest('DELETE', table, {
    query: params.toString(),
    prefer: 'return=minimal',
  });
}

export async function syncRegistryToSupabase(db: DatabaseSync): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const existingSkuImages = new Map<string, string>();
  const existingSkus =
    (await sbRequest<Array<{ id: string; image_url: string | null }>>(
      'GET',
      'verified_skus',
      { query: 'select=id,image_url' }
    ).catch(() => null)) ?? [];
  for (const row of existingSkus) {
    if (row.image_url && row.image_url.startsWith('https://')) {
      existingSkuImages.set(row.id, row.image_url);
    }
  }

  const skus = listVerifiedSkus(db).map((s) => ({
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
    image_url: existingSkuImages.get(s.id) ?? s.imageUrl ?? null,
    tasting_notes: s.tastingNotes,
    lab_parameters_json: s.labParameters,
  }));

  const reports = listLabReports(db).map((r) => ({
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

  const failWall = listFailWall(db).map((f) => ({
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

  const recalls = listRecalls(db).map((rec) => ({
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

  const externalRecalls = listExternalRecalls(db, 50).map((r) => ({
    recall_number: r.recallNumber,
    source: r.source,
    recalling_firm: r.recallingFirm,
    product_description: r.productDescription,
    reason_for_recall: r.reasonForRecall,
    classification: r.classification,
    status: r.status,
    report_date: r.reportDate,
    code_info: r.codeInfo ?? null,
    distribution_pattern: r.distributionPattern ?? null,
    category: r.category,
    source_url: r.sourceUrl,
    synced_at: Date.now(),
  }));

  const syncMeta = listDatasetSyncStatus(db).map((m) => ({
    dataset_key: m.datasetKey,
    label: m.label,
    source_platform: m.sourcePlatform,
    record_count: m.recordCount,
    last_synced_at: m.lastSyncedAt,
    source_url: m.sourceUrl,
  }));

  await Promise.all([
    supabaseUpsert('verified_skus', skus, 'id'),
    supabaseUpsert('lab_reports', reports, 'report_id'),
    supabaseUpsert('fail_wall', failWall, 'id'),
    supabaseUpsert('recalls', recalls, 'recall_id'),
    supabaseUpsert('external_recalls', externalRecalls, 'recall_number'),
    supabaseUpsert('dataset_sync_meta', syncMeta, 'dataset_key'),
  ]);
}

export async function hydrateFromSupabaseOnBoot(db: DatabaseSync): Promise<void> {
  if (!isSupabaseConfigured()) return;

  try {
    // 1. Hydrate user accounts & household records stored in Supabase into local runtime SQLite cache
    const users =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'users', {
        query: 'select=*',
      })) ?? [];
    const insertUser = db.prepare(`
      INSERT OR REPLACE INTO users (
        user_id, full_name, email, phone, password_hash, household_size,
        default_pincode, default_address, recall_alerts_email, recall_alerts_sms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of users) {
      insertUser.run(
        String(u.user_id),
        String(u.full_name),
        String(u.email),
        String(u.phone ?? ''),
        String(u.password_hash),
        Number(u.household_size ?? 2),
        String(u.default_pincode ?? '560038'),
        String(u.default_address ?? ''),
        Number(u.recall_alerts_email ?? 1),
        Number(u.recall_alerts_sms ?? 1),
        String(u.created_at ?? new Date().toISOString())
      );
    }

    const methods =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'payment_methods', {
        query: 'select=*',
      })) ?? [];
    const insertPm = db.prepare(`
      INSERT OR REPLACE INTO payment_methods (
        method_id, user_id, type, label, upi_id, card_last4, card_network, card_expiry, is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const m of methods) {
      insertPm.run(
        String(m.method_id),
        String(m.user_id),
        String(m.type),
        String(m.label),
        m.upi_id ? String(m.upi_id) : null,
        m.card_last4 ? String(m.card_last4) : null,
        m.card_network ? String(m.card_network) : null,
        m.card_expiry ? String(m.card_expiry) : null,
        Number(m.is_default ?? 0)
      );
    }

    const pantryRows =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'pantry_items', {
        query: 'select=*',
      })) ?? [];
    const insertPan = db.prepare(`
      INSERT OR REPLACE INTO pantry_items (
        pantry_item_id, user_id, brand_name, product_name, barcode, category,
        batch_id, fssai_license, packing_date, best_before_date, source,
        verdict, summary_finding, added_at, matched_sku_id, matched_report_id,
        recall_id, recall_refund_claimed, recall_refund_ref
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of pantryRows) {
      insertPan.run(
        String(p.pantry_item_id),
        String(p.user_id),
        String(p.brand_name),
        String(p.product_name),
        p.barcode ? String(p.barcode) : null,
        String(p.category),
        String(p.batch_id),
        String(p.fssai_license),
        p.packing_date ? String(p.packing_date) : null,
        p.best_before_date ? String(p.best_before_date) : null,
        String(p.source),
        String(p.verdict),
        String(p.summary_finding),
        String(p.added_at),
        p.matched_sku_id ? String(p.matched_sku_id) : null,
        p.matched_report_id ? String(p.matched_report_id) : null,
        p.recall_id ? String(p.recall_id) : null,
        Number(p.recall_refund_claimed ?? 0),
        p.recall_refund_ref ? String(p.recall_refund_ref) : null
      );
    }

    const orderRows =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'orders', {
        query: 'select=*',
      })) ?? [];
    const insertOrd = db.prepare(`
      INSERT OR REPLACE INTO orders (
        order_id, user_id, items_json, subtotal_inr, delivery_fee_inr,
        total_inr, payment_method, payment_ref, bengaluru_pincode,
        neighbourhood, delivery_slot, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const o of orderRows) {
      insertOrd.run(
        String(o.order_id),
        String(o.user_id),
        typeof o.items_json === 'string' ? o.items_json : JSON.stringify(o.items_json ?? []),
        Number(o.subtotal_inr),
        Number(o.delivery_fee_inr),
        Number(o.total_inr),
        String(o.payment_method),
        o.payment_ref ? String(o.payment_ref) : null,
        String(o.bengaluru_pincode),
        String(o.neighbourhood),
        String(o.delivery_slot),
        String(o.status),
        String(o.created_at)
      );
    }

    const subRows =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'subscriptions', {
        query: 'select=*',
      })) ?? [];
    const insertSub = db.prepare(`
      INSERT OR REPLACE INTO subscriptions (
        sub_id, user_id, sku_id, product_name, weight, price_inr, cadence_days,
        status, next_delivery_date, skipped_count, active_batch_id, payment_method_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of subRows) {
      insertSub.run(
        String(s.sub_id),
        String(s.user_id),
        String(s.sku_id),
        String(s.product_name),
        String(s.weight),
        Number(s.price_inr),
        Number(s.cadence_days),
        String(s.status),
        String(s.next_delivery_date),
        Number(s.skipped_count ?? 0),
        String(s.active_batch_id),
        s.payment_method_id ? String(s.payment_method_id) : null
      );
    }

    const txRows =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'transactions', {
        query: 'select=*',
      })) ?? [];
    const insertTx = db.prepare(`
      INSERT OR REPLACE INTO transactions (
        tx_id, user_id, kind, amount_inr, direction, method_label, gateway_ref, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const t of txRows) {
      insertTx.run(
        String(t.tx_id),
        String(t.user_id),
        String(t.kind),
        Number(t.amount_inr),
        String(t.direction),
        String(t.method_label),
        String(t.gateway_ref),
        String(t.status),
        String(t.created_at)
      );
    }

    const reportRows =
      (await sbRequest<Array<Record<string, unknown>>>('GET', 'lab_reports', {
        query: 'select=*',
      })) ?? [];
    const insertRep = db.prepare(`
      INSERT OR REPLACE INTO lab_reports (
        report_id, brand_name, product_name, barcode, category,
        procurement_source, batch_sampled, tested_date, nabl_lab,
        nabl_cert_no, verdict, fssai_license, verifeast_sku_id,
        summary_finding, key_metrics_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of reportRows) {
      insertRep.run(
        String(r.report_id),
        String(r.brand_name),
        String(r.product_name),
        String(r.barcode),
        String(r.category),
        String(r.procurement_source),
        String(r.batch_sampled),
        String(r.tested_date),
        String(r.nabl_lab),
        String(r.nabl_cert_no),
        String(r.verdict),
        String(r.fssai_license),
        r.verifeast_sku_id ? String(r.verifeast_sku_id) : null,
        String(r.summary_finding),
        typeof r.key_metrics_json === 'string'
          ? r.key_metrics_json
          : JSON.stringify(r.key_metrics_json ?? [])
      );
    }

    // 2. Push current verified catalog & synced openFDA/dataset metadata to Supabase
    await syncRegistryToSupabase(db);
    console.log('Supabase PostgreSQL sync completed cleanly.');
  } catch (err) {
    if (handleSchemaNotInitialized(err)) return;
    console.warn('Supabase boot sync warning:', err instanceof Error ? err.message : err);
  }
}

export function runSupabaseSync(fn: () => Promise<void>) {
  if (!isSupabaseConfigured()) return;
  void fn().catch((err) => {
    if (handleSchemaNotInitialized(err)) return;
    console.warn('Supabase mutation sync warning:', err instanceof Error ? err.message : err);
  });
}
