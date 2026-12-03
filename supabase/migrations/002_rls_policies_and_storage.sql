-- Migration 002: Row Level Security (RLS) Policies & Supabase Storage Buckets

-- Enable RLS across all 15 public tables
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
ALTER TABLE public.external_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_fssai_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_config ENABLE ROW LEVEL SECURITY;

-- Public Read-Only Policies (Neutral food safety registry & catalog data)
DROP POLICY IF EXISTS "Public read verified_skus" ON public.verified_skus;
CREATE POLICY "Public read verified_skus" ON public.verified_skus FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read lab_reports" ON public.lab_reports;
CREATE POLICY "Public read lab_reports" ON public.lab_reports FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read fail_wall" ON public.fail_wall;
CREATE POLICY "Public read fail_wall" ON public.fail_wall FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read recalls" ON public.recalls;
CREATE POLICY "Public read recalls" ON public.recalls FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read external_recalls" ON public.external_recalls;
CREATE POLICY "Public read external_recalls" ON public.external_recalls FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read dataset_sync_meta" ON public.dataset_sync_meta;
CREATE POLICY "Public read dataset_sync_meta" ON public.dataset_sync_meta FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read external_catalog" ON public.external_catalog;
CREATE POLICY "Public read external_catalog" ON public.external_catalog FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read live_fssai_alerts" ON public.live_fssai_alerts;
CREATE POLICY "Public read live_fssai_alerts" ON public.live_fssai_alerts FOR SELECT USING (true);

-- Customer-Owned Policies (Strict auth.uid() isolation; server uses SUPABASE_SERVICE_ROLE_KEY for privileged checkout & refund writes)
DROP POLICY IF EXISTS "Users select own profile" ON public.users;
CREATE POLICY "Users select own profile" ON public.users
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users update own profile" ON public.users;
CREATE POLICY "Users update own profile" ON public.users
  FOR UPDATE USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users manage own payment_methods" ON public.payment_methods;
CREATE POLICY "Users manage own payment_methods" ON public.payment_methods
  FOR ALL USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users manage own pantry_items" ON public.pantry_items;
CREATE POLICY "Users manage own pantry_items" ON public.pantry_items
  FOR ALL USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users read own orders" ON public.orders;
CREATE POLICY "Users read own orders" ON public.orders
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users read own subscriptions" ON public.subscriptions;
CREATE POLICY "Users read own subscriptions" ON public.subscriptions
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users read own transactions" ON public.transactions;
CREATE POLICY "Users read own transactions" ON public.transactions
  FOR SELECT USING (auth.uid()::text = user_id);

-- Note: public.operator_config intentionally has NO public/authenticated policies (service_role only).

-- Storage Buckets (product-assets public-read, pantry-scans private per user)
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-assets', 'product-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('pantry-scans', 'pantry-scans', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Public read product-assets" ON storage.objects;
CREATE POLICY "Public read product-assets" ON storage.objects
  FOR SELECT USING (bucket_id = 'product-assets');

DROP POLICY IF EXISTS "Users manage own pantry-scans" ON storage.objects;
CREATE POLICY "Users manage own pantry-scans" ON storage.objects
  FOR ALL USING (
    bucket_id = 'pantry-scans'
    AND auth.uid()::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'pantry-scans'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );
