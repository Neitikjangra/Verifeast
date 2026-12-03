-- Migration 003: Complaints & Grievance Redressal Registry (Consumer Protection Rules 2020)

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

CREATE INDEX IF NOT EXISTS idx_complaints_created ON public.complaints(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_user ON public.complaints(user_id, created_at DESC);

ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own complaints" ON public.complaints;
CREATE POLICY "Users read own complaints" ON public.complaints
  FOR SELECT USING (auth.uid()::text = user_id);
