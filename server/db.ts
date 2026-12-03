import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  FAIL_WALL_ENTRIES,
  RECALL_NOTICES,
  VERIFEAST_INDEX,
  VERIFIED_SKUS,
} from '../src/data/verifeastData.ts';
import type {
  DatasetSyncStatus,
  ExternalCatalogRecord,
  ExternalRecallRecord,
  FailWallEntry,
  FoodCategory,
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

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'verifeast-data')
  : path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'verifeast.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS verified_skus (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_title TEXT NOT NULL,
      category TEXT NOT NULL,
      producer TEXT NOT NULL,
      origin TEXT NOT NULL,
      weight TEXT NOT NULL,
      barcode TEXT NOT NULL,
      price_inr INTEGER NOT NULL,
      subscription_discount_pct INTEGER NOT NULL,
      recommended_cadence_days INTEGER NOT NULL,
      active_batch_id TEXT NOT NULL,
      packing_date TEXT NOT NULL,
      best_before_date TEXT NOT NULL,
      nabl_lab_name TEXT NOT NULL,
      nabl_cert_no TEXT NOT NULL,
      report_id TEXT NOT NULL,
      qr_verification_hash TEXT NOT NULL,
      fssai_license TEXT NOT NULL,
      image_url TEXT,
      tasting_notes TEXT NOT NULL,
      lab_parameters_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_reports (
      report_id TEXT PRIMARY KEY,
      brand_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      barcode TEXT NOT NULL,
      category TEXT NOT NULL,
      procurement_source TEXT NOT NULL,
      batch_sampled TEXT NOT NULL,
      tested_date TEXT NOT NULL,
      nabl_lab TEXT NOT NULL,
      nabl_cert_no TEXT NOT NULL,
      verdict TEXT NOT NULL,
      fssai_license TEXT NOT NULL,
      verifeast_sku_id TEXT,
      summary_finding TEXT NOT NULL,
      key_metrics_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fail_wall (
      id TEXT PRIMARY KEY,
      brand_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      barcode TEXT NOT NULL,
      category TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      sampled_location TEXT NOT NULL,
      tested_date TEXT NOT NULL,
      nabl_lab TEXT NOT NULL,
      nabl_cert_no TEXT NOT NULL,
      report_id TEXT NOT NULL,
      adulterants_json TEXT NOT NULL,
      failed_parameter TEXT NOT NULL,
      measured_reading TEXT NOT NULL,
      legal_limit TEXT NOT NULL,
      explanation TEXT NOT NULL,
      safe_alternative_sku_id TEXT NOT NULL,
      lab_parameters_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recalls (
      recall_id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL,
      barcode TEXT,
      brand_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      category TEXT NOT NULL,
      issued_date TEXT NOT NULL,
      severity TEXT NOT NULL,
      reason TEXT NOT NULL,
      refund_amount_inr INTEGER NOT NULL,
      source_authority TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL,
      password_hash TEXT,
      household_size INTEGER NOT NULL DEFAULT 2,
      default_pincode TEXT NOT NULL DEFAULT '560038',
      default_address TEXT NOT NULL DEFAULT '',
      recall_alerts_email INTEGER NOT NULL DEFAULT 1,
      recall_alerts_sms INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      method_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      label TEXT NOT NULL,
      upi_id TEXT,
      card_last4 TEXT,
      card_network TEXT,
      card_expiry TEXT,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      tx_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount_inr INTEGER NOT NULL,
      direction TEXT NOT NULL,
      method_label TEXT NOT NULL,
      gateway_ref TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pantry_items (
      pantry_item_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      brand_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      barcode TEXT,
      category TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      fssai_license TEXT NOT NULL,
      packing_date TEXT,
      best_before_date TEXT,
      source TEXT NOT NULL,
      verdict TEXT NOT NULL,
      summary_finding TEXT NOT NULL,
      added_at TEXT NOT NULL,
      matched_sku_id TEXT,
      matched_report_id TEXT,
      recall_id TEXT,
      recall_refund_claimed INTEGER NOT NULL DEFAULT 0,
      recall_refund_ref TEXT
    );

    CREATE TABLE IF NOT EXISTS orders (
      order_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal_inr INTEGER NOT NULL,
      delivery_fee_inr INTEGER NOT NULL,
      total_inr INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      payment_ref TEXT,
      bengaluru_pincode TEXT NOT NULL,
      neighbourhood TEXT NOT NULL,
      delivery_slot TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      sub_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      sku_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      weight TEXT NOT NULL,
      price_inr INTEGER NOT NULL,
      cadence_days INTEGER NOT NULL,
      status TEXT NOT NULL,
      next_delivery_date TEXT NOT NULL,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      active_batch_id TEXT NOT NULL,
      payment_method_id TEXT
    );

    CREATE TABLE IF NOT EXISTS operator_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS live_fssai_alerts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      adulterant_or_issue TEXT NOT NULL,
      published_date TEXT NOT NULL,
      sources_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS external_catalog (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      barcode TEXT,
      product_name TEXT NOT NULL,
      brand_name TEXT NOT NULL,
      category TEXT NOT NULL,
      sub_category TEXT,
      quantity TEXT,
      price_inr REAL,
      ingredients_text TEXT,
      nutri_score TEXT,
      nova_group INTEGER,
      source_url TEXT,
      synced_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_external_catalog_barcode ON external_catalog(barcode);
    CREATE INDEX IF NOT EXISTS idx_external_catalog_name ON external_catalog(product_name);

    CREATE TABLE IF NOT EXISTS external_recalls (
      recall_number TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      recalling_firm TEXT NOT NULL,
      product_description TEXT NOT NULL,
      reason_for_recall TEXT NOT NULL,
      classification TEXT NOT NULL,
      status TEXT NOT NULL,
      report_date TEXT NOT NULL,
      code_info TEXT,
      distribution_pattern TEXT,
      category TEXT NOT NULL,
      source_url TEXT NOT NULL,
      synced_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dataset_sync_meta (
      dataset_key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      source_platform TEXT NOT NULL,
      record_count INTEGER NOT NULL,
      last_synced_at TEXT NOT NULL,
      source_url TEXT NOT NULL
    );
  `);

  ensureColumn(db, 'orders', 'payment_ref', 'TEXT');
  ensureColumn(db, 'subscriptions', 'payment_method_id', 'TEXT');

  syncRegistryAndScrubDemoRows(db);
  dbInstance = db;
  return db;
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  col: string,
  colDef: string
) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (!cols.some((c) => c.name === col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${colDef}`);
  }
}

function syncRegistryAndScrubDemoRows(db: DatabaseSync) {
  // Remove any legacy demo household records, disallowed ghee/honey SKUs, and legacy static demo entries
  db.exec(`
    DELETE FROM users WHERE user_id = 'usr-blr-primary';
    DELETE FROM sessions WHERE user_id = 'usr-blr-primary';
    DELETE FROM payment_methods WHERE user_id = 'usr-blr-primary';
    DELETE FROM subscriptions WHERE user_id = 'usr-blr-primary';
    DELETE FROM pantry_items WHERE user_id = 'usr-blr-primary';
    DELETE FROM orders WHERE user_id = 'usr-blr-primary';
    DELETE FROM transactions WHERE user_id = 'usr-blr-primary';
    DELETE FROM verified_skus WHERE category IN ('A2 Ghee', 'Raw Honey') OR id LIKE 'vf-spice-%' OR id LIKE 'vf-oil-%' OR id LIKE 'vf-pantry-%';
    DELETE FROM lab_reports WHERE category IN ('A2 Ghee', 'Raw Honey') OR report_id LIKE 'SGS-%' OR report_id LIKE 'VMT-%' OR report_id LIKE 'RMT-%' OR report_id LIKE 'EAB-%' OR report_id LIKE 'TUV-%';
    DELETE FROM fail_wall WHERE category IN ('A2 Ghee', 'Raw Honey') OR id IN ('fw-01', 'fw-02', 'fw-03', 'fw-04', 'fw-05', 'fw-06');
    DELETE FROM recalls WHERE category IN ('A2 Ghee', 'Raw Honey') OR recall_id IN ('REC-2026-044', 'REC-2026-041');
  `);

  const upsertSku = db.prepare(`
    INSERT OR REPLACE INTO verified_skus (
      id, name, short_title, category, producer, origin, weight, barcode,
      price_inr, subscription_discount_pct, recommended_cadence_days,
      active_batch_id, packing_date, best_before_date, nabl_lab_name,
      nabl_cert_no, report_id, qr_verification_hash, fssai_license,
      image_url, tasting_notes, lab_parameters_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const s of VERIFIED_SKUS) {
    upsertSku.run(
      s.id,
      s.name,
      s.shortTitle,
      s.category,
      s.producer,
      s.origin,
      s.weight,
      s.barcode,
      s.priceInr,
      s.subscriptionDiscountPct,
      s.recommendedCadenceDays,
      s.activeBatchId,
      s.packingDate,
      s.bestBeforeDate,
      s.nablLabName,
      s.nablCertNo,
      s.reportId,
      s.qrVerificationHash,
      s.fssaiLicense,
      s.imageUrl ?? null,
      s.tastingNotes,
      JSON.stringify(s.labParameters)
    );
  }

  const upsertReport = db.prepare(`
    INSERT OR REPLACE INTO lab_reports (
      report_id, brand_name, product_name, barcode, category,
      procurement_source, batch_sampled, tested_date, nabl_lab,
      nabl_cert_no, verdict, fssai_license, verifeast_sku_id,
      summary_finding, key_metrics_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of VERIFEAST_INDEX) {
    upsertReport.run(
      r.reportId,
      r.brandName,
      r.productName,
      r.barcode,
      r.category,
      r.procurementSource,
      r.batchSampled,
      r.testedDate,
      r.nablLab,
      r.nablCertNo,
      r.verdict,
      r.fssaiLicense,
      r.verifeastSkuId ?? null,
      r.summaryFinding,
      JSON.stringify(r.keyMetrics)
    );
  }

  const upsertFw = db.prepare(`
    INSERT OR REPLACE INTO fail_wall (
      id, brand_name, product_name, barcode, category, batch_id,
      sampled_location, tested_date, nabl_lab, nabl_cert_no, report_id,
      adulterants_json, failed_parameter, measured_reading, legal_limit,
      explanation, safe_alternative_sku_id, lab_parameters_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const f of FAIL_WALL_ENTRIES) {
    upsertFw.run(
      f.id,
      f.brandName,
      f.productName,
      f.barcode,
      f.category,
      f.batchId,
      f.sampledLocation,
      f.testedDate,
      f.nablLab,
      f.nablCertNo,
      f.reportId,
      JSON.stringify(f.adulterantsFound),
      f.failedParameter,
      f.measuredReading,
      f.legalLimit,
      f.explanation,
      f.safeAlternativeSkuId,
      JSON.stringify(f.labParameters)
    );
  }

  const upsertRec = db.prepare(`
    INSERT OR REPLACE INTO recalls (
      recall_id, batch_id, barcode, brand_name, product_name, category,
      issued_date, severity, reason, refund_amount_inr, source_authority
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const rec of RECALL_NOTICES) {
    upsertRec.run(
      rec.recallId,
      rec.batchId,
      rec.barcode ?? null,
      rec.brandName,
      rec.productName,
      rec.category,
      rec.issuedDate,
      rec.severity,
      rec.reason,
      rec.refundAmountInr,
      rec.sourceAuthority
    );
  }
}

export function listVerifiedSkus(db: DatabaseSync): VerifiedSku[] {
  const rows = db.prepare('SELECT * FROM verified_skus').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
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
    labParameters: JSON.parse(String(r.lab_parameters_json)),
  }));
}

export function listLabReports(db: DatabaseSync): LabReportRecord[] {
  const rows = db.prepare('SELECT * FROM lab_reports').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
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
    keyMetrics: JSON.parse(String(r.key_metrics_json)),
  }));
}

