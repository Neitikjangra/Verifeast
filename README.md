# Verifeast

India's neutral food safety referee — inspect kitchen staples against independent NABL laboratory reports, compare brands in the **Verifeast Index & Fail Wall**, track 5-report **Batch Safety Trends**, and shop batch-verified everyday staples with live barcode & recall checks.

---

## Core Capabilities

- **Pantry Passport (`PantryPassportSection`)**
  - Inspect packaged staples by EAN-13 barcode, product name, batch ID, or live camera label scan (via server-side Gemini Vision when `GEMINI_API_KEY` is configured).
  - Cross-checks products against verified NABL lab reports, live Open Food Facts v2 metadata, retail catalog registries, and openFDA recall feeds.
  - Save inspected jars into your personal pantry ledger and claim automatic INR recall refunds if an active batch recall is issued.

- **Verifeast Index & Fail Wall (`VerifeastIndexSection`)**
  - Transparent pass/fail registry of Indian retail staples showing tested parameters, measured readings vs. FSSAI legal limits, NABL lab certificate references, and verified safer alternatives.
  - Live regulatory and recall monitoring with one-click dataset refresh (`POST /api/datasets/sync` and `POST /api/failwall/sync-live`).
  - Built-in **Operator Console** for publishing new lab reports and issuing batch recalls (protected by `ADMIN_PASSCODE` / claimed operator credentials).

- **Batch-Verified Storefront (`StorefrontSection`, `ProductDetailModal`, `BatchSafetyTrendChart`)**
  - Curated storefront of verified everyday staples (spices, cold-pressed oils, millets, unrefined sweeteners) with lot/shelf-life metadata, batch QR codes (`BatchQrCode`), and downloadable/inspectable lab dossiers (`LabReportModal`).
  - Interactive **Batch Safety Trend** visualization powered by Recharts (`ComposedChart`) displaying purity scores and check pass rates across the latest 5 certified lab and registry audits for each SKU.
  - One-time checkout and refill subscription cadences via `BagDrawer`, with optional live Razorpay HMAC verification.

- **Private User Profile & Subscriptions (`ProfileSection`)**
  - Dedicated authenticated account section with saved delivery address/pincode, recall email/SMS preferences, saved payment methods, order history, refund ledger, and active subscription controls (pause/resume/skip/cancel).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), Recharts, Motion, Lucide React, `qrcode`
- **Backend:** Node.js (22+), Express, `tsx`, server-side `@google/genai`
- **Database & Persistence:**
  - Local runtime cache via Node built-in `node:sqlite` (`data/verifeast.db`)
  - Direct cloud persistence via **Supabase PostgreSQL** (`supabase/schema.sql` + `server/supabaseStore.ts`) with Row Level Security enabled across all tables

---

## Project Structure

```text
.
├── index.html                  # HTML entry & typography metadata
├── metadata.json               # Application manifest & capabilities
├── package.json                # Scripts & dependencies
├── server.ts                   # Express server, API routes & Vite dev middleware
├── vite.config.ts              # Vite + Tailwind v4 configuration
├── .env.example                # Environment variable template
├── supabase/
│   └── schema.sql              # Complete PostgreSQL DDL & RLS policies (12 tables)
├── server/
│   ├── db.ts                   # SQLite schema, seed bootstrap & query helpers
│   ├── liveDatasets.ts         # Live Open Food Facts, openFDA & catalog sync
│   └── supabaseStore.ts        # Server-side Supabase PostgREST sync & hydration
└── src/
    ├── App.tsx                 # Main application shell & view routing
    ├── main.tsx                # React mount point
    ├── types/verifeast.ts      # Shared TypeScript interfaces
    ├── data/verifeastData.ts   # Verified SKU metadata & studio imagery map
    ├── assets/images/          # Studio product photography
    └── components/
        ├── BagDrawer.tsx
        ├── BatchQrCode.tsx
        ├── BatchSafetyTrendChart.tsx
        ├── Header.tsx
        ├── LabReportModal.tsx
        ├── PantryPassportSection.tsx
        ├── ProductDetailModal.tsx
        ├── ProfileSection.tsx
        ├── StorefrontSection.tsx
        ├── VerdictText.tsx
        └── VerifeastIndexSection.tsx
```

---

## Getting Started

### Prerequisites

- **Node.js 22+** (required for built-in `node:sqlite` and native `fetch`)
- **npm** or **bun**

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in the keys you need:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Optional (for AI label scan) | Server-side Gemini API key for OCR/label verification via `@google/genai`. |
| `APP_URL` | Optional | Public URL where the app is hosted. |
| `SUPABASE_URL` | Recommended for production | Your Supabase project HTTPS URL (e.g., `https://<project-ref>.supabase.co`). |
| `SUPABASE_SERVICE_ROLE_KEY` | Recommended for production | Supabase `service_role` key used strictly on the server for database sync. |
| `RAZORPAY_KEY_ID` | Optional | Razorpay Key ID for live INR checkout. |
| `RAZORPAY_KEY_SECRET` | Optional | Razorpay Key Secret for server-side HMAC signature verification. |
| `ADMIN_PASSCODE` | Optional | Passcode for Operator Lab Publisher & Recall Issuer routes. If omitted, can be claimed once on first launch. |

### 3. Set Up Supabase PostgreSQL (Recommended for Production)

1. Open your Supabase project's **SQL Editor** and execute [`supabase/schema.sql`](supabase/schema.sql). This creates all 12 tables with Row Level Security (`ENABLE ROW LEVEL SECURITY`) enabled:
   - `verified_skus`, `lab_reports`, `fail_wall`, `recalls`
   - `users`, `payment_methods`, `pantry_items`, `orders`, `subscriptions`, `transactions`
   - `external_recalls`, `dataset_sync_meta`
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in your `.env` (or hosting provider secrets).
3. On server boot, `hydrateFromSupabaseOnBoot` hydrates user/ledger state from Supabase into the local runtime cache and pushes registry/mutation updates directly back to Supabase.

> **Note:** If `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are not configured, the app still runs cleanly against the local SQLite database (`data/verifeast.db`).

### 4. Run Locally

Start the development server (Express API + Vite middleware on **port 3000**):

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 5. Build & Type-Check

```bash
npm run lint    # Runs tsc --noEmit
npm run build   # Builds frontend bundle into dist/
npm start       # Runs production server (node server.ts)
```

---

## API Overview

| Group | Endpoints |
| --- | --- |
| **Catalog & Verification** | `GET /api/bootstrap`, `GET /api/verify/:code`, `GET /api/skus/:id/safety-trend`, `POST /api/datasets/sync` |
| **Pantry Passport** | `GET /api/passport/catalog-search`, `POST /api/passport/inspect`, `POST /api/pantry`, `DELETE /api/pantry/:id` |
| **Auth & Profile** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `PATCH /api/profile` |
| **Payments, Orders & Refills** | `POST /api/payment-methods`, `PATCH /api/payment-methods/:id/default`, `DELETE /api/payment-methods/:id`, `POST /api/payments/create-order`, `POST /api/orders`, `PATCH /api/subscriptions/:id`, `POST /api/recalls/claim` |
| **Fail Wall & Operator Console** | `POST /api/failwall/sync-live`, `GET /api/operator/status`, `POST /api/operator/claim`, `POST /api/operator/login`, `POST /api/operator/publish-report`, `POST /api/operator/issue-recall` |

---

## Security Practices

- All API keys and service secrets (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `ADMIN_PASSCODE`) remain strictly server-side in environment variables and are never exposed to the client bundle.
- `server/supabaseStore.ts` enforces strict `https://` validation and blocks private/loopback hosts before sending requests.
- Protected user, pantry, order, recall-claim, and operator routes require valid bearer authentication and fail closed with HTTP `401`.
- Never commit `.env` or local SQLite database files containing user data to version control.
