-- Migration 003a: Backfill tables from 001/002/003 that are missing in production
--
-- Production (checked 2026-12-03) had 12 of the 16 tables. This creates only the
-- four that were never provisioned, with the exact definitions, indexes, RLS and
-- policies from migrations 001, 002 and 003. Fully additive and idempotent:
-- CREATE ... IF NOT EXISTS only; existing tables and rows are untouched.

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

CREATE TABLE IF NOT EXISTS public.complaints (
  complaint_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.users(user_id) ON DELETE SET NULL,
  complainant_name TEXT NOT NULL,
  email TEXT NOT NULL,
  reference_code TEXT,
  issue_type TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open · Under 48h Review',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_external_catalog_barcode ON public.external_catalog(barcode);
CREATE INDEX IF NOT EXISTS idx_external_catalog_name ON public.external_catalog(product_name);
CREATE INDEX IF NOT EXISTS idx_external_catalog_brand ON public.external_catalog(brand_name);
CREATE INDEX IF NOT EXISTS idx_complaints_created ON public.complaints(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_user ON public.complaints(user_id, created_at DESC);

ALTER TABLE public.external_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_fssai_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read external_catalog" ON public.external_catalog;
CREATE POLICY "Public read external_catalog" ON public.external_catalog FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read live_fssai_alerts" ON public.live_fssai_alerts;
CREATE POLICY "Public read live_fssai_alerts" ON public.live_fssai_alerts FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users read own complaints" ON public.complaints;
CREATE POLICY "Users read own complaints" ON public.complaints
  FOR SELECT USING (auth.uid()::text = user_id);

-- public.operator_config intentionally has NO public/authenticated policies (service_role only).