export function listFailWall(db: DatabaseSync): FailWallEntry[] {
  const rows = db.prepare('SELECT * FROM fail_wall').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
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
    adulterantsFound: JSON.parse(String(r.adulterants_json)),
    failedParameter: String(r.failed_parameter),
    measuredReading: String(r.measured_reading),
    legalLimit: String(r.legal_limit),
    explanation: String(r.explanation),
    safeAlternativeSkuId: String(r.safe_alternative_sku_id),
    labParameters: JSON.parse(String(r.lab_parameters_json)),
  }));
}

export function listRecalls(db: DatabaseSync): RecallNotice[] {
  const rows = db.prepare('SELECT * FROM recalls').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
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
  }));
}

export function getUserProfile(db: DatabaseSync, userId: string): UserProfile | null {
  const r = db
    .prepare('SELECT * FROM users WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    userId: String(r.user_id),
    fullName: String(r.full_name),
    email: String(r.email),
    phone: String(r.phone),
    householdSize: Number(r.household_size),
    defaultPincode: String(r.default_pincode),
    defaultAddress: String(r.default_address),
    recallAlertsEmail: Boolean(r.recall_alerts_email),
    recallAlertsSms: Boolean(r.recall_alerts_sms),
    isAuthenticated: Boolean(r.password_hash),
  };
}

