# Verifeast

India's neutral food safety referee — inspect kitchen staples against independent lab reports, compare brands in the **Verifeast Index & Fail Wall**, follow live **Batch Safety Trends**, and shop batch-verified everyday staples with live barcode and recall checks.

| | |
| --- | --- |
| **Live app** | https://verifeast.vercel.app |
| **Health check** | https://verifeast.vercel.app/api/health |
| **Source** | https://github.com/Neitikjangra/Verifeast |
| **Database** | Supabase PostgreSQL (16 tables, RLS on every table, Realtime enabled) |

**Stack:** React 19 · Vite 8 · Tailwind CSS v4 · Recharts · Express 4 API (one Vercel serverless function) · Supabase (Postgres, Auth, Storage, Realtime) · Google Gemini · Razorpay.

---

## Real data only

Every screen is backed by the production database or a live public API. There is no demo, mock or seeded product data in the code — if a table is empty, the UI shows an empty state rather than placeholder rows.

| Section | Where its data comes from | How it stays current |
| --- | --- | --- |
| Storefront & product pages | `verified_skus` in Supabase | Supabase Realtime + 60 s refresh |
| Lab report dossiers & charts | `lab_reports` + live Open Food Facts v2 and openFDA lookups (`GET /api/reports/:id/live`) | Fetched live when opened |
| Batch Safety Trend graph | This SKU's live Open Food Facts checks, compared with real same-commodity peers from Open Food Facts, openFDA recalls and `lab_reports` (`GET /api/skus/:id/safety-trend`) | Fetched live, cached 10 min |
| Verifeast Index & Fail Wall | `lab_reports`, `fail_wall` | Supabase Realtime + 60 s refresh |
| Recall Radar | `recalls` (Verifeast-issued) + `external_recalls` (openFDA food enforcement) | Realtime; openFDA sync button |
| Live FSSAI alerts | `live_fssai_alerts`, produced by Gemini with Google Search grounding | Realtime; sync button (throttled to once per 30 min) |
| Pantry Passport scan | Gemini Vision label reading → matched against `lab_reports`, `recalls`, `external_catalog`, Open Food Facts | Per scan |
| Retail catalog search | `external_catalog` (Hugging Face / Kaggle Indian retail datasets) | Dataset sync (throttled to once per 6 h) |
| Profile, pantry, orders, refunds, subscriptions | `users`, `pantry_items`, `orders`, `transactions`, `subscriptions`, `payment_methods` — each user sees only their own rows | Per request |
| Policies self-audit | Live row counts and checks (`GET /api/policies/audit`) | Per request |
| Complaints | `complaints` | Per request |

Only brand logos, product photography and the delivery pincode hub list are static reference assets (`src/data/verifeastData.ts`).

---

## Core capabilities

- **Pantry Passport** — look up any packaged staple by EAN-13 barcode, product name, batch ID or a photo of its label. Gemini Vision reads the brand, product, batch, FSSAI licence and dates from the photo; the server then cross-checks lab reports, recalls, the retail catalog and Open Food Facts. Verified jars can be saved to your household pantry, which is checked against new recalls.
- **Verifeast Index & Fail Wall** — plain-English pass/fail registry of Indian staples with tested parameters, readings against FSSAI limits, lab certificate references, category/risk analytics and safer alternatives.
- **Batch-verified storefront** — products with real packing dates, scannable batch QR codes (resolving to `/?verify=…` on the production domain), inspectable lab dossiers and the Batch Safety Trend chart.
- **Checkout** — one-time orders and 15/30/45-day refill subscriptions. Prices are always computed on the server. With Razorpay configured, UPI/card payments are verified server-side (signature, amount, currency, order and capture status) and each payment can be used for only one order. Without Razorpay keys the store automatically offers Cash on Delivery only.
- **Recall refunds** — claiming a recalled pantry item issues a real Razorpay refund for the original payment, or files the claim as *Pending Review* when no gateway payment exists. Double claims are rejected.
- **Operator console** — passcode-protected publishing of lab reports (lab name and certificate number required, duplicate batches rejected) and batch recalls, using stateless HMAC-signed operator tokens.
- **Accounts** — Supabase Auth on the server with HttpOnly session and refresh cookies, so sessions survive token expiry without exposing tokens to the page.
- **Policies & complaints** — Terms, Privacy, Refund & cancellation, Grievance officer, a CCPA dark-pattern self-audit, and a complaint form that stores trackable tickets.

### AI (Google Gemini)

- Models are tried in order: `GEMINI_MODEL` (optional override), then `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`. Overloaded (503), rate-limited (429) or retired (404) models fall through to the next one, and the last model that worked is tried first next time.
- Each model gets at most 9 s (15 s for the last one), busy models get one more try after a short pause, and the whole chain is capped at 22 s so a request always finishes inside Vercel's 30 s function limit.
- **Label scanning and ingredient audits** work on the free Gemini tier.
- **Live FSSAI alerts and web-grounded safety notes** use Google Search grounding, which Google only allows on a Gemini project **with billing enabled**. Without it those two features stay empty; everything else keeps working.

---

## Project structure

