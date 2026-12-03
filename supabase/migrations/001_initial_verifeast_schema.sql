-- Migration 001: Complete Verifeast PostgreSQL Schema, Constraints & Indexes (15 tables)

CREATE TABLE IF NOT EXISTS public.verified_skus (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_title TEXT NOT NULL,
  category TEXT NOT NULL,
  producer TEXT NOT NULL,
  origin TEXT NOT NULL,
  weight TEXT NOT NULL,
  barcode TEXT NOT NULL,
  price_inr INTEGER NOT NULL CHECK (price_inr >= 0),
  subscription_discount_pct INTEGER NOT NULL CHECK (subscription_discount_pct >= 0 AND subscription_discount_pct <= 90),
  recommended_cadence_days INTEGER NOT NULL CHECK (recommended_cadence_days IN (15, 30, 45)),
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
  lab_parameters_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.lab_reports (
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
  verifeast_sku_id TEXT REFERENCES public.verified_skus(id) ON DELETE SET NULL,
  summary_finding TEXT NOT NULL,
  key_metrics_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.fail_wall (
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
  adulterants_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  failed_parameter TEXT NOT NULL,
  measured_reading TEXT NOT NULL,
  legal_limit TEXT NOT NULL,
  explanation TEXT NOT NULL,
  safe_alternative_sku_id TEXT NOT NULL REFERENCES public.verified_skus(id) ON DELETE RESTRICT,
  lab_parameters_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.recalls (
  recall_id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  barcode TEXT,
  brand_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  issued_date TEXT NOT NULL,
  severity TEXT NOT NULL,
  reason TEXT NOT NULL,
  refund_amount_inr INTEGER NOT NULL CHECK (refund_amount_inr >= 0),
  source_authority TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.users (
  user_id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT,
  household_size INTEGER NOT NULL DEFAULT 2,
  default_pincode TEXT NOT NULL DEFAULT '560038',
  default_address TEXT NOT NULL DEFAULT '',
  recall_alerts_email INTEGER NOT NULL DEFAULT 1,
  recall_alerts_sms INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Allow Supabase Auth users without legacy local password hashes
ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;

CREATE TABLE IF NOT EXISTS public.payment_methods (
  method_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('UPI', 'Card')),
  label TEXT NOT NULL,
  upi_id TEXT,
  card_last4 TEXT,
  card_network TEXT,
  card_expiry TEXT,
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.pantry_items (
  pantry_item_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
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
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  matched_sku_id TEXT,
  matched_report_id TEXT,
  recall_id TEXT,
  recall_refund_claimed INTEGER NOT NULL DEFAULT 0,
  recall_refund_ref TEXT
);

CREATE TABLE IF NOT EXISTS public.orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal_inr INTEGER NOT NULL CHECK (subtotal_inr >= 0),
  delivery_fee_inr INTEGER NOT NULL CHECK (delivery_fee_inr >= 0),
  total_inr INTEGER NOT NULL CHECK (total_inr >= 0),
  payment_method TEXT NOT NULL,
  payment_ref TEXT,
  bengaluru_pincode TEXT NOT NULL,
  neighbourhood TEXT NOT NULL,
  delivery_slot TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  sub_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  sku_id TEXT NOT NULL REFERENCES public.verified_skus(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  weight TEXT NOT NULL,
  price_inr INTEGER NOT NULL CHECK (price_inr >= 0),
  cadence_days INTEGER NOT NULL CHECK (cadence_days IN (15, 30, 45)),
  status TEXT NOT NULL,
  next_delivery_date TEXT NOT NULL,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  active_batch_id TEXT NOT NULL,
  payment_method_id TEXT
);

CREATE TABLE IF NOT EXISTS public.transactions (
  tx_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
  direction TEXT NOT NULL CHECK (direction IN ('Debit', 'Credit')),
  method_label TEXT NOT NULL,
  gateway_ref TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.external_recalls (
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
  synced_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.dataset_sync_meta (
  dataset_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  source_platform TEXT NOT NULL,
  record_count INTEGER NOT NULL,
  last_synced_at TEXT NOT NULL,
  source_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.external_catalog (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  barcode TEXT,
  product_name TEXT NOT NULL,
  brand_name TEXT NOT NULL,
  category TEXT NOT NULL,
  sub_category TEXT,
  quantity TEXT,
  price_inr DOUBLE PRECISION,
  ingredients_text TEXT,
  nutri_score TEXT,
  nova_group INTEGER,
  source_url TEXT,
  synced_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.live_fssai_alerts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  summary TEXT NOT NULL,
  adulterant_or_issue TEXT NOT NULL,
  published_date TEXT NOT NULL,
  sources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.operator_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Indexes for fast lookups & user isolation queries
CREATE INDEX IF NOT EXISTS idx_verified_skus_barcode ON public.verified_skus(barcode);
CREATE INDEX IF NOT EXISTS idx_lab_reports_barcode ON public.lab_reports(barcode);
CREATE INDEX IF NOT EXISTS idx_lab_reports_sku ON public.lab_reports(verifeast_sku_id);
CREATE INDEX IF NOT EXISTS idx_recalls_batch ON public.recalls(batch_id);
CREATE INDEX IF NOT EXISTS idx_recalls_barcode ON public.recalls(barcode);
CREATE INDEX IF NOT EXISTS idx_payment_methods_user ON public.payment_methods(user_id);
CREATE INDEX IF NOT EXISTS idx_pantry_items_user ON public.pantry_items(user_id, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_user ON public.orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON public.transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_external_catalog_barcode ON public.external_catalog(barcode);
CREATE INDEX IF NOT EXISTS idx_external_catalog_name ON public.external_catalog(product_name);
CREATE INDEX IF NOT EXISTS idx_external_catalog_brand ON public.external_catalog(brand_name);
CREATE INDEX IF NOT EXISTS idx_external_recalls_date ON public.external_recalls(report_date DESC);