export function listPaymentMethods(
  db: DatabaseSync,
  userId: string
): PaymentMethodRecord[] {
  const rows = db
    .prepare('SELECT * FROM payment_methods WHERE user_id = ? ORDER BY is_default DESC')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    methodId: String(r.method_id),
    type: r.type as 'UPI' | 'Card',
    label: String(r.label),
    upiId: r.upi_id ? String(r.upi_id) : undefined,
    cardLast4: r.card_last4 ? String(r.card_last4) : undefined,
    cardNetwork: r.card_network ? String(r.card_network) : undefined,
    cardExpiry: r.card_expiry ? String(r.card_expiry) : undefined,
    isDefault: Boolean(r.is_default),
  }));
}

export function listTransactions(
  db: DatabaseSync,
  userId: string
): TransactionRecord[] {
  const rows = db
    .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    txId: String(r.tx_id),
    kind: r.kind as TransactionRecord['kind'],
    amountInr: Number(r.amount_inr),
    direction: r.direction as 'Debit' | 'Credit',
    methodLabel: String(r.method_label),
    gatewayRef: String(r.gateway_ref),
    status: String(r.status),
    createdAt: String(r.created_at),
  }));
}

export function insertTransaction(
  db: DatabaseSync,
  userId: string,
  tx: TransactionRecord
): void {
  db.prepare(`
    INSERT INTO transactions (
      tx_id, user_id, kind, amount_inr, direction, method_label,
      gateway_ref, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tx.txId,
    userId,
    tx.kind,
    tx.amountInr,
    tx.direction,
    tx.methodLabel,
    tx.gatewayRef,
    tx.status,
    tx.createdAt
  );
}

export function listPantryItems(db: DatabaseSync, userId: string): PantryItem[] {
  const rows = db
    .prepare('SELECT * FROM pantry_items WHERE user_id = ? ORDER BY added_at DESC')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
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
  }));
}

export function insertPantryItem(
  db: DatabaseSync,
  item: PantryItem,
  userId: string
): void {
  db.prepare(`
    INSERT INTO pantry_items (
      pantry_item_id, user_id, brand_name, product_name, barcode, category, batch_id,
      fssai_license, packing_date, best_before_date, source, verdict,
      summary_finding, added_at, matched_sku_id, matched_report_id,
      recall_id, recall_refund_claimed, recall_refund_ref
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    item.pantryItemId,
    userId,
    item.brandName,
    item.productName,
    item.barcode ?? null,
    item.category,
    item.batchId,
    item.fssaiLicense,
    item.packingDate ?? null,
    item.bestBeforeDate ?? null,
    item.source,
    item.verdict,
    item.summaryFinding,
    item.addedAt,
    item.matchedSkuId ?? null,
    item.matchedReportId ?? null,
    item.recallId ?? null,
    item.recallRefundClaimed ? 1 : 0,
    item.recallRefundRef ?? null
  );
}

export function deletePantryItem(
  db: DatabaseSync,
  pantryItemId: string,
  userId: string
): void {
  db.prepare(
    'DELETE FROM pantry_items WHERE pantry_item_id = ? AND user_id = ?'
  ).run(pantryItemId, userId);
}

export function listOrders(db: DatabaseSync, userId: string): OrderRecord[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    orderId: String(r.order_id),
    items: JSON.parse(String(r.items_json)) as OrderItemSnapshot[],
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
  }));
}

