-- Verifeast Supabase PostgreSQL Schema
-- Run this SQL once in your Supabase Dashboard -> SQL Editor before adding SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY in Settings -> Secrets.

CREATE TABLE IF NOT EXISTS public.verified_skus (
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
  verifeast_sku_id TEXT,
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
  safe_alternative_sku_id TEXT NOT NULL,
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
  refund_amount_inr INTEGER NOT NULL,
  source_authority TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.users (
  user_id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  household_size INTEGER NOT NULL DEFAULT 2,
  default_pincode TEXT NOT NULL DEFAULT '560038',
  default_address TEXT NOT NULL DEFAULT '',
  recall_alerts_email INTEGER NOT NULL DEFAULT 1,
  recall_alerts_sms INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payment_methods (
  method_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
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
  subtotal_inr INTEGER NOT NULL,
  delivery_fee_inr INTEGER NOT NULL,
  total_inr INTEGER NOT NULL,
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

CREATE TABLE IF NOT EXISTS public.transactions (
  tx_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  amount_inr INTEGER NOT NULL,
  direction TEXT NOT NULL,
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

-- Enable Row Level Security across all tables (server uses SUPABASE_SERVICE_ROLE_KEY)
ALTER TABLE public.verified_skus ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fail_wall ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recalls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pantry_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_recalls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dataset_sync_meta ENABLE ROW LEVEL SECURITY;
