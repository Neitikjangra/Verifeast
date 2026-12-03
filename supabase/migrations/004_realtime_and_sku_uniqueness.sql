-- Migration 004: Live updates (Supabase Realtime) + product uniqueness guard
--
-- Applied to production 2026-12-03 (after 003a) via the Supabase SQL Editor.
-- Fully additive and idempotent: no rows are modified or deleted, no columns dropped.

-- 1) Supabase Realtime: let the browser receive INSERT/UPDATE/DELETE events for the
--    public registry tables the storefront listens to (src/App.tsx). These tables
--    already have public SELECT RLS policies (migration 002), so anon clients only
--    receive rows they could already read via the API.
DO $$
DECLARE
  t TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  FOREACH t IN ARRAY ARRAY[
    'verified_skus',
    'lab_reports',
    'fail_wall',
    'recalls',
    'live_fssai_alerts',
    'external_recalls'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- 2) Product uniqueness: one storefront SKU per retail barcode.
--    Pre-check (should return zero rows before running this step):
--      SELECT barcode, COUNT(*) FROM public.verified_skus GROUP BY barcode HAVING COUNT(*) > 1;
--    If it returns rows, resolve those duplicates first; CREATE UNIQUE INDEX will
--    otherwise fail without changing anything.
CREATE UNIQUE INDEX IF NOT EXISTS uq_verified_skus_barcode
  ON public.verified_skus (barcode);

-- 3) Payment replay guard: a gateway payment id can be attached to only one order.
--    Partial index so COD orders (payment_ref NULL) are unaffected.
--    Pre-check (should return zero rows):
--      SELECT payment_ref, COUNT(*) FROM public.orders
--      WHERE payment_ref IS NOT NULL GROUP BY payment_ref HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_payment_ref
  ON public.orders (payment_ref)
  WHERE payment_ref IS NOT NULL;