export function insertOrder(
  db: DatabaseSync,
  order: OrderRecord,
  userId: string
): void {
  db.prepare(`
    INSERT INTO orders (
      order_id, user_id, items_json, subtotal_inr, delivery_fee_inr, total_inr,
      payment_method, payment_ref, bengaluru_pincode, neighbourhood, delivery_slot,
      status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    order.orderId,
    userId,
    JSON.stringify(order.items),
    order.subtotalInr,
    order.deliveryFeeInr,
    order.totalInr,
    order.paymentMethod,
    order.paymentRef ?? null,
    order.bengaluruPincode,
    order.neighbourhood,
    order.deliverySlot,
    order.status,
    order.createdAt
  );
}

export function listSubscriptions(
  db: DatabaseSync,
  userId: string
): SubscriptionRecord[] {
  const rows = db
    .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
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
  }));
}

export function listLiveFssaiAlerts(db: DatabaseSync): LiveFssaiAlert[] {
  const rows = db
    .prepare('SELECT * FROM live_fssai_alerts ORDER BY created_at DESC LIMIT 8')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    category: String(r.category),
    summary: String(r.summary),
    adulterantOrIssue: String(r.adulterant_or_issue),
    publishedDate: String(r.published_date),
    sources: JSON.parse(String(r.sources_json)),
  }));
}

export function saveLiveFssaiAlerts(
  db: DatabaseSync,
  alerts: LiveFssaiAlert[]
): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO live_fssai_alerts (
      id, title, category, summary, adulterant_or_issue,
      published_date, sources_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();
  for (const a of alerts) {
    stmt.run(
      a.id,
      a.title,
      a.category,
      a.summary,
      a.adulterantOrIssue,
      a.publishedDate,
      JSON.stringify(a.sources),
      now
    );
  }
}

export function upsertExternalCatalogBatch(
  db: DatabaseSync,
  records: ExternalCatalogRecord[]
): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO external_catalog (
      id, source, barcode, product_name, brand_name, category, sub_category,
      quantity, price_inr, ingredients_text, nutri_score, nova_group, source_url, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = Date.now();
  db.exec('BEGIN');
  try {
    for (const r of records) {
      stmt.run(
        r.id,
        r.source,
        r.barcode ?? null,
        r.productName,
        r.brandName,
        r.category,
        r.subCategory ?? null,
        r.quantity ?? null,
        r.priceInr ?? null,
        r.ingredientsText ?? null,
        r.nutriScore ?? null,
        r.novaGroup ?? null,
        r.sourceUrl ?? null,
        now
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function upsertExternalRecallsBatch(
  db: DatabaseSync,
  records: ExternalRecallRecord[]
): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO external_recalls (
      recall_number, source, recalling_firm, product_description,
      reason_for_recall, classification, status, report_date,
      code_info, distribution_pattern, category, source_url, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = Date.now();
  db.exec('BEGIN');
  try {
    for (const r of records) {
      stmt.run(
        r.recallNumber,
        r.source,
        r.recallingFirm,
        r.productDescription,
        r.reasonForRecall,
        r.classification,
        r.status,
        r.reportDate,
        r.codeInfo ?? null,
        r.distributionPattern ?? null,
        r.category,
        r.sourceUrl,
        now
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function upsertDatasetSyncMeta(
  db: DatabaseSync,
  meta: DatasetSyncStatus
): void {
  db.prepare(`
    INSERT OR REPLACE INTO dataset_sync_meta (
      dataset_key, label, source_platform, record_count, last_synced_at, source_url
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    meta.datasetKey,
    meta.label,
    meta.sourcePlatform,
    meta.recordCount,
    meta.lastSyncedAt,
    meta.sourceUrl
  );
}

export function listDatasetSyncStatus(db: DatabaseSync): DatasetSyncStatus[] {
  const rows = db
    .prepare('SELECT * FROM dataset_sync_meta ORDER BY dataset_key ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    datasetKey: String(r.dataset_key),
    label: String(r.label),
    sourcePlatform: String(r.source_platform) as DatasetSyncStatus['sourcePlatform'],
    recordCount: Number(r.record_count),
    lastSyncedAt: String(r.last_synced_at),
    sourceUrl: String(r.source_url),
  }));
}

function mapExternalCatalogRow(r: Record<string, unknown>): ExternalCatalogRecord {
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

export function searchExternalCatalog(
  db: DatabaseSync,
  query: string,
  limit = 15
): ExternalCatalogRecord[] {
  const q = query.trim();
  if (!q) return [];
  const like = `%${q}%`;
  const rows = db
    .prepare(
      `SELECT * FROM external_catalog
       WHERE barcode = ? OR lower(product_name) LIKE lower(?) OR lower(brand_name) LIKE lower(?)
       ORDER BY
         CASE WHEN barcode = ? THEN 0 WHEN lower(product_name) LIKE lower(?) THEN 1 ELSE 2 END,
         length(product_name) ASC
       LIMIT ?`
    )
    .all(q, like, like, q, `${q}%`, limit) as Array<Record<string, unknown>>;
  return rows.map(mapExternalCatalogRow);
}

export function findExternalCatalogMatch(
  db: DatabaseSync,
  opts: { barcode?: string; brandName?: string; productName?: string; query?: string }
): ExternalCatalogRecord | undefined {
  const cleanCode = (opts.barcode ?? '').replace(/\D/g, '');
  if (cleanCode) {
    const exact = db
      .prepare('SELECT * FROM external_catalog WHERE barcode = ? LIMIT 1')
      .get(cleanCode) as Record<string, unknown> | undefined;
    if (exact) return mapExternalCatalogRow(exact);
  }
  const term = (opts.query || opts.productName || opts.brandName || '').trim();
  if (term && term.length >= 3 && term !== 'Unknown Brand') {
    const rows = searchExternalCatalog(db, term, 1);
    if (rows.length > 0) return rows[0];
  }
  return undefined;
}

function mapExternalRecallRow(r: Record<string, unknown>): ExternalRecallRecord {
  return {
    recallNumber: String(r.recall_number),
    source: 'openFDA:FoodEnforcement',
    recallingFirm: String(r.recalling_firm),
    productDescription: String(r.product_description),
    reasonForRecall: String(r.reason_for_recall),
    classification: String(r.classification),
    status: String(r.status),
    reportDate: String(r.report_date),
    codeInfo: r.code_info ? String(r.code_info) : undefined,
    distributionPattern: r.distribution_pattern
      ? String(r.distribution_pattern)
      : undefined,
    category: String(r.category),
    sourceUrl: String(r.source_url),
  };
}

export function listExternalRecalls(
  db: DatabaseSync,
  limit = 12
): ExternalRecallRecord[] {
  const rows = db
    .prepare(
      'SELECT * FROM external_recalls ORDER BY report_date DESC, synced_at DESC LIMIT ?'
    )
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(mapExternalRecallRow);
}

export function searchExternalRecalls(
  db: DatabaseSync,
  opts: { query?: string; brandName?: string; productName?: string }
): ExternalRecallRecord[] {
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

  const all = listExternalRecalls(db, 60);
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

