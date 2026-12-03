import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  listDatasetSyncStatus,
  listExternalRecalls,
  listFailWall,
  listLabReports,
  listLiveFssaiAlerts,
  listRecalls,
  listVerifiedSkus,
} from '../server/db.ts';
import {
  getSupabaseAdmin,
  isPostgrestSchemaMissing,
} from '../server/supabaseClient.ts';

const BACKUP_PATH = path.resolve(
  process.cwd(),
  'data/backups/verifeast-pre-supabase-backup.db'
);
const LIVE_DB_PATH = path.resolve(process.cwd(), 'data/verifeast.db');

async function upsertInChunks(
  table: string,
  rows: Array<Record<string, unknown>>,
  onConflict: string,
  chunkSize = 500
): Promise<{ migrated: number; skippedMissingTable: boolean }> {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  if (rows.length === 0) return { migrated: 0, skippedMissingTable: false };

  let migrated = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await sb.from(table).upsert(chunk, { onConflict });
    if (error) {
      if (isPostgrestSchemaMissing(error)) {
        return { migrated: 0, skippedMissingTable: true };
      }
      throw new Error(`Upsert ${table} failed: ${error.message}`);
    }
    migrated += chunk.length;
  }
  return { migrated, skippedMissingTable: false };
}

async function main() {
  const sourcePath = fs.existsSync(BACKUP_PATH) ? BACKUP_PATH : LIVE_DB_PATH;
  if (!fs.existsSync(sourcePath)) {
    throw new Error('No SQLite database found to migrate.');
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env before migrating.');
  }

  console.log(`Reading source SQLite database: ${sourcePath}`);
  const db = new DatabaseSync(sourcePath);

  const existingImageUrls = new Map<string, string>();
  const { data: existingSkus } = await sb
    .from('verified_skus')
    .select('id, image_url');
  for (const row of existingSkus ?? []) {
    if (typeof row.image_url === 'string' && row.image_url.startsWith('https://')) {
      existingImageUrls.set(String(row.id), row.image_url);
    }
  }

  const skuRows = listVerifiedSkus(db).map((s) => ({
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
    image_url: existingImageUrls.get(s.id) ?? s.imageUrl ?? null,
    tasting_notes: s.tastingNotes,
    lab_parameters_json: s.labParameters,
  }));

  const reportRows = listLabReports(db).map((r) => ({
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

  const failWallRows = listFailWall(db).map((f) => ({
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

  const recallRows = listRecalls(db).map((rec) => ({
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

  const extRecallRows = listExternalRecalls(db, 1000).map((r) => ({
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

  const metaRows = listDatasetSyncStatus(db).map((m) => ({
    dataset_key: m.datasetKey,
    label: m.label,
    source_platform: m.sourcePlatform,
    record_count: m.recordCount,
    last_synced_at: m.lastSyncedAt,
    source_url: m.sourceUrl,
  }));

  const rawExtCatalog = db
    .prepare('SELECT * FROM external_catalog')
    .all() as Array<Record<string, unknown>>;
  const extCatalogRows = rawExtCatalog.map((r) => ({
    id: String(r.id),
    source: String(r.source),
    barcode: r.barcode ? String(r.barcode) : null,
    product_name: String(r.product_name),
    brand_name: String(r.brand_name),
    category: String(r.category),
    sub_category: r.sub_category ? String(r.sub_category) : null,
    quantity: r.quantity ? String(r.quantity) : null,
    price_inr: typeof r.price_inr === 'number' ? r.price_inr : null,
    ingredients_text: r.ingredients_text ? String(r.ingredients_text) : null,
    nutri_score: r.nutri_score ? String(r.nutri_score) : null,
    nova_group: typeof r.nova_group === 'number' ? r.nova_group : null,
    source_url: r.source_url ? String(r.source_url) : null,
    synced_at: Number(r.synced_at || Date.now()),
  }));

  const liveAlertsRows = listLiveFssaiAlerts(db).map((a) => ({
    id: a.id,
    title: a.title,
    category: a.category,
    summary: a.summary,
    adulterant_or_issue: a.adulterantOrIssue,
    published_date: a.publishedDate,
    sources_json: a.sources,
  }));

  const userRows = (
    db.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>
  ).map((u) => ({
    user_id: String(u.user_id),
    full_name: String(u.full_name),
    email: String(u.email),
    phone: String(u.phone ?? ''),
    password_hash: u.password_hash ? String(u.password_hash) : null,
    household_size: Number(u.household_size ?? 2),
    default_pincode: String(u.default_pincode ?? '560038'),
    default_address: String(u.default_address ?? ''),
    recall_alerts_email: Number(u.recall_alerts_email ?? 1),
    recall_alerts_sms: Number(u.recall_alerts_sms ?? 1),
    created_at: String(u.created_at ?? new Date().toISOString()),
  }));

  const jobs: Array<[string, Array<Record<string, unknown>>, string]> = [
    ['verified_skus', skuRows, 'id'],
    ['lab_reports', reportRows, 'report_id'],
    ['fail_wall', failWallRows, 'id'],
    ['recalls', recallRows, 'recall_id'],
    ['external_recalls', extRecallRows, 'recall_number'],
    ['dataset_sync_meta', metaRows, 'dataset_key'],
    ['external_catalog', extCatalogRows, 'id'],
    ['live_fssai_alerts', liveAlertsRows, 'id'],
    ['users', userRows, 'user_id'],
  ];

  const pendingSqlTables: string[] = [];
  for (const [table, rows, conflict] of jobs) {
    const res = await upsertInChunks(table, rows, conflict);
    if (res.skippedMissingTable) {
      pendingSqlTables.push(table);
      console.warn(`SKIP ${table}: table not found in Supabase yet (run supabase/schema.sql).`);
    } else {
      console.log(`MIGRATED ${table}: ${res.migrated} rows.`);
    }
  }

  if (pendingSqlTables.length > 0) {
    console.log(
      `\nAction required: Run supabase/schema.sql in Supabase Dashboard -> SQL Editor to create: ${pendingSqlTables.join(', ')}`
    );
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
