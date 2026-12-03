# Verifeast

India's neutral food safety referee — inspect kitchen staples against independent NABL laboratory reports, compare brands in the **Verifeast Index & Fail Wall**, track 5-report **Batch Safety Trends**, and shop batch-verified everyday staples with live barcode & recall checks.

**Production Architecture:**
- **Development:** Google AI Studio / Local Node 22+
- **Source Control:** GitHub
- **Production Hosting:** Vercel (Static Vite SPA + Stateless Serverless `/api/*` Functions)
- **Production Database, Auth & Storage:** Supabase PostgreSQL + Supabase Auth + Supabase Storage

---

## Core Capabilities

- **Pantry Passport (`PantryPassportSection`)**
  - Inspect packaged staples by EAN-13 barcode, product name, batch ID, or live camera label scan (via server-side Gemini Vision when `GEMINI_API_KEY` is configured).
  - Cross-checks products against verified NABL lab reports, live Open Food Facts v2 metadata, retail catalog registries, and openFDA recall feeds.
  - Uploads optional scan snapshots into the private `pantry-scans` Supabase Storage bucket and saves verified jars into your household pantry ledger with automatic INR recall refunds.

- **Verifeast Index & Fail Wall (`VerifeastIndexSection`)**
  - Plain-English pass/fail registry of Indian retail staples showing tested parameters, measured readings vs. FSSAI legal limits, NABL lab certificate references, interactive Recharts category & risk-factor analytics, and verified safer alternatives.
  - Live regulatory and recall monitoring (`POST /api/datasets/sync` and `POST /api/failwall/sync-live`), plus per-report live telemetry (`GET /api/reports/:reportId/live`) pulling Open Food Facts v2 nutrition/NOVA/ingredient data and openFDA enforcement records.
  - Protected **Operator Console** for publishing new lab reports and issuing batch recalls using stateless HMAC-signed operator tokens.

- **Batch-Verified Storefront (`StorefrontSection`, `ProductDetailModal`, `BatchSafetyTrendChart`, `LabReportModal`)**
  - Curated storefront of verified everyday staples (spices, cold-pressed oils, millets, unrefined sweeteners) with real lot packing dates, direct-link batch QR codes (`BatchQrCode` resolving straight to `/?verify=...` on your production Vercel domain), and plain-English inspectable lab dossiers (`LabReportModal`) featuring live Recharts nutrition & score charts.
  - Interactive **Batch Safety Trend** visualization powered by Recharts (`ComposedChart`) across the latest 5 certified lab and registry audits for each SKU.
  - One-time checkout and 15/30/45-day refill subscriptions via `BagDrawer`, with server-side price calculation and optional live Razorpay HMAC verification.

- **Consumer Policies, Dark-Pattern Self-Audit & Complaints (`PoliciesModal`)**
  - Complete footer **Policies** suite (`Terms of use`, `Privacy policy`, `Refund & cancellation`, `Grievance officer`, CCPA `Dark-pattern self-audit`, and `Raise a complaint`) backed by live statutory references, database row counts, and real-time self-audit checks (`GET /api/policies/audit`).
  - Customer grievances submitted via `Raise a complaint` are persisted directly to Supabase (`GET /api/complaints` & `POST /api/complaints`) with trackable ticket IDs.

- **Private Profile, Payments & Refills (`ProfileSection`)**
  - Authenticated via **Supabase Auth** (`@supabase/supabase-js`) with household profile/pincode preferences, saved UPI/Card descriptors, order history, refund transaction ledger, and subscription controls.

---

## Project Structure

```text
.
├── api/
│   └── index.ts                      # Stateless Vercel Serverless Function entrypoint (/api/*)
├── scripts/
│   ├── migrate-sqlite-to-supabase.ts # Batch migration from SQLite backup to Supabase PostgreSQL
│   ├── migrate-storage.ts            # Uploads 18 assets to product-assets bucket & links SKU URLs
│   └── verify-migration.ts           # Compares SQLite vs. Supabase row counts & Storage objects
├── server/
│   ├── app.ts                        # Express app factory (used by both server.ts and api/index.ts)
│   ├── db.ts                         # Local SQLite fallback & seed bootstrap
│   ├── liveDatasets.ts               # Live Open Food Facts, openFDA & retail catalog sync
│   ├── repository.ts                 # Supabase-first DB, Auth, Storage & stateless operator layer
│   ├── supabaseClient.ts             # Server-side Supabase Admin & Auth clients (HTTPS/SSRF guarded)
│   └── supabaseStore.ts              # Boot hydration & registry sync helpers
├── supabase/
│   ├── schema.sql                    # Combined idempotent 16-table DDL + RLS + Storage setup
│   └── migrations/
│       ├── 001_initial_verifeast_schema.sql
│       ├── 002_rls_policies_and_storage.sql
│       └── 003_complaints.sql
├── src/
│   ├── lib/supabaseClient.ts         # Browser-safe Supabase client (public anon key only)
│   ├── components/                   # React UI components
│   ├── data/verifeastData.ts         # Verified SKU metadata & asset fallbacks
│   └── types/verifeast.ts            # Shared TypeScript interfaces
├── server.ts                         # Local Node / AI Studio dev server entrypoint (port 3000)
├── vercel.json                       # Vercel build, output & /api/* + SPA rewrites
├── vite.config.ts                    # Vite + Tailwind v4 configuration
└── .env.example                      # Environment variable reference
```