```text
.
├── api/
│   └── index.ts                      # Vercel serverless entrypoint for /api/*
├── scripts/
│   ├── migrate-sqlite-to-supabase.ts # One-off copy of a local SQLite backup into Supabase
│   ├── migrate-storage.ts            # Uploads product images to the product-assets bucket
│   └── verify-migration.ts           # Compares SQLite vs. Supabase row counts & storage
├── server/
│   ├── app.ts                        # Express app: routes, payments, Gemini, operator, sync
│   ├── db.ts                         # Local SQLite fallback (schema only, no seed data)
│   ├── liveDatasets.ts               # Open Food Facts, openFDA & retail catalog sync
│   ├── repository.ts                 # Supabase-first data, auth & storage layer
│   └── supabaseClient.ts             # Server-side Supabase admin & auth clients
├── supabase/
│   ├── schema.sql                    # Combined idempotent DDL + RLS + storage setup
│   └── migrations/
│       ├── 001_initial_verifeast_schema.sql
│       ├── 002_rls_policies_and_storage.sql
│       ├── 003_complaints.sql
│       ├── 003a_backfill_missing_tables.sql   # Creates any of the 4 later tables a project is missing
│       └── 004_realtime_and_sku_uniqueness.sql # Realtime publication + unique barcode / payment indexes
├── src/
│   ├── App.tsx                       # App shell, data loading, Realtime subscriptions
│   ├── components/                   # React UI components
│   ├── lib/supabaseClient.ts         # Browser Supabase client (public anon key only)
│   ├── data/verifeastData.ts         # Static logos, images & pincode hubs (no product data)
│   └── types/verifeast.ts            # Shared TypeScript types
├── server.ts                         # Local dev server (Express + Vite, port 3000)
├── vercel.json                       # Build output, 30 s function limit, rewrites
└── .env.example                      # Environment variable reference
```

---

## Database (Supabase)

Run the migrations in order in **Supabase Dashboard → SQL Editor**. All of them are idempotent and additive — safe to re-run, and none delete or rewrite existing rows.

1. `001_initial_verifeast_schema.sql` — core tables, foreign keys, indexes
2. `002_rls_policies_and_storage.sql` — Row Level Security policies and storage buckets
3. `003_complaints.sql` — grievance registry
4. `003a_backfill_missing_tables.sql` — creates `complaints`, `operator_config`, `live_fssai_alerts` and `external_catalog` if absent
5. `004_realtime_and_sku_uniqueness.sql` — adds the six public registry tables to `supabase_realtime`, one SKU per barcode, one order per gateway payment ID

The 16 tables: `verified_skus`, `lab_reports`, `fail_wall`, `recalls`, `users`, `payment_methods`, `pantry_items`, `orders`, `subscriptions`, `transactions`, `external_recalls`, `dataset_sync_meta`, `external_catalog`, `live_fssai_alerts`, `operator_config`, `complaints`.

**Security model:** the browser uses only the public anon key, and only for read-only Realtime events on public registry tables. Every write and every private read goes through the API using the server-only `service_role` key. `operator_config` has no public policy at all.

---

## Environment variables

Copy `.env.example` to `.env` for local work, and set the same values in **Vercel → Project Settings → Environment Variables** for Production (and Preview if used). Redeploy after changing them.

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` | Browser | Yes | Supabase project URL (enables Realtime in the browser) |
| `VITE_SUPABASE_ANON_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser | Yes | Supabase public anon key |
| `VITE_PUBLIC_APP_URL` / `NEXT_PUBLIC_APP_URL` | Browser | Yes | Production domain encoded into product QR codes |
| `SUPABASE_URL` | Server | Yes | Supabase project URL for the API |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server secret** | Yes | Full database access — never prefix with `VITE_` or `NEXT_PUBLIC_` |
| `ADMIN_PASSCODE` | **Server secret** | Yes | Operator console passcode |
| `OPERATOR_TOKEN_SECRET` | **Server secret** | Yes | Signs operator tokens across serverless instances |
| `GEMINI_API_KEY` | **Server secret** | For AI | Label scanning, ingredient audit, FSSAI alerts |
| `GEMINI_MODEL` | Server | No | Comma-separated models to try before the built-in chain |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | **Server secret** | For UPI/card | Without them checkout is Cash on Delivery only |
| `RAZORPAY_WEBHOOK_SECRET` | **Server secret** | For webhooks | Verifies `POST /api/payments/webhook` |
| `APP_URL` | Server | No | Production URL for auth recovery links and QR fallbacks |

`GET /api/health` reports which integrations are active on a deployment, without revealing any values:

```json
{ "status": "ok", "database": "supabase", "runtime": "vercel-serverless",
  "integrations": { "gemini": true, "razorpay": true, "operatorPasscode": true, "browserRealtime": true } }
```

---

## Deploying (GitHub → Vercel)

Vercel builds every push to `main` automatically:

1. Push to `main` on GitHub.
2. Vercel runs `npm run build` (output `dist/`) and serves `/api/*` from `api/index.ts`, as configured in `vercel.json`.
3. Check `https://verifeast.vercel.app/api/health` — `database` should be `supabase` and every integration you configured should be `true`.

`.env`, local SQLite files and backups are git-ignored, so secrets and local data are never pushed.

---

## Local development

Requires Node.js 22.5 or newer.

```bash
npm install --no-package-lock   # the repo is locked with bun.lock, which Vercel uses
npm run lint                    # TypeScript check
npm run build                   # production build into dist/
npm run dev                     # API + Vite dev server on http://localhost:3000
```

> **Careful:** with a `.env` that contains the production Supabase keys, `npm run dev` reads and writes the **production** database. To experiment safely, run with the Supabase variables blanked out and a scratch data folder — the app then falls back to a local SQLite file:
>
> ```bash
> SUPABASE_URL= SUPABASE_SERVICE_ROLE_KEY= VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= \
> VERIFEAST_DATA_DIR=./.local-data npm run dev
> ```
>
> Confirm `http://localhost:3000/api/health` shows `"database": "sqlite"` before making changes.