---

## Supabase Setup & Data Migration

1. **Apply Database Schema, RLS Policies & Storage Buckets:**
   Open your **Supabase Dashboard → SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql) (or apply `001_initial_verifeast_schema.sql`, `002_rls_policies_and_storage.sql`, and `003_complaints.sql` in order).
   This provisions all **16** PostgreSQL tables (`verified_skus`, `lab_reports`, `fail_wall`, `recalls`, `users`, `payment_methods`, `pantry_items`, `orders`, `subscriptions`, `transactions`, `external_recalls`, `dataset_sync_meta`, `external_catalog`, `live_fssai_alerts`, `operator_config`, `complaints`), foreign keys, performance indexes, Row Level Security policies, and `product-assets` / `pantry-scans` storage buckets.

2. **Configure Environment Variables (`.env`):**
   ```bash
   cp .env.example .env
   ```
   | Variable | Scope | Description |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` (or `VITE_SUPABASE_URL`) | Public / Client | Supabase project HTTPS URL (`https://<ref>.supabase.co`). |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `VITE_SUPABASE_ANON_KEY`) | Public / Client | Supabase publishable anon key. |
   | `NEXT_PUBLIC_APP_URL` (or `VITE_PUBLIC_APP_URL`) | Public / Client | Production Vercel domain (`https://verifeast.vercel.app`) encoded into scannable product QR codes. |
   | `SUPABASE_URL` | Server-only | Supabase project HTTPS URL for server API routes. |
   | `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Supabase `service_role` secret key (never prefix with `VITE_` or `NEXT_PUBLIC_`). |
   | `OPERATOR_TOKEN_SECRET` | **Server-only** | Secret used to HMAC-sign stateless operator tokens across Vercel serverless invocations. |
   | `ADMIN_PASSCODE` | **Server-only** | Passcode for Operator Lab Report & Recall routes. |
   | `GEMINI_API_KEY` | **Server-only** | Google Gemini API key for label OCR & live regulatory grounding. |
   | `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | **Server-only** | Optional Razorpay keys for live INR checkout & HMAC signature verification. |
   | `APP_URL` | Server-only | Deployed Vercel production URL (used for auth recovery & fallback QR redirects). |

3. **Run Data & Storage Migration Scripts:**
   ```bash
   npm run migrate:supabase   # Migrates all local SQLite records (including 7,786 external_catalog rows)
   npm run migrate:storage    # Uploads product photography to Supabase Storage 'product-assets' bucket
   npm run verify:supabase    # Audits exact SQLite vs. Supabase row counts and Storage objects
   ```

---

## Deploying to Production (GitHub → Vercel)

1. **Push to GitHub:**
   ```bash
   git init
   git add .
   git commit -m "Configure VeriFeast for Supabase, GitHub, and Vercel production"
   git branch -M main
   git remote add origin <YOUR_GITHUB_REPO_URL>
   git push -u origin main
   ```
   > `.env`, `data/*.db*`, and `data/backups/` are excluded by `.gitignore` so secrets and local database snapshots are never pushed.

2. **Import into Vercel:**
   - Create a new Vercel project linked to your GitHub repository.
   - Vercel automatically detects `vercel.json` (`npm run build` → `dist/`, `/api/*` → `api/index.ts`).
   - Add environment variables separately for **Production** and **Preview** in **Vercel → Project Settings → Environment Variables** (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPERATOR_TOKEN_SECRET`, `ADMIN_PASSCODE`, `GEMINI_API_KEY`, and optional `RAZORPAY_*`).
   - Verify `/api/health` returns `{"status":"ok","database":"supabase","runtime":"vercel-serverless"}` on the deployed URL.

---

## Local Development & Verification

```bash
npm install
npm run lint     # TypeScript check (tsc --noEmit)
npm run build    # Production Vite SPA build into dist/
npm run dev      # Express API + Vite dev server on http://localhost:3000
```
