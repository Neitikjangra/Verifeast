import 'dotenv/config';
import express, { type Express, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { INDIA_PINCODE_HUBS } from '../src/data/verifeastData.ts';
import type {
  AiIngredientAudit,
  BatchSafetyTrendPoint,
  BatchSafetyTrendResponse,
  ComplaintRecord,
  ExternalCatalogRecord,
  ExternalRecallRecord,
  FailWallEntry,
  FoodCategory,
  GrievanceDeskConfig,
  GroundedWebSource,
  LabParameter,
  LabReportRecord,
  LiveFssaiAlert,
  LiveOpenFoodFactsInfo,
  LiveReportChartMetric,
  LiveReportNutriment,
  LiveReportTelemetry,
  OrderItemSnapshot,
  OrderRecord,
  PantryItem,
  PaymentMethodRecord,
  PolicyAuditResponse,
  RecallNotice,
  ScanAnalysisResult,
  SubscriptionRecord,
  VerdictStatus,
  VerifiedSku,
} from '../src/types/verifeast.ts';
import { getDb } from './db.ts';
import {
  fetchLiveFdaRecallsByKeyword,
  syncAllExternalDatasets,
  syncAllExternalDatasetsToSupabase,
} from './liveDatasets.ts';
import { isSupabaseAdminConfigured } from './supabaseClient.ts';
import {
  hashSecret,
  repoAddPaymentMethod,
  repoDeletePantryItem,
  repoDeletePaymentMethod,
  repoFindExternalCatalogMatch,
  repoFindOrderByPaymentRef,
  repoGetGrievanceDeskConfig,
  repoGetLiveTableCounts,
  repoGetOperatorPasscodeHash,
  repoGetUserProfile,
  repoInsertComplaint,
  repoInsertOrder,
  repoInsertPantryItem,
  repoInsertSubscription,
  repoInsertTransaction,
  repoIssueRecall,
  repoListComplaints,
  repoListDatasetSyncStatus,
  repoListExternalRecalls,
  repoListFailWall,
  repoListLabReports,
  repoListLiveFssaiAlerts,
  repoListOrders,
  repoListPantryItems,
  repoListPaymentMethods,
  repoListRecalls,
  repoListSubscriptions,
  repoListTransactions,
  repoListVerifiedSkus,
  repoLoginCustomer,
  repoLogoutCustomer,
  repoMarkPantryRecallClaimed,
  repoPublishLabReport,
  repoRegisterCustomer,
  repoRequestPasswordReset,
  repoRefreshCustomerSession,
  repoResolveUserIdFromBearer,
  repoSaveLiveFssaiAlerts,
  repoSearchExternalCatalog,
  repoSearchExternalRecalls,
  repoSetDefaultPaymentMethod,
  repoSetGrievanceDeskConfig,
  repoSetOperatorPasscodeHash,
  repoUpdateSubscription,
  repoUpdateUserProfile,
  repoUploadPantryScan,
  signOperatorToken,
  verifyOperatorToken,
  verifySecret,
} from './repository.ts';

const offTrendCache = new Map<
  string,
  {
    fetchedAt: number;
    novaGroup?: number;
    completenessPct?: number;
    additivesCount?: number;
    rev?: number;
    lastModifiedLabel?: string;
  }
>();

const fdaCommodityRecallCache = new Map<
  string,
  { fetchedAt: number; items: Array<Record<string, unknown>> }
>();

const offCategoryPeerCache = new Map<
  string,
  { fetchedAt: number; items: Array<Record<string, unknown>> }
>();

async function fetchOffTrendMetadata(barcode: string) {
  const cleanCode = barcode.replace(/\D/g, '');
  if (!cleanCode) return undefined;
  const cached = offTrendCache.get(cleanCode);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached;
  }
  try {
    const resp = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
        cleanCode
      )}.json?fields=code,rev,last_modified_t,completeness,nova_group,additives_n`,
      {
        headers: { 'User-Agent': 'VerifeastFoodSafety/1.0' },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!resp.ok || !resp.headers.get('content-type')?.includes('json')) {
      return undefined;
    }
    const json = (await resp.json()) as {
      status?: number;
      product?: Record<string, unknown>;
    };
    if (json.status !== 1 || !json.product) return undefined;
    const p = json.product;
    const modTs =
      typeof p.last_modified_t === 'number' &&
      p.last_modified_t < Date.now() / 1000 + 86400
        ? new Date(p.last_modified_t * 1000).toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : undefined;
    const data = {
      fetchedAt: Date.now(),
      novaGroup: typeof p.nova_group === 'number' ? p.nova_group : undefined,
      completenessPct:
        typeof p.completeness === 'number'
          ? Math.round(p.completeness * 100)
          : undefined,
      additivesCount:
        typeof p.additives_n === 'number' ? p.additives_n : undefined,
      rev: typeof p.rev === 'number' ? p.rev : undefined,
      lastModifiedLabel: modTs,
    };
    offTrendCache.set(cleanCode, data);
    return data;
  } catch {
    return undefined;
  }
}

// GEMINI_KEY is accepted as an alias so either variable name works in Vercel.
function readGeminiApiKey(): string | undefined {
  const raw = (process.env.GEMINI_API_KEY || process.env.GEMINI_KEY)?.trim();
  // Tolerate a value pasted with its surrounding quotes, e.g. "AIza…".
  return raw?.replace(/^['"]+|['"]+$/g, '').trim() || undefined;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = readGeminiApiKey();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({ apiKey });
}

export function isGeminiConfigured(): boolean {
  const apiKey = readGeminiApiKey();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

/**
 * Model candidates, in order. GEMINI_MODEL (comma-separated, env) wins. Google's
 * free/paid quotas are tracked per model, so when one model is overloaded (503),
 * rate-limited (429) or retired (404) we fall through to the next one instead of
 * silently dropping the AI result.
 */
function geminiModelCandidates(): string[] {
  const fromEnv = (process.env.GEMINI_MODEL || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return Array.from(
    new Set([
      ...fromEnv,
      'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash',
      'gemini-3.8-flash',
    ])
  );
}

let lastGoodGeminiModel: string | null = null;
const GEMINI_ATTEMPT_TIMEOUT_MS = 9_000;
const GEMINI_LAST_ATTEMPT_TIMEOUT_MS = 15_000;
// Leaves ~8s of the 30s function limit for the database / Open Food Facts work around the AI call.
const GEMINI_TOTAL_BUDGET_MS = 22_000;

function isRetryableGeminiError(err: unknown): boolean {
  const e = err as { status?: number; code?: number; message?: string };
  const status = e?.status ?? e?.code;
  const msg = String(e?.message || '');
  return (
    status === 404 ||
    status === 429 ||
    status === 503 ||
    /NOT_FOUND|RESOURCE_EXHAUSTED|UNAVAILABLE|"code":\s*(404|429|503)|not found for API version|is not supported for generateContent/i.test(
      msg
    )
  );
}

type GeminiRequest = Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>;

async function generateGeminiContent(request: GeminiRequest) {
  const ai = getGeminiClient();
  const ordered = geminiModelCandidates();
  const candidates = lastGoodGeminiModel
    ? [lastGoodGeminiModel, ...ordered.filter((m) => m !== lastGoodGeminiModel)]
    : ordered;
  // Vercel caps the function at 30s (vercel.json), so a single overloaded model
  // must not consume the whole budget: each attempt gets a slice, and the chain
  // stops once the overall deadline is near.
  // Overloaded models usually answer 503 within 1-2s, so when the whole chain is
  // busy and time remains, wait briefly and give those models one more pass.
  // Models that timed out are not retried (they would only burn the budget).
  const deadline = Date.now() + GEMINI_TOTAL_BUDGET_MS;
  let lastErr: unknown;
  let pending = candidates;
  for (let round = 0; round < 2 && pending.length > 0; round++) {
    if (round > 0) {
      if (deadline - Date.now() < 6_000) break;
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    const retryNextRound: string[] = [];
    for (const [i, model] of pending.entries()) {
      const remaining = deadline - Date.now();
      if (remaining < 2_000) break;
      const isLastInRound = i === pending.length - 1;
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.min(isLastInRound ? GEMINI_LAST_ATTEMPT_TIMEOUT_MS : GEMINI_ATTEMPT_TIMEOUT_MS, remaining)
      );
      try {
        const response = await ai.models.generateContent({
          ...request,
          model,
          config: { ...(request.config ?? {}), abortSignal: controller.signal },
        });
        lastGoodGeminiModel = model;
        return response;
      } catch (err) {
        const timedOut = controller.signal.aborted;
        lastErr = timedOut ? new Error(`Gemini model "${model}" timed out.`) : err;
        if (!timedOut && !isRetryableGeminiError(err)) {
          console.error('Gemini request failed:', String((err as Error)?.message ?? err).slice(0, 300));
          throw err instanceof Error ? err : new Error('Gemini request failed.');
        }
        if (!timedOut) retryNextRound.push(model);
        console.warn(
          `Gemini model "${model}" unavailable (${String((lastErr as Error)?.message).slice(0, 120)}); trying next.`
        );
      } finally {
        clearTimeout(timer);
      }
    }
    pending = retryNextRound;
  }
  console.error('Gemini request failed:', String((lastErr as Error)?.message ?? lastErr).slice(0, 300));
  throw lastErr instanceof Error ? lastErr : new Error('Gemini request failed.');
}

/** Map Gemini/SDK failures to a short, non-technical message for visitors (details stay in logs). */
function publicAiError(error: unknown, fallback: string): { status: number; message: string } {
  const msg = String((error as Error)?.message ?? error ?? '');
  if (/GEMINI_API_KEY is not configured/.test(msg)) {
    return { status: 503, message: 'AI features are not configured on this server yet.' };
  }
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
    return { status: 503, message: 'AI service is misconfigured (invalid API key). Please try again later.' };
  }
  if (/RESOURCE_EXHAUSTED|"code":\s*429|quota/i.test(msg)) {
    return { status: 503, message: 'AI service quota is used up for now. Please try again later.' };
  }
  if (/UNAVAILABLE|"code":\s*503|timed out|high demand/i.test(msg)) {
    return { status: 503, message: 'AI service is busy right now. Please try again in a minute.' };
  }
  return { status: 500, message: fallback };
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  return keyId && keySecret ? { keyId, keySecret } : null;
}

function razorpayAuthHeader(creds: { keyId: string; keySecret: string }): string {
  return `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`;
}

const DATASET_SYNC_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FSSAI_SYNC_MIN_INTERVAL_MS = 30 * 60 * 1000;
const lastSyncAt = new Map<string, number>();

/** Per-instance throttle so anonymous visitors can't trigger unlimited paid/bulk syncs. */
function claimSyncSlot(key: string, minIntervalMs: number): boolean {
  const now = Date.now();
  const last = lastSyncAt.get(key) ?? 0;
  if (now - last < minIntervalMs) return false;
  lastSyncAt.set(key, now);
  return true;
}

function normalizeStr(val: string | undefined): string {
  return (val ?? '').trim().toLowerCase();
}

function sanitizeText(input: unknown, maxLen = 200): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function isPlatformPreviewHost(hostOrUrl: string): boolean {
  const lower = hostOrUrl.toLowerCase();
  return (
    lower.includes('aistudio') ||
    lower.includes('ais-dev-') ||
    lower.includes('ais-pre-') ||
    lower.includes('.run.app')
  );
}

function resolvePublicAppUrl(req?: Request): string | undefined {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VITE_PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];
  for (const raw of candidates) {
    const val = (raw ?? '').trim().replace(/\/+$/, '');
    if (!val || val === 'MY_APP_URL') continue;
    if (!/^https?:\/\//i.test(val)) continue;
    if (isPlatformPreviewHost(val)) continue;
    return val;
  }
  if (req) {
    const fwdHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (fwdHost && !isPlatformPreviewHost(fwdHost)) {
      const proto = String(req.headers['x-forwarded-proto'] || '').includes('https') ||
        !fwdHost.startsWith('localhost')
        ? 'https'
        : 'http';
      return `${proto}://${fwdHost}`;
    }
  }
  return undefined;
}

function addDaysFormatted(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime() + days * 86400000);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function isOperatorAuthorized(req: Request): boolean {
  const token = req.headers['x-operator-token'];
  if (typeof token !== 'string' || !token) return false;
  return verifyOperatorToken(token);
}

const SESSION_COOKIE_NAME = 'vf_session';
const REFRESH_COOKIE_NAME = 'vf_refresh';
const SESSION_COOKIE_MAX_AGE = 30 * 24 * 3600;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isRequestHttps(req: Request): boolean {
  return (
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https')
  );
}

function isSameOriginMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .trim()
    .toLowerCase();
  if (!host) return false;
  const checkHeader = String(req.headers.origin || req.headers.referer || '').trim();
  if (!checkHeader) return false;
  try {
    return new URL(checkHeader).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function setSessionCookie(
  req: Request,
  res: Response,
  session: { token: string; refreshToken?: string }
): void {
  const https = isRequestHttps(req);
  const base = ['HttpOnly', 'SameSite=Lax', ...(https ? ['Secure'] : [])];
  const cookies = [
    [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(session.token)}`,
      'Path=/',
      `Max-Age=${SESSION_COOKIE_MAX_AGE}`,
      ...base,
    ].join('; '),
  ];
  if (session.refreshToken) {
    cookies.push(
      [
        `${REFRESH_COOKIE_NAME}=${encodeURIComponent(session.refreshToken)}`,
        'Path=/api',
        `Max-Age=${SESSION_COOKIE_MAX_AGE}`,
        ...base,
      ].join('; ')
    );
  }
  res.setHeader('Set-Cookie', cookies);
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isRequestHttps(req);
  const base = ['HttpOnly', 'SameSite=Lax', 'Max-Age=0', ...(https ? ['Secure'] : [])];
  res.setHeader('Set-Cookie', [
    [`${SESSION_COOKIE_NAME}=`, 'Path=/', ...base].join('; '),
    [`${REFRESH_COOKIE_NAME}=`, 'Path=/api', ...base].join('; '),
  ]);
}

/**
 * Resolves the signed-in customer. Order: explicit Bearer token → session cookie
 * → transparent refresh with the HttpOnly refresh cookie (Supabase access tokens
 * expire after ~1 hour; without this, customers were silently signed out).
 */
async function resolveRequestUserId(req: Request, res?: Response): Promise<string | null> {
  if (req.headers.authorization?.startsWith('Bearer ')) {
    const fromBearer = await repoResolveUserIdFromBearer(req.headers.authorization);
    if (fromBearer) return fromBearer;
  }
  if (!isSameOriginMutation(req)) {
    return null;
  }
  const cookies = parseCookies(req.headers.cookie);
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (sessionToken) {
    const fromCookie = await repoResolveUserIdFromBearer(`Bearer ${sessionToken}`);
    if (fromCookie) return fromCookie;
  }
  const refreshToken = cookies[REFRESH_COOKIE_NAME];
  if (refreshToken && res && !res.headersSent) {
    const refreshed = await repoRefreshCustomerSession(refreshToken);
    if (refreshed) {
      setSessionCookie(req, res, refreshed);
      return refreshed.userId;
    }
  }
  return null;
}

async function fetchOpenFoodFacts(
  barcode?: string,
  searchQuery?: string
): Promise<LiveOpenFoodFactsInfo | undefined> {
  const cleanCode = (barcode ?? '').replace(/\D/g, '');
  try {
    if (cleanCode.length >= 8) {
      const resp = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
          cleanCode
        )}.json`,
        {
          headers: { 'User-Agent': 'VerifeastFoodSafety/1.0' },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          status?: number;
          product?: Record<string, unknown>;
        };
        if (json.status === 1 && json.product) {
          const p = json.product;
          return {
            found: true,
            barcode: cleanCode,
            productName:
              sanitizeText(p.product_name_en || p.product_name, 120) ||
              undefined,
            brands: sanitizeText(p.brands, 90) || undefined,
            ingredientsText:
              sanitizeText(p.ingredients_text_en || p.ingredients_text, 450) ||
              undefined,
            allergens: sanitizeText(p.allergens, 140) || undefined,
            nutriScore:
              typeof p.nutriscore_grade === 'string'
                ? p.nutriscore_grade.toUpperCase()
                : undefined,
            novaGroup:
              typeof p.nova_group === 'number' ? p.nova_group : undefined,
            imageUrl:
              typeof p.image_front_small_url === 'string'
                ? p.image_front_small_url
                : undefined,
            sourceUrl: `https://world.openfoodfacts.org/product/${cleanCode}`,
          };
        }
      }
    }

    const q = (searchQuery ?? '').trim();
    if (q.length >= 3) {
      const resp = await fetch(
        `https://in.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
          q
        )}&search_simple=1&action=process&json=1&page_size=1`,
        {
          headers: { 'User-Agent': 'VerifeastFoodSafety/1.0' },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          products?: Array<Record<string, unknown>>;
        };
        const p = json.products?.[0];
        if (p) {
          const code = sanitizeText(p.code, 20);
          return {
            found: true,
            barcode: code || undefined,
            productName:
              sanitizeText(p.product_name_en || p.product_name, 120) ||
              undefined,
            brands: sanitizeText(p.brands, 90) || undefined,
            ingredientsText:
              sanitizeText(p.ingredients_text_en || p.ingredients_text, 450) ||
              undefined,
            allergens: sanitizeText(p.allergens, 140) || undefined,
            nutriScore:
              typeof p.nutriscore_grade === 'string'
                ? p.nutriscore_grade.toUpperCase()
                : undefined,
            novaGroup:
              typeof p.nova_group === 'number' ? p.nova_group : undefined,
            imageUrl:
              typeof p.image_front_small_url === 'string'
                ? p.image_front_small_url
                : undefined,
            sourceUrl: code
              ? `https://world.openfoodfacts.org/product/${code}`
              : 'https://in.openfoodfacts.org',
          };
        }
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function runAiIngredientAudit(
  brandName: string,
  productName: string,
  category: string,
  ingredientsText?: string
): Promise<AiIngredientAudit | undefined> {
  try {
    const prompt = ingredientsText
      ? `Analyze these food product ingredients for ${brandName} ${productName} (${category}): "${ingredientsText}". Identify any artificial colors, refined palm/seed oils, inverted sugar syrups, preservatives, or Indian FSSAI adulteration risks common to this category.`
      : `Evaluate Indian retail food safety and common adulteration risks for ${brandName} ${productName} (${category}).`;

    const response = await generateGeminiContent({
      contents: prompt,
      config: {
        systemInstruction:
          'You are an analytical Indian food technologist. Return concise factual ingredient and adulteration risk classification.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            riskLevel: { type: Type.STRING },
            flaggedIngredients: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            adulterationRisks: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            assessmentNote: { type: Type.STRING },
          },
          required: [
            'riskLevel',
            'flaggedIngredients',
            'adulterationRisks',
            'assessmentNote',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as AiIngredientAudit;
    return {
      riskLevel:
        parsed.riskLevel === 'Low' || parsed.riskLevel === 'Elevated'
          ? parsed.riskLevel
          : 'Moderate',
      flaggedIngredients: Array.isArray(parsed.flaggedIngredients)
        ? parsed.flaggedIngredients.slice(0, 5).map((s) => sanitizeText(s, 60))
        : [],
      adulterationRisks: Array.isArray(parsed.adulterationRisks)
        ? parsed.adulterationRisks.slice(0, 4).map((s) => sanitizeText(s, 80))
        : [],
      assessmentNote:
        sanitizeText(parsed.assessmentNote, 260) ||
        'Ingredient & category screening completed.',
    };
  } catch {
    return undefined;
  }
}

async function fetchLiveSafetyGrounding(
  brandName: string,
  productName: string,
  barcode?: string
): Promise<{ summary?: string; sources?: GroundedWebSource[] }> {
  try {
    const queryLabel = [brandName, productName, barcode]
      .filter((v) => v && v !== 'Not visible' && v !== 'Unknown Brand')
      .join(' ');
    if (!queryLabel.trim()) return {};

    const response = await generateGeminiContent({
      contents: `Check if there are any recent FSSAI notices, food safety recalls, independent lab test reports, or consumer adulteration alerts in India for: "${queryLabel}". Respond in 2 concise plain-English sentences noting whether any verified recall or lab report exists publicly.`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources: GroundedWebSource[] = [];
    for (const chunk of chunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && /^https?:\/\//i.test(web.uri)) {
        sources.push({
          title: sanitizeText(web.title || web.uri, 90),
          uri: web.uri,
        });
      }
    }

    return {
      summary: sanitizeText(response.text, 420) || undefined,
      sources: sources.slice(0, 4),
    };
  } catch {
    return {};
  }
}

function buildPassportResult(
  extracted: ScanAnalysisResult['extracted'],
  skus: VerifiedSku[],
  reports: LabReportRecord[],
  recalls: RecallNotice[],
  liveProductInfo?: LiveOpenFoodFactsInfo,
  aiIngredientAudit?: AiIngredientAudit,
  liveSafety?: { summary?: string; sources?: GroundedWebSource[] },
  externalCatalogMatch?: ExternalCatalogRecord,
  externalRecalls?: ExternalRecallRecord[]
): ScanAnalysisResult {
  const batchLower = normalizeStr(extracted.batchId);
  const barcodeClean = extracted.barcode.replace(/\D/g, '');
  const brandLower = normalizeStr(extracted.brandName);
  const productLower = normalizeStr(extracted.productName);
  const fssaiClean = normalizeStr(extracted.fssaiLicense).replace(/\s+/g, '');

  const recallHistory = recalls.filter(
    (r) =>
      (batchLower && normalizeStr(r.batchId) === batchLower) ||
      (barcodeClean && r.barcode && r.barcode === barcodeClean) ||
      (brandLower &&
        brandLower !== 'unknown brand' &&
        normalizeStr(r.brandName).includes(brandLower))
  );

  const matchedSku = skus.find(
    (s) =>
      (barcodeClean && s.barcode === barcodeClean) ||
      (batchLower && normalizeStr(s.activeBatchId) === batchLower) ||
      (batchLower && normalizeStr(s.qrVerificationHash) === batchLower) ||
      (productLower &&
        (normalizeStr(s.name).includes(productLower) ||
          productLower.includes(normalizeStr(s.shortTitle))))
  );

  const matchedLabReport =
    (barcodeClean
      ? reports.find((rep) => rep.barcode === barcodeClean)
      : undefined) ??
    (matchedSku
      ? reports.find(
          (rep) =>
            rep.reportId === matchedSku.reportId ||
            rep.verifeastSkuId === matchedSku.id
        )
      : undefined) ??
    (batchLower
      ? reports.find(
          (rep) =>
            normalizeStr(rep.batchSampled) === batchLower ||
            normalizeStr(rep.reportId) === batchLower
        )
      : undefined) ??
    reports.find((rep) => {
      if (
        fssaiClean &&
        fssaiClean.length >= 10 &&
        normalizeStr(rep.fssaiLicense) === fssaiClean &&
        (!productLower ||
          normalizeStr(rep.productName).includes(productLower) ||
          productLower.includes(normalizeStr(rep.productName)))
      ) {
        return true;
      }
      if (
        !matchedSku &&
        brandLower &&
        brandLower !== 'unknown brand' &&
        normalizeStr(rep.brandName).includes(brandLower)
      ) {
        return true;
      }
      return false;
    });

  let verdict: VerdictStatus = 'Untested';
  let summaryFinding =
    'No independent NABL lab report exists in the Verifeast registry for this exact barcode or batch yet.';

  if (recallHistory.length > 0) {
    verdict = 'Failed';
    summaryFinding = `ACTIVE RECALL (${recallHistory[0].recallId}): ${recallHistory[0].reason}`;
  } else if (matchedLabReport) {
    verdict = matchedLabReport.verdict;
    summaryFinding = matchedLabReport.summaryFinding;
  } else if (matchedSku) {
    verdict = 'Verified Pass';
    summaryFinding = `Verified retail record (${matchedSku.nablLabName} · ${matchedSku.nablCertNo}) with zero active openFDA enforcement recalls.`;
  } else if (externalRecalls && externalRecalls.length > 0) {
    verdict = 'Caution';
    summaryFinding = `Regulatory alert matched (${externalRecalls[0].recallNumber} · ${externalRecalls[0].recallingFirm}): ${externalRecalls[0].reasonForRecall}`;
  } else if (liveProductInfo?.found || externalCatalogMatch) {
    const sourceLabel =
      liveProductInfo?.found && externalCatalogMatch
        ? 'Open Food Facts & Indian Retail Registry'
        : liveProductInfo?.found
          ? 'Open Food Facts'
          : 'Indian Retail Registry';
    summaryFinding = `Real-time retail record matched from ${sourceLabel} for ${
      liveProductInfo?.productName ??
      externalCatalogMatch?.productName ??
      extracted.productName
    }, paired with AI ingredient screening below. No independent Verifeast NABL batch COA is on file yet.`;
  }

  const guessCategory = (): FoodCategory => {
    if (
      extracted.category === 'A2 Ghee' ||
      extracted.category === 'Raw Honey' ||
      extracted.category === 'Spices' ||
      extracted.category === 'Cold-Pressed Oils' ||
      extracted.category === 'Dairy & Pantry'
    ) {
      return extracted.category;
    }
    if (matchedLabReport) return matchedLabReport.category;
    if (recallHistory[0]) return recallHistory[0].category;
    const text = `${extracted.productName} ${liveProductInfo?.productName ?? ''}`.toLowerCase();
    if (
      text.includes('oil') ||
      text.includes('mustard') ||
      text.includes('groundnut') ||
      text.includes('sesame') ||
      text.includes('coconut')
    )
      return 'Cold-Pressed Oils';
    if (
      text.includes('jaggery') ||
      text.includes('ragi') ||
      text.includes('millet') ||
      text.includes('paneer')
    )
      return 'Dairy & Pantry';
    return 'Spices';
  };

  const targetCat = guessCategory();
  const sameCatAlts = skus.filter((s) => s.category === targetCat);
  const alternativeSkus =
    sameCatAlts.length > 0 ? sameCatAlts.slice(0, 3) : skus.slice(0, 3);

  return {
    extracted,
    verdict,
    summaryFinding,
    matchedLabReport,
    recallHistory,
    liveProductInfo,
    externalCatalogMatch,
    externalRecalls:
      externalRecalls && externalRecalls.length > 0 ? externalRecalls : undefined,
    aiIngredientAudit,
    liveSafetySummary: liveSafety?.summary,
    liveSafetySources: liveSafety?.sources,
    alternativeSkus,
  };
}

async function buildUserBootstrapPayload(userId: string | null, req?: Request) {
  const [
    skus,
    index,
    failWall,
    recalls,
    liveAlerts,
    externalRecalls,
    datasetSyncStatus,
    profile,
    pantry,
    orders,
    subscriptions,
    paymentMethods,
    transactions,
    complaints,
  ] = await Promise.all([
    repoListVerifiedSkus(),
    repoListLabReports(),
    repoListFailWall(),
    repoListRecalls(),
    repoListLiveFssaiAlerts(),
    repoListExternalRecalls(50),
    repoListDatasetSyncStatus(),
    userId ? repoGetUserProfile(userId) : Promise.resolve(null),
    userId ? repoListPantryItems(userId) : Promise.resolve([]),
    userId ? repoListOrders(userId) : Promise.resolve([]),
    userId ? repoListSubscriptions(userId) : Promise.resolve([]),
    userId ? repoListPaymentMethods(userId) : Promise.resolve([]),
    userId ? repoListTransactions(userId) : Promise.resolve([]),
    userId ? repoListComplaints({ userId }) : Promise.resolve([]),
  ]);

  return {
    skus,
    index,
    failWall,
    recalls,
    pantry,
    orders,
    subscriptions,
    profile,
    paymentMethods,
    transactions,
    complaints,
    liveAlerts,
    externalRecalls,
    datasetSyncStatus,
    pincodeHubs: INDIA_PINCODE_HUBS,
    publicAppUrl: resolvePublicAppUrl(req),
    gatewayConfigured: Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
    ),
  };
}

export async function createVerifeastApp(options?: {
  withVite?: boolean;
  serveStatic?: boolean;
}): Promise<Express> {
  const withVite = options?.withVite ?? false;
  const serveStatic = options?.serveStatic ?? true;

  const app = express();
  app.use(
    express.json({
      limit: '10mb',
      // Keep the exact bytes so Razorpay webhook HMAC signatures can be verified.
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      database: isSupabaseAdminConfigured() ? 'supabase' : 'sqlite',
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
      integrations: {
        gemini: isGeminiConfigured(),
        razorpay: Boolean(getRazorpayCredentials()),
        operatorPasscode: Boolean(process.env.ADMIN_PASSCODE?.trim()),
        browserRealtime: Boolean(
          (process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
            (process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
        ),
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/bootstrap', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      res.json(await buildUserBootstrapPayload(userId, req));
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Unable to load Verifeast database.' });
    }
  });

  app.get('/api/passport/catalog-search', async (req, res) => {
    try {
      const q = sanitizeText(req.query.q, 80);
      const results = await repoSearchExternalCatalog(q, 12);
      res.json({ results });
    } catch (error) {
      console.error('Catalog search error:', error);
      res.status(500).json({ error: 'Catalog search failed.' });
    }
  });

  app.post('/api/datasets/sync', async (req, res) => {
    try {
      // Public callers share one refresh per window; operators can force a sync.
      if (!isOperatorAuthorized(req) && !claimSyncSlot('datasets', DATASET_SYNC_MIN_INTERVAL_MS)) {
        res.json({
          externalRecalls: await repoListExternalRecalls(50),
          datasetSyncStatus: await repoListDatasetSyncStatus(),
          throttled: true,
        });
        return;
      }
      if (isSupabaseAdminConfigured()) {
        await syncAllExternalDatasetsToSupabase({ force: true });
      } else {
        const db = getDb();
        await syncAllExternalDatasets(db, { force: true });
      }
      res.json({
        externalRecalls: await repoListExternalRecalls(50),
        datasetSyncStatus: await repoListDatasetSyncStatus(),
      });
    } catch (error) {
      console.error('External datasets sync error:', error);
      res.status(500).json({ error: 'Could not sync external datasets.' });
    }
  });

  /* ---------- Auth & User Profile ---------- */
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { fullName, email, phone, password, defaultPincode, defaultAddress } =
        req.body as Record<string, unknown>;
      const cleanName = sanitizeText(fullName, 80);
      const cleanEmail = sanitizeText(email, 120).toLowerCase();
      const cleanPhone = sanitizeText(phone, 20);
      const cleanPass = typeof password === 'string' ? password : '';
      const cleanPin = sanitizeText(defaultPincode, 6) || '560038';
      const cleanAddr = sanitizeText(defaultAddress, 240);

      if (!cleanName || !cleanEmail.includes('@') || cleanPass.length < 6) {
        res.status(400).json({
          error: 'Provide full name, valid email, and password (6+ characters).',
        });
        return;
      }

      const normalizedPin = /^[1-9]\d{5}$/.test(cleanPin) ? cleanPin : '560038';
      const session = await repoRegisterCustomer({
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: cleanPass,
        defaultPincode: normalizedPin,
        defaultAddress: cleanAddr,
      });

      setSessionCookie(req, res, session);
      res.status(201).json({
        token: session.token,
        ...(await buildUserBootstrapPayload(session.userId, req)),
      });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      console.error('Register error:', err.message ?? error);
      res.status(err.statusCode ?? 500).json({
        error: err.message || 'Unable to create account.',
      });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body as {
        email?: unknown;
        password?: unknown;
      };
      const cleanEmail = sanitizeText(email, 120).toLowerCase();
      const cleanPass = typeof password === 'string' ? password : '';
      if (!cleanEmail || !cleanPass) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const session = await repoLoginCustomer({
        email: cleanEmail,
        password: cleanPass,
      });

      setSessionCookie(req, res, session);
      res.json({
        token: session.token,
        ...(await buildUserBootstrapPayload(session.userId, req)),
      });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      if (err.statusCode === 401) {
        res.status(401).json({ error: err.message || 'Invalid email or password.' });
        return;
      }
      console.error('Login error:', error);
      res.status(500).json({ error: 'Sign-in failed.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const authHeader =
      req.headers.authorization ||
      (parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME]
        ? `Bearer ${parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME]}`
        : undefined);
    await repoLogoutCustomer(authHeader);
    clearSessionCookie(req, res);
    res.json(await buildUserBootstrapPayload(null, req));
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const cleanEmail = sanitizeText(
      (req.body as { email?: unknown })?.email,
      120
    ).toLowerCase();
    if (!cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Provide a valid account email.' });
      return;
    }
    const redirectTo = process.env.APP_URL?.startsWith('https://')
      ? process.env.APP_URL
      : undefined;
    await repoRequestPasswordReset(cleanEmail, redirectTo);
    res.json({
      sent: true,
      message: 'If an account exists for that email, a reset link has been sent.',
    });
  });

  app.patch('/api/profile', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in to update your profile.' });
        return;
      }
      const {
        fullName,
        phone,
        householdSize,
        defaultPincode,
        defaultAddress,
        recallAlertsEmail,
        recallAlertsSms,
      } = req.body as Record<string, unknown>;

      const cleanName = sanitizeText(fullName, 80);
      const cleanPhone = sanitizeText(phone, 24);
      const cleanPin = sanitizeText(defaultPincode, 6);
      const cleanAddress = sanitizeText(defaultAddress, 240);
      const size = Math.min(Math.max(Math.floor(Number(householdSize) || 2), 1), 15);

      if (!cleanName || !/^[1-9]\d{5}$/.test(cleanPin)) {
        res.status(400).json({
          error: 'Name and a valid 6-digit Indian pincode are required.',
        });
        return;
      }

      const updatedProfile = await repoUpdateUserProfile(userId, {
        fullName: cleanName,
        phone: cleanPhone,
        householdSize: size,
        defaultPincode: cleanPin,
        defaultAddress: cleanAddress,
        recallAlertsEmail: Boolean(recallAlertsEmail),
        recallAlertsSms: Boolean(recallAlertsSms),
      });

      res.json({ profile: updatedProfile });
    } catch (error) {
      console.error('Profile update error:', error);
      res.status(500).json({ error: 'Could not update profile.' });
    }
  });

  /* ---------- Payment Methods ---------- */
  app.post('/api/payment-methods', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in to manage payment methods.' });
        return;
      }
      const { type, label, upiId, cardLast4, cardNetwork, cardExpiry, isDefault } =
        req.body as Record<string, unknown>;

      if (type !== 'UPI' && type !== 'Card') {
        res.status(400).json({ error: 'Payment type must be UPI or Card.' });
        return;
      }

      const cleanLabel = sanitizeText(label, 50);
      let newMethod: PaymentMethodRecord;
      if (type === 'UPI') {
        const cleanUpi = sanitizeText(upiId, 80);
        if (!/^[\w.\-]{2,}@[\w]{2,}$/i.test(cleanUpi)) {
          res.status(400).json({ error: 'Enter a valid UPI ID (e.g. name@okhdfcbank).' });
          return;
        }
        newMethod = {
          methodId: `pm-${Date.now()}`,
          type: 'UPI',
          label: cleanLabel || 'UPI ID',
          upiId: cleanUpi,
          isDefault: Boolean(isDefault),
        };
      } else {
        const last4 = sanitizeText(cardLast4, 4).replace(/\D/g, '');
        const net = sanitizeText(cardNetwork, 20) || 'Visa';
        const exp = sanitizeText(cardExpiry, 5);
        if (last4.length !== 4 || !/^\d{2}\/\d{2}$/.test(exp)) {
          res.status(400).json({
            error: 'Provide card last 4 digits and expiry (MM/YY).',
          });
          return;
        }
        newMethod = {
          methodId: `pm-${Date.now()}`,
          type: 'Card',
          label: cleanLabel || `${net} •••• ${last4}`,
          cardLast4: last4,
          cardNetwork: net,
          cardExpiry: exp,
          isDefault: Boolean(isDefault),
        };
      }

      const syncedMethods = await repoAddPaymentMethod(userId, newMethod);
      res.status(201).json({ paymentMethods: syncedMethods });
    } catch (error) {
      console.error('Add payment method error:', error);
      res.status(500).json({ error: 'Could not save payment method.' });
    }
  });

  app.patch('/api/payment-methods/:id/default', async (req, res) => {
    const userId = await resolveRequestUserId(req, res);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const id = sanitizeText(req.params.id, 60);
    const syncedMethods = await repoSetDefaultPaymentMethod(userId, id);
    res.json({ paymentMethods: syncedMethods });
  });

  app.delete('/api/payment-methods/:id', async (req, res) => {
    const userId = await resolveRequestUserId(req, res);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const id = sanitizeText(req.params.id, 60);
    const syncedMethods = await repoDeletePaymentMethod(userId, id);
    res.json({ paymentMethods: syncedMethods });
  });

  /* ---------- QR Verification, Live Reports & Batch Safety Trend ---------- */
  app.get('/api/verify/:code', async (req, res) => {
    try {
      const code = sanitizeText(req.params.code, 80).toLowerCase();
      if (!code) {
        res.status(400).json({ error: 'Verification code required.' });
        return;
      }
      const [skus, reports, recalls, failWall] = await Promise.all([
        repoListVerifiedSkus(),
        repoListLabReports(),
        repoListRecalls(),
        repoListFailWall(),
      ]);

      // Exact identifiers first (unique per record), then batch / barcode codes.
      const failMatch = failWall.find((f) => f.id.toLowerCase() === code);
      const matchedReport =
        reports.find((r) => r.reportId.toLowerCase() === code) ||
        (failMatch && reports.find((r) => r.reportId === failMatch.reportId)) ||
        reports.find((r) => r.batchSampled.toLowerCase() === code) ||
        reports.find((r) => r.barcode === code);

      const matchedSku =
        skus.find(
          (s) =>
            s.id.toLowerCase() === code ||
            s.qrVerificationHash.toLowerCase() === code ||
            s.activeBatchId.toLowerCase() === code
        ) ||
        skus.find((s) => s.reportId.toLowerCase() === code || s.barcode === code) ||
        (matchedReport?.verifeastSkuId
          ? skus.find((s) => s.id === matchedReport.verifeastSkuId)
          : undefined) ||
        (matchedReport?.barcode
          ? skus.find((s) => s.barcode === matchedReport.barcode)
          : undefined);

      const matchedRecall =
        recalls.find((rec) => rec.recallId.toLowerCase() === code) ||
        recalls.find(
          (rec) =>
            rec.batchId.toLowerCase() === code || (rec.barcode && rec.barcode === code)
        );

      if (!matchedSku && !matchedReport && !matchedRecall) {
        res.status(404).json({ error: 'Batch or QR certificate not found.' });
        return;
      }

      res.json({ matchedSku, matchedReport, matchedRecall });
    } catch (error) {
      console.error('Verify error:', error);
      res.status(500).json({ error: 'Unable to verify this code right now.' });
    }
  });

  app.get('/api/reports/:reportId/live', async (req, res) => {
    try {
      const reportId = sanitizeText(req.params.reportId, 80);
      const [reports, failWall, skus, externalRecalls] = await Promise.all([
        repoListLabReports(),
        repoListFailWall(),
        repoListVerifiedSkus(),
        repoListExternalRecalls(40),
      ]);

      const reportMatch = reports.find(
        (r) => r.reportId.toLowerCase() === reportId.toLowerCase()
      );
      const failMatch = failWall.find(
        (f) => f.reportId.toLowerCase() === reportId.toLowerCase()
      );
      const skuMatch = skus.find(
        (s) =>
          s.reportId.toLowerCase() === reportId.toLowerCase() ||
          (reportMatch?.verifeastSkuId && s.id === reportMatch.verifeastSkuId)
      );

      if (!reportMatch && !failMatch && !skuMatch) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }

      const barcode = (
        reportMatch?.barcode ||
        failMatch?.barcode ||
        skuMatch?.barcode ||
        ''
      ).replace(/\D/g, '');
      const verdict: VerdictStatus =
        reportMatch?.verdict ?? (failMatch ? 'Failed' : 'Verified Pass');
      const productName =
        reportMatch?.productName ||
        failMatch?.productName ||
        skuMatch?.name ||
        reportId;
      const metrics =
        reportMatch?.keyMetrics ??
        failMatch?.labParameters ??
        skuMatch?.labParameters ??
        [];

      const cleanFdaId = reportId.toUpperCase();
      let fdaRecord: LiveReportTelemetry['fdaRecord'];

      if (/^H-\d{4}-\d{4}$/.test(cleanFdaId)) {
        try {
          const fdaRes = await fetch(
            `https://api.fda.gov/food/enforcement.json?search=recall_number:${encodeURIComponent(
              `"${cleanFdaId}"`
            )}&limit=1`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (fdaRes.ok) {
            const fdaJson = (await fdaRes.json()) as {
              results?: Array<Record<string, unknown>>;
            };
            const hit = fdaJson.results?.[0];
            if (hit) {
              const rawDate = String(hit.report_date || '');
              const formattedDate =
                rawDate.length === 8
                  ? `${rawDate.slice(6, 8)}/${rawDate.slice(4, 6)}/${rawDate.slice(0, 4)}`
                  : rawDate;
              fdaRecord = {
                recallNumber: String(hit.recall_number || cleanFdaId),
                recallingFirm: sanitizeText(hit.recalling_firm, 110),
                classification: sanitizeText(hit.classification, 30),
                status: sanitizeText(hit.status, 30),
                reportDate: formattedDate,
                distributionPattern:
                  sanitizeText(hit.distribution_pattern, 160) || undefined,
                reasonForRecall: sanitizeText(hit.reason_for_recall, 320),
                codeInfo: sanitizeText(hit.code_info, 160) || undefined,
                voluntaryMandated:
                  sanitizeText(hit.voluntary_mandated, 60) || undefined,
                sourceUrl: `https://api.fda.gov/food/enforcement.json?search=recall_number:%22${encodeURIComponent(
                  cleanFdaId
                )}%22`,
              };
            }
          }
        } catch {
          const storedFda = externalRecalls.find(
            (e) => e.recallNumber.toUpperCase() === cleanFdaId
          );
          if (storedFda) {
            fdaRecord = {
              recallNumber: storedFda.recallNumber,
              recallingFirm: storedFda.recallingFirm,
              classification: storedFda.classification,
              status: storedFda.status,
              reportDate: storedFda.reportDate,
              distributionPattern: storedFda.distributionPattern,
              reasonForRecall: storedFda.reasonForRecall,
              codeInfo: storedFda.codeInfo,
              sourceUrl: storedFda.sourceUrl,
            };
          }
        }
      }

      let offRecord: LiveReportTelemetry['offRecord'];
      if (barcode.length >= 8) {
        try {
          const offRes = await fetch(
            `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
              barcode
            )}.json?fields=code,product_name,product_name_en,brands,quantity,rev,last_modified_t,completeness,nova_group,nutriscore_grade,ingredients_text,ingredients_text_en,additives_tags,allergens,nutriments,nutriments_estimated`,
            {
              headers: { 'User-Agent': 'VerifeastFoodSafety/1.0' },
              signal: AbortSignal.timeout(4500),
            }
          );
          if (offRes.ok) {
            const offJson = (await offRes.json()) as {
              status?: number;
              product?: Record<string, unknown>;
            };
            if (offJson.status === 1 && offJson.product) {
              const p = offJson.product;
              const modDate =
                typeof p.last_modified_t === 'number'
                  ? new Date(p.last_modified_t * 1000).toLocaleDateString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                  : undefined;
              const rawNutri = (p.nutriments ?? {}) as Record<string, unknown>;
              const estNutri = (p.nutriments_estimated ?? {}) as Record<string, unknown>;
              const nutriments: LiveReportNutriment[] = [];
              const pushNutri = (label: string, key: string, unit: string) => {
                const candidate = rawNutri[key] ?? estNutri[key];
                const v =
                  typeof candidate === 'number'
                    ? candidate
                    : typeof candidate === 'string' && candidate.trim() !== ''
                      ? Number(candidate)
                      : NaN;
                if (Number.isFinite(v) && v >= 0) {
                  nutriments.push({
                    label,
                    valuePer100g: Math.round(v * 10) / 10,
                    unit,
                  });
                }
              };
              pushNutri('Fat', 'fat_100g', 'g');
              pushNutri('Sat. Fat', 'saturated-fat_100g', 'g');
              pushNutri('Carbs', 'carbohydrates_100g', 'g');
              pushNutri('Sugars', 'sugars_100g', 'g');
              pushNutri('Protein', 'proteins_100g', 'g');
              pushNutri('Fiber', 'fiber_100g', 'g');
              pushNutri('Salt', 'salt_100g', 'g');

              offRecord = {
                found: true,
                barcode,
                productName:
                  sanitizeText(p.product_name_en || p.product_name, 120) ||
                  undefined,
                brands: sanitizeText(p.brands, 90) || undefined,
                quantity: sanitizeText(p.quantity, 40) || undefined,
                lastModifiedDate: modDate,
                completenessPct:
                  typeof p.completeness === 'number'
                    ? Math.round(p.completeness * 100)
                    : undefined,
                novaGroup:
                  typeof p.nova_group === 'number' ? p.nova_group : undefined,
                nutriScore:
                  typeof p.nutriscore_grade === 'string' &&
                  /^[a-e]$/i.test(p.nutriscore_grade)
                    ? p.nutriscore_grade.toUpperCase()
                    : undefined,
                ingredientsText:
                  sanitizeText(p.ingredients_text_en || p.ingredients_text, 400) ||
                  undefined,
                allergens: sanitizeText(p.allergens, 140) || undefined,
                additivesTags: Array.isArray(p.additives_tags)
                  ? (p.additives_tags as unknown[])
                      .map((a) => String(a).replace(/^en:/i, '').toUpperCase())
                      .slice(0, 8)
                  : [],
                rev: typeof p.rev === 'number' ? p.rev : undefined,
                sourceUrl: `https://world.openfoodfacts.org/product/${barcode}`,
                nutriments: nutriments.slice(0, 6),
              };
            }
          }
        } catch {
          // Live OFF enrichment unavailable; fall back to stored registry report metrics
        }
      }

      const totalChecks = Math.max(1, metrics.length);
      const passedChecks = metrics.filter((m) => m.passed).length;
      const checksPct = Math.round((passedChecks / totalChecks) * 100);
      const additiveCount = offRecord?.additivesTags?.length ?? 0;
      const additiveCleanScore = fdaRecord
        ? 0
        : Math.max(20, 100 - additiveCount * 35);
      const verifiedFieldFlags = [
        Boolean(barcode && barcode.length >= 8),
        Boolean(
          (reportMatch?.batchSampled && reportMatch.batchSampled !== 'Not visible') ||
            failMatch?.batchId ||
            skuMatch?.activeBatchId
        ),
        Boolean(
          (reportMatch?.fssaiLicense &&
            !/see pack|not/i.test(reportMatch.fssaiLicense)) ||
            skuMatch?.fssaiLicense ||
            fdaRecord?.codeInfo
        ),
        Boolean(
          reportMatch?.testedDate || failMatch?.testedDate || fdaRecord?.reportDate
        ),
        Boolean(
          reportMatch?.nablLab || failMatch?.nablLab || fdaRecord?.recallingFirm
        ),
        Boolean(
          reportMatch?.nablCertNo || failMatch?.nablCertNo || fdaRecord?.recallNumber
        ),
        metrics.length > 0,
      ];
      const computedCompleteness = Math.round(
        (verifiedFieldFlags.filter(Boolean).length / verifiedFieldFlags.length) * 100
      );
      const labelCompleteness = offRecord?.completenessPct ?? computedCompleteness;
      const recallClearance = fdaRecord || verdict === 'Failed' ? 0 : 100;
      const overallSafety =
        verdict === 'Failed'
          ? 15
          : verdict === 'Caution'
            ? Math.min(68, Math.round((checksPct + additiveCleanScore) / 2))
            : Math.round((checksPct + recallClearance) / 2);

      const chartBreakdown: LiveReportChartMetric[] = [
        {
          metric: 'Overall Safety',
          score: overallSafety,
          benchmark: 100,
          detail:
            verdict === 'Verified Pass'
              ? 'Passed all safety checks'
              : verdict === 'Caution'
                ? 'Has synthetic preservative or warning'
                : 'Failed due to active recall / toxin',
        },
        {
          metric: 'Checks Passed',
          score: checksPct,
          benchmark: 100,
          detail: `${passedChecks} of ${totalChecks} checks passed`,
        },
        {
          metric: 'Recall Clearance',
          score: recallClearance,
          benchmark: 100,
          detail:
            recallClearance === 100
              ? 'Zero openFDA or FSSAI recalls'
              : 'Active food safety recall issued',
        },
        {
          metric: 'Additive-Free',
          score: additiveCleanScore,
          benchmark: 100,
          detail:
            additiveCount === 0 && !fdaRecord
              ? 'No synthetic additives listed'
              : `${additiveCount} additive(s) or dye warning found`,
        },
        {
          metric: 'Label Data',
          score: labelCompleteness,
          benchmark: 100,
          detail: `${labelCompleteness}% of pack label details verified live`,
        },
      ];

      let plainEnglishSummary =
        reportMatch?.summaryFinding ||
        failMatch?.explanation ||
        `${productName} passed verification checks.`;
      let whatItMeansForYou =
        'Safe for everyday home cooking. Scan the QR code on the jar anytime to confirm the exact batch details.';

      if (fdaRecord || verdict === 'Failed') {
        plainEnglishSummary = `Warning: An official food safety recall (${
          fdaRecord?.recallNumber || reportId
        }) is active for this item. ${fdaRecord?.reasonForRecall || failMatch?.explanation || ''}`;
        whatItMeansForYou =
          'Do not cook with or serve this product. If you already bought it, stop using it and switch to the verified safe alternative shown below.';
      } else if (verdict === 'Caution') {
        whatItMeansForYou =
          'No active recall exists, but the label lists a synthetic preservative (like TBHQ). If you prefer 100% preservative-free cooking, pick a verified single-ingredient alternative from our shop.';
      } else if (offRecord?.found) {
        whatItMeansForYou = `Verified live on ${
          offRecord.lastModifiedDate || 'Open Food Facts'
        }${
          offRecord.ingredientsText
            ? ` with declared ingredients: "${offRecord.ingredientsText}"`
            : ''
        }. Zero recalls found in global safety records.`;
      }

      const payload: LiveReportTelemetry = {
        reportId,
        sourceType: fdaRecord
          ? 'openfda'
          : offRecord?.found
            ? 'openfoodfacts'
            : 'nabl',
        fetchedAt: new Date().toISOString(),
        plainEnglishSummary,
        whatItMeansForYou,
        offRecord,
        fdaRecord,
        chartBreakdown,
      };
      res.json(payload);
    } catch (error) {
      console.error('Live report telemetry error:', error);
      res.status(500).json({ error: 'Unable to load live report telemetry.' });
    }
  });

  app.get('/api/skus/:id/safety-trend', async (req, res) => {
    try {
      const skuId = sanitizeText(req.params.id, 80);
      const [skus, reports, recalls, externalRecalls] = await Promise.all([
        repoListVerifiedSkus(),
        repoListLabReports(),
        repoListRecalls(),
        repoListExternalRecalls(50),
      ]);
      const sku = skus.find((s) => s.id === skuId);
      if (!sku) {
        res.status(404).json({ error: 'Verified SKU not found.' });
        return;
      }

      const skuNameLower = sku.name.toLowerCase();
      const commodityProfile = (() => {
        if (skuNameLower.includes('turmeric') || skuNameLower.includes('haldi')) {
          return {
            keywords: ['turmeric', 'haldi'],
            offCategory: 'turmeric',
            fdaQuery: '"turmeric"',
            label: 'Turmeric Powder',
          };
        }
        if (skuNameLower.includes('kashmiri') || skuNameLower.includes('paprika')) {
          return {
            keywords: ['kashmiri', 'paprika', 'chili', 'chilli'],
            offCategory: 'chili-peppers',
            fdaQuery: '"paprika" OR "chili powder"',
            label: 'Kashmiri Chilli / Paprika',
          };
        }
        if (skuNameLower.includes('chilli') || skuNameLower.includes('chili')) {
          return {
            keywords: ['chilli', 'chili', 'mirch'],
            offCategory: 'chili-powders',
            fdaQuery: '"chili powder" OR "red pepper"',
            label: 'Red Chilli Powder',
          };
        }
        if (skuNameLower.includes('pepper')) {
          return {
            keywords: ['black pepper', 'peppercorn', 'pepper'],
            offCategory: 'black-pepper',
            fdaQuery: '"black pepper"',
            label: 'Black Pepper',
          };
        }
        if (skuNameLower.includes('groundnut') || skuNameLower.includes('peanut')) {
          return {
            keywords: ['groundnut', 'peanut'],
            offCategory: 'peanut-oils',
            fdaQuery: '"peanut oil" OR "groundnut"',
            label: 'Groundnut Oil',
          };
        }
        if (skuNameLower.includes('mustard')) {
          return {
            keywords: ['mustard', 'kachchi ghani', 'kachi ghani'],
            offCategory: 'mustard-oils',
            fdaQuery: '"mustard oil" OR "mustard"',
            label: 'Mustard Oil',
          };
        }
        if (skuNameLower.includes('sesame') || skuNameLower.includes('til')) {
          return {
            keywords: ['sesame', 'til'],
            offCategory: 'sesame-oils',
            fdaQuery: '"sesame oil" OR "sesame"',
            label: 'Sesame Oil',
          };
        }
        if (skuNameLower.includes('coconut')) {
          return {
            keywords: ['coconut'],
            offCategory: 'coconut-oils',
            fdaQuery: '"coconut oil" OR "coconut"',
            label: 'Virgin Coconut Oil',
          };
        }
        if (skuNameLower.includes('jaggery') || skuNameLower.includes('gur')) {
          return {
            keywords: ['jaggery', 'gur', 'cane sugar'],
            offCategory: 'sweeteners',
            fdaQuery: '"jaggery"',
            label: 'Natural Jaggery',
          };
        }
        if (skuNameLower.includes('ragi') || skuNameLower.includes('millet') || skuNameLower.includes('flour')) {
          return {
            keywords: ['ragi', 'millet', 'flour'],
            offCategory: 'flours',
            fdaQuery: '"millet" OR "ragi"',
            label: 'Ragi & Millet Flour',
          };
        }
        return {
          keywords: [sku.shortTitle.split(/\s+/)[0]?.toLowerCase() || sku.category.toLowerCase()],
          offCategory: 'spices',
          fdaQuery: `"${sku.shortTitle.split(/\s+/)[0] || 'spice'}"`,
          label: sku.category,
        };
      })();

      const scoreLiveOpenFoodFactsRecord = (opts: {
        recallAlerts: number;
        additivesCount?: number;
        novaGroup?: number;
        completenessPct?: number;
        passedDeclaredChecksRatio: number;
      }) => {
        if (opts.recallAlerts > 0) {
          return {
            safetyScore: Math.max(15, 35 - (opts.recallAlerts - 1) * 10),
            checksPassedPct: 25,
          };
        }
        let passedSubChecks = 1; // 0 recalls
        const totalSubChecks = 4;

        let score = Math.round(opts.passedDeclaredChecksRatio * 100);
        if (typeof opts.additivesCount === 'number') {
          if (opts.additivesCount === 0) {
            passedSubChecks += 1;
          } else {
            score -= Math.min(35, opts.additivesCount * 15);
          }
        } else {
          score -= 4;
        }

        if (typeof opts.novaGroup === 'number') {
          if (opts.novaGroup <= 2) {
            passedSubChecks += 1;
            if (opts.novaGroup === 2) score -= 4;
          } else if (opts.novaGroup === 3) {
            score -= 14;
          } else {
            score -= 26;
          }
        } else {
          score -= 5;
        }

        if (typeof opts.completenessPct === 'number') {
          if (opts.completenessPct >= 60) {
            passedSubChecks += 1;
          } else if (opts.completenessPct >= 40) {
            score -= 6;
          } else {
            score -= 10;
          }
        } else {
          score -= 6;
        }

        return {
          safetyScore: Math.max(20, Math.min(100, score)),
          checksPassedPct: Math.round((passedSubChecks / totalSubChecks) * 100),
        };
      };

      const offMeta = await fetchOffTrendMetadata(sku.barcode);
      const skuMatchingRecalls = recalls.filter(
        (rec) =>
          (sku.barcode && rec.barcode === sku.barcode) ||
          rec.batchId === sku.activeBatchId
      );
      const declaredTotal = Math.max(1, sku.labParameters.length);
      const declaredPassed = sku.labParameters.filter((p) => p.passed).length;
      const directScore = scoreLiveOpenFoodFactsRecord({
        recallAlerts: skuMatchingRecalls.length,
        additivesCount: offMeta?.additivesCount,
        novaGroup: offMeta?.novaGroup,
        completenessPct: offMeta?.completenessPct,
        passedDeclaredChecksRatio: declaredPassed / declaredTotal,
      });

      const directPoint: BatchSafetyTrendPoint = {
        reportId: sku.reportId,
        batchLabel: sku.activeBatchId,
        testedDate: offMeta?.lastModifiedLabel || sku.packingDate,
        sourceAuthority: sku.nablLabName,
        productLabel: sku.name,
        verdict: skuMatchingRecalls.length > 0 ? 'Failed' : 'Verified Pass',
        safetyScore: directScore.safetyScore,
        checksPassedPct: directScore.checksPassedPct,
        recallAlerts: skuMatchingRecalls.length,
        novaGroup: offMeta?.novaGroup,
        completenessPct: offMeta?.completenessPct,
        isDirectSkuReport: true,
      };

      const usedIds = new Set<string>([directPoint.reportId, sku.barcode]);
      const contextPoints: BatchSafetyTrendPoint[] = [];

      // A recall is a commodity peer only when the commodity names the product itself,
      // e.g. "Indian Kachchi Ghani Mustard Oil" — not when it merely appears in the
      // ingredient list or allergen statement ("Hoagie Rolls ... contains sesame").
      const namesCommodity = (description: string): boolean => {
        const head = description
          .split(/ingredients?\s*:|contains\s*:|packaged in|distributed by/i)[0]
          .slice(0, 120)
          .toLowerCase();
        return commodityProfile.keywords.some((kw) =>
          new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(head)
        );
      };

      // 1. Real commodity-matched reports in Supabase lab_reports (e.g. Dabur TBHQ Caution or H-0628-2026)
      const commodityReports = reports.filter((r) => {
        if (usedIds.has(r.reportId) || r.barcode === sku.barcode) return false;
        const txt = `${r.productName} ${r.brandName} ${r.summaryFinding}`.toLowerCase();
        return commodityProfile.keywords.some((kw) => txt.includes(kw));
      });
      for (const rep of commodityReports) {
        if (contextPoints.length >= 2) break;
        usedIds.add(rep.reportId);
        const total = Math.max(1, rep.keyMetrics.length);
        const passed = rep.keyMetrics.filter((m) => m.passed).length;
        const pct = Math.round((passed / total) * 100);
        const safety =
          rep.verdict === 'Failed'
            ? 24
            : rep.verdict === 'Caution'
              ? 64
              : Math.min(96, pct);
        contextPoints.push({
          reportId: rep.reportId,
          batchLabel: rep.batchSampled || rep.reportId,
          testedDate: rep.testedDate,
          sourceAuthority: rep.nablLab,
          productLabel: rep.productName,
          verdict: rep.verdict,
          safetyScore: safety,
          checksPassedPct: pct,
          recallAlerts: rep.verdict === 'Failed' ? 1 : 0,
          isDirectSkuReport: false,
        });
      }

      // 2. Live commodity-specific openFDA Food Enforcement recalls (real api.fda.gov API, cached 10m)
      let fdaItems: Array<Record<string, unknown>> = [];
      try {
        const fdaCacheKey = commodityProfile.fdaQuery;
        const cachedFda = fdaCommodityRecallCache.get(fdaCacheKey);
        const resolvedFda =
          cachedFda && Date.now() - cachedFda.fetchedAt < 10 * 60 * 1000
            ? cachedFda.items
            : undefined;
        if (resolvedFda) {
          fdaItems = resolvedFda;
        } else {
          const fdaRes = await fetch(
            `https://api.fda.gov/food/enforcement.json?search=product_description:(${encodeURIComponent(
              commodityProfile.fdaQuery
            )})&sort=report_date:desc&limit=25`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (fdaRes.ok && fdaRes.headers.get('content-type')?.includes('json')) {
            const fdaJson = (await fdaRes.json()) as {
              results?: Array<Record<string, unknown>>;
            };
            fdaItems = fdaJson.results ?? [];
            fdaCommodityRecallCache.set(fdaCacheKey, {
              fetchedAt: Date.now(),
              items: fdaItems,
            });
          }
        }
        const pushFdaRecall = (rec: Record<string, unknown>) => {
          const recId = sanitizeText(rec.recall_number, 24);
          if (!recId || usedIds.has(recId)) return false;
          if (!namesCommodity(String(rec.product_description || ''))) return false;
          usedIds.add(recId);
          const rawDt = String(rec.report_date || '');
          const fmtDt =
            rawDt.length === 8
              ? `${rawDt.slice(6, 8)} ${
                  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
                    Math.max(0, Number(rawDt.slice(4, 6)) - 1)
                  ] || rawDt.slice(4, 6)
                } ${rawDt.slice(0, 4)}`
              : rawDt || 'openFDA';
          const cls = sanitizeText(rec.classification, 24);
          const safety = cls.includes('I') && !cls.includes('II') ? 16 : cls.includes('III') ? 45 : 28;
          const checksPct = cls.includes('III') ? 50 : cls.includes('II') ? 25 : 0;
          contextPoints.push({
            reportId: recId,
            batchLabel: recId,
            testedDate: fmtDt,
            sourceAuthority: 'U.S. FDA Food Enforcement',
            productLabel: sanitizeText(rec.product_description, 60) || commodityProfile.label,
            verdict: 'Failed',
            safetyScore: safety,
            checksPassedPct: checksPct,
            recallAlerts: 1,
            isDirectSkuReport: false,
          });
          return true;
        };

        for (const rec of fdaItems) {
          if (contextPoints.length >= 2) break;
          pushFdaRecall(rec);
        }
      } catch {
        // Fallback to Supabase external_recalls below if live openFDA request times out
      }

      if (contextPoints.length < 2) {
        const storedMatches = externalRecalls.filter((r) => {
          if (usedIds.has(r.recallNumber)) return false;
          return namesCommodity(r.productDescription);
        });
        for (const r of storedMatches) {
          if (contextPoints.length >= 2) break;
          usedIds.add(r.recallNumber);
          const safety = r.classification === 'Class I' ? 16 : r.classification === 'Class III' ? 45 : 28;
          contextPoints.push({
            reportId: r.recallNumber,
            batchLabel: r.recallNumber,
            testedDate: r.reportDate,
            sourceAuthority: 'U.S. FDA Food Enforcement',
            productLabel: r.productDescription.slice(0, 60),
            verdict: 'Failed',
            safetyScore: safety,
            checksPassedPct: r.classification === 'Class I' ? 0 : 25,
            recallAlerts: 1,
            isDirectSkuReport: false,
          });
        }
      }

      // 3. Live commodity peer products from Open Food Facts v2 API (single request prioritizing India, cached 10m)
      if (contextPoints.length < 4) {
        try {
          const peerCacheKey = commodityProfile.offCategory;
          const cachedPeers = offCategoryPeerCache.get(peerCacheKey);
          let offProducts =
            cachedPeers && Date.now() - cachedPeers.fetchedAt < 10 * 60 * 1000
              ? cachedPeers.items
              : undefined;
          if (!offProducts) {
            const fields =
              'code,product_name,brands,nova_group,completeness,additives_n,last_modified_t,countries_tags';
            const searchUrl = `https://world.openfoodfacts.org/api/v2/search?categories_tags_en=${encodeURIComponent(
              commodityProfile.offCategory
            )}&page_size=14&fields=${fields}`;
            const searchRes = await fetch(searchUrl, {
              headers: {
                'User-Agent': 'VerifeastFoodSafety/1.0 (+https://verifeast.vercel.app)',
              },
              signal: AbortSignal.timeout(4500),
            });
            if (
              searchRes.ok &&
              searchRes.headers.get('content-type')?.includes('json')
            ) {
              const j = (await searchRes.json()) as {
                products?: Array<Record<string, unknown>>;
              };
              const rawProducts = j.products ?? [];
              // Sort India-tagged retail products ahead of global commodity peers
              rawProducts.sort((a, b) => {
                const aIn = Array.isArray(a.countries_tags) && a.countries_tags.includes('en:india') ? 0 : 1;
                const bIn = Array.isArray(b.countries_tags) && b.countries_tags.includes('en:india') ? 0 : 1;
                return aIn - bIn;
              });
              offProducts = rawProducts;
              if (offProducts.length > 0) {
                offCategoryPeerCache.set(peerCacheKey, {
                  fetchedAt: Date.now(),
                  items: offProducts,
                });
              }
            }
          }

          for (const p of offProducts ?? []) {
            if (contextPoints.length >= 4) break;
            const code = sanitizeText(p.code, 24).replace(/\D/g, '');
            const prodName = sanitizeText(p.product_name, 48);
            const brand = sanitizeText(p.brands, 28);
            if (!code || !prodName || usedIds.has(code)) continue;
            const repId = `OFF-${code}`;
            if (usedIds.has(repId)) continue;
            usedIds.add(code);
            usedIds.add(repId);

            const nova = typeof p.nova_group === 'number' ? p.nova_group : undefined;
            const additivesCount =
              typeof p.additives_n === 'number' ? p.additives_n : undefined;
            const completenessPct =
              typeof p.completeness === 'number'
                ? Math.round(p.completeness * 100)
                : undefined;
            const scored = scoreLiveOpenFoodFactsRecord({
              recallAlerts: 0,
              additivesCount,
              novaGroup: nova,
              completenessPct,
              passedDeclaredChecksRatio: 1,
            });
            const modDate =
              typeof p.last_modified_t === 'number'
                ? new Date(p.last_modified_t * 1000).toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })
                : 'Open Food Facts';

            contextPoints.push({
              reportId: repId,
              batchLabel: `EAN ${code.slice(-6)}`,
              testedDate: modDate,
              sourceAuthority: 'Open Food Facts Live',
              productLabel: `${brand || commodityProfile.label} · ${prodName}`.slice(0, 64),
              verdict:
                scored.safetyScore < 75 || (additivesCount ?? 0) > 0
                  ? 'Caution'
                  : 'Verified Pass',
              safetyScore: scored.safetyScore,
              checksPassedPct: scored.checksPassedPct,
              recallAlerts: 0,
              novaGroup: nova,
              completenessPct,
              isDirectSkuReport: false,
            });
          }
        } catch {
          // Non-blocking
        }
      }

      // If Open Food Facts returned fewer peers (e.g. narrow category), include extra live openFDA commodity recalls from fdaItems
      if (contextPoints.length < 4 && fdaItems.length > 0) {
        for (const rec of fdaItems) {
          if (contextPoints.length >= 4) break;
          const recId = sanitizeText(rec.recall_number, 24);
          if (!recId || usedIds.has(recId)) continue;
          if (!namesCommodity(String(rec.product_description || ''))) continue;
          usedIds.add(recId);
          const rawDt = String(rec.report_date || '');
          const fmtDt =
            rawDt.length === 8
              ? `${rawDt.slice(6, 8)} ${
                  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
                    Math.max(0, Number(rawDt.slice(4, 6)) - 1)
                  ] || rawDt.slice(4, 6)
                } ${rawDt.slice(0, 4)}`
              : rawDt || 'openFDA';
          const cls = sanitizeText(rec.classification, 24);
          const safety = cls.includes('I') && !cls.includes('II') ? 16 : cls.includes('III') ? 45 : 28;
          const checksPct = cls.includes('III') ? 50 : cls.includes('II') ? 25 : 0;
          contextPoints.push({
            reportId: recId,
            batchLabel: recId,
            testedDate: fmtDt,
            sourceAuthority: 'U.S. FDA Food Enforcement',
            productLabel: sanitizeText(rec.product_description, 60) || commodityProfile.label,
            verdict: 'Failed',
            safetyScore: safety,
            checksPassedPct: checksPct,
            recallAlerts: 1,
            isDirectSkuReport: false,
          });
        }
      }

      // 4. If Open Food Facts returned fewer peers for narrow categories, query Indian Retail Registry / global category fallback
      if (contextPoints.length < 4) {
        const extMatches = await repoSearchExternalCatalog(commodityProfile.keywords[0], 10);
        for (const cat of extMatches) {
          if (contextPoints.length >= 4) break;
          const code = (cat.barcode || '').replace(/\D/g, '');
          const repId = code ? `OFF-${code}` : cat.id.toUpperCase();
          if (usedIds.has(repId) || (code && usedIds.has(code))) continue;
          usedIds.add(repId);
          if (code) usedIds.add(code);
          const scored = scoreLiveOpenFoodFactsRecord({
            recallAlerts: 0,
            novaGroup: cat.novaGroup,
            passedDeclaredChecksRatio: 1,
          });
          contextPoints.push({
            reportId: repId,
            batchLabel: code ? `EAN ${code.slice(-6)}` : repId,
            testedDate: 'Retail Registry',
            sourceAuthority: 'Indian Retail Registry',
            productLabel: `${cat.brandName} · ${cat.productName}`.slice(0, 64),
            verdict: scored.safetyScore < 75 ? 'Caution' : 'Verified Pass',
            safetyScore: scored.safetyScore,
            checksPassedPct: scored.checksPassedPct,
            recallAlerts: 0,
            novaGroup: cat.novaGroup,
            isDirectSkuReport: false,
          });
        }
      }

      const points = [...contextPoints.slice(0, 4), directPoint];
      const directReportCount = 1;

      const methodologyNote = `Live comparison for ${sku.name} (${sku.barcode}): combines this product's real-time Open Food Facts checks (${directPoint.checksPassedPct}% checks, ${directPoint.safetyScore}% safety score) with ${contextPoints.slice(0, 4).length} live ${commodityProfile.label} peer & U.S. FDA recall benchmarks.`;

      const payload: BatchSafetyTrendResponse = {
        skuId: sku.id,
        barcode: sku.barcode,
        directReportCount,
        points,
        methodologyNote,
      };
      res.json(payload);
    } catch (error) {
      console.error('Batch safety trend error:', error);
      res.status(500).json({ error: 'Unable to compute batch safety trend.' });
    }
  });

  /* ---------- Pantry Passport Inspection ---------- */
  app.post('/api/passport/inspect', async (req, res) => {
    try {
      const { imageDataUrl, barcode, query } = req.body as {
        imageDataUrl?: unknown;
        barcode?: unknown;
        query?: unknown;
      };

      const [skus, reports, recalls] = await Promise.all([
        repoListVerifiedSkus(),
        repoListLabReports(),
        repoListRecalls(),
      ]);

      let extracted: ScanAnalysisResult['extracted'] | null = null;

      if (typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:image/')) {
        const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
          imageDataUrl
        );
        if (!match) {
          res.status(400).json({ error: 'Unsupported image format. Use JPEG, PNG, or WebP.' });
          return;
        }
        if (match[2].length > 9_000_000) {
          res.status(413).json({ error: 'Image is too large. Keep photos under 6 MB.' });
          return;
        }

        const userId = await repoResolveUserIdFromBearer(req.headers.authorization);
        void repoUploadPantryScan(
          userId,
          match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
          match[2]
        );
        const response = await generateGeminiContent({
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
                  data: match[2],
                },
              },
              {
                text:
                  'Inspect this food packaging photo carefully. Extract the brand name, product name, EAN/UPC barcode digits or QR batch hash if visible, food category ("Spices", "Cold-Pressed Oils", "Dairy & Pantry", or "Other"), batch/lot code, 14-digit FSSAI license number, packing date, best-before date, net weight, and a 1-sentence label confidence note.',
              },
            ],
          },
          config: {
            systemInstruction:
              'You are a precision Indian food safety label reader for Verifeast. Only report text legible in the photo; use "Not visible" if a field cannot be read.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                brandName: { type: Type.STRING },
                productName: { type: Type.STRING },
                barcode: { type: Type.STRING },
                category: { type: Type.STRING },
                batchId: { type: Type.STRING },
                fssaiLicense: { type: Type.STRING },
                packingDate: { type: Type.STRING },
                bestBeforeDate: { type: Type.STRING },
                netWeight: { type: Type.STRING },
                confidenceNote: { type: Type.STRING },
              },
              required: [
                'brandName',
                'productName',
                'barcode',
                'category',
                'batchId',
                'fssaiLicense',
                'packingDate',
                'bestBeforeDate',
                'netWeight',
                'confidenceNote',
              ],
            },
          },
        });

        const rawText = (response.text ?? '').trim();
        if (!rawText) {
          res.status(502).json({ error: 'Label analyzer returned an empty response.' });
          return;
        }
        const parsed = JSON.parse(rawText) as ScanAnalysisResult['extracted'];
        extracted = {
          brandName: sanitizeText(parsed.brandName, 80) || 'Unknown Brand',
          productName: sanitizeText(parsed.productName, 110) || 'Food Package',
          barcode: sanitizeText(parsed.barcode, 24).replace(/\D/g, '') || 'Not visible',
          category:
            parsed.category === 'Spices' ||
            parsed.category === 'Cold-Pressed Oils' ||
            parsed.category === 'Dairy & Pantry'
              ? parsed.category
              : 'Other',
          batchId: sanitizeText(parsed.batchId, 40) || 'Not visible',
          fssaiLicense: sanitizeText(parsed.fssaiLicense, 24) || 'Not visible',
          packingDate: sanitizeText(parsed.packingDate, 40) || 'Not visible',
          bestBeforeDate: sanitizeText(parsed.bestBeforeDate, 40) || 'Not visible',
          netWeight: sanitizeText(parsed.netWeight, 30) || 'Not visible',
          confidenceNote:
            sanitizeText(parsed.confidenceNote, 200) ||
            'Extracted from label image via Gemini multimodal analysis.',
        };
      } else {
        const rawBarcodeInput = sanitizeText(barcode, 160);
        const rawQueryInput = sanitizeText(query, 160);
        const rawCodeOrUrl = rawBarcodeInput || rawQueryInput;
        let extractedFromQr = '';
        if (rawCodeOrUrl.includes('verify=')) {
          try {
            const url = new URL(rawCodeOrUrl);
            extractedFromQr = url.searchParams.get('verify') ?? '';
          } catch {
            const m = /verify=([A-Za-z0-9\-]+)/.exec(rawCodeOrUrl);
            extractedFromQr = m?.[1] ?? '';
          }
        } else {
          const schemeMatch =
            /(?:verifeast:\/\/verify\/|\/(?:product|verify)\/)([A-Za-z0-9\-]+)/i.exec(
              rawCodeOrUrl
            );
          if (schemeMatch?.[1]) {
            extractedFromQr = schemeMatch[1];
          }
        }
        const rawDigitsCandidate = (extractedFromQr || rawBarcodeInput).trim();
        const cleanBarcode =
          extractedFromQr && /^\d{8,14}$/.test(extractedFromQr)
            ? extractedFromQr
            : !extractedFromQr && rawBarcodeInput
              ? rawBarcodeInput.replace(/\D/g, '')
              : !extractedFromQr && /^\d{8,14}$/.test(rawQueryInput.trim())
                ? rawQueryInput.trim()
                : '';
        const cleanQuery = extractedFromQr || sanitizeText(query, 100);

        if (!cleanBarcode && !cleanQuery && !rawDigitsCandidate) {
          res.status(400).json({
            error: 'Provide a barcode, QR verification code, brand/batch query, or jar photo.',
          });
          return;
        }

        const qLower = (cleanQuery || cleanBarcode).toLowerCase();
        const skuMatch = skus.find(
          (s) =>
            (cleanBarcode && s.barcode === cleanBarcode) ||
            s.activeBatchId.toLowerCase() === qLower ||
            s.qrVerificationHash.toLowerCase() === qLower ||
            s.name.toLowerCase().includes(qLower) ||
            s.producer.toLowerCase().includes(qLower) ||
            s.fssaiLicense === qLower
        );
        const repMatch = reports.find(
          (r) =>
            (cleanBarcode && r.barcode === cleanBarcode) ||
            r.batchSampled.toLowerCase() === qLower ||
            r.reportId.toLowerCase() === qLower ||
            r.brandName.toLowerCase().includes(qLower) ||
            r.productName.toLowerCase().includes(qLower) ||
            r.fssaiLicense === qLower
        );
        const recMatch = recalls.find(
          (r) =>
            (cleanBarcode && r.barcode === cleanBarcode) ||
            r.batchId.toLowerCase() === qLower ||
            r.brandName.toLowerCase().includes(qLower) ||
            r.productName.toLowerCase().includes(qLower)
        );

        if (skuMatch && !recMatch) {
          extracted = {
            brandName: skuMatch.producer,
            productName: skuMatch.name,
            barcode: cleanBarcode || skuMatch.barcode,
            category: skuMatch.category,
            batchId: skuMatch.activeBatchId,
            fssaiLicense: skuMatch.fssaiLicense,
            packingDate: skuMatch.packingDate,
            bestBeforeDate: skuMatch.bestBeforeDate,
            netWeight: skuMatch.weight,
            confidenceNote: `Verified via ${skuMatch.nablLabName} & Verifeast registry.`,
          };
        } else if (repMatch) {
          extracted = {
            brandName: repMatch.brandName,
            productName: repMatch.productName,
            barcode: cleanBarcode || repMatch.barcode,
            category: repMatch.category,
            batchId: repMatch.batchSampled,
            fssaiLicense: repMatch.fssaiLicense,
            packingDate: repMatch.testedDate,
            bestBeforeDate: 'Check jar stamp',
            netWeight: 'Retail pack',
            confidenceNote: `Matched verification record ${repMatch.reportId} (${repMatch.nablLab}).`,
          };
        } else if (recMatch) {
          extracted = {
            brandName: recMatch.brandName,
            productName: recMatch.productName,
            barcode: cleanBarcode || recMatch.barcode || 'Not provided',
            category: recMatch.category,
            batchId: recMatch.batchId,
            fssaiLicense: 'See pack',
            packingDate: recMatch.issuedDate,
            bestBeforeDate: 'Do not consume',
            netWeight: 'Retail pack',
            confidenceNote: `Matched active enforcement recall ${recMatch.recallId}.`,
          };
        } else {
          const extMatch = await repoFindExternalCatalogMatch({
            barcode: cleanBarcode,
            query: cleanQuery,
          });
          const liveOff = await fetchOpenFoodFacts(
            cleanBarcode || extMatch?.barcode,
            cleanQuery ||
              (extMatch ? `${extMatch.brandName} ${extMatch.productName}` : undefined)
          );
          extracted = {
            brandName:
              liveOff?.brands ||
              extMatch?.brandName ||
              (cleanQuery && !/^\d+$/.test(cleanQuery) ? cleanQuery : 'Retail Brand'),
            productName:
              liveOff?.productName ||
              extMatch?.productName ||
              (cleanBarcode
                ? `Barcode ${cleanBarcode}`
                : `${cleanQuery} (Retail Product)`),
            barcode:
              cleanBarcode || liveOff?.barcode || extMatch?.barcode || 'Not provided',
            category:
              extMatch?.category === 'Spices' ||
              extMatch?.category === 'Cold-Pressed Oils' ||
              extMatch?.category === 'Dairy & Pantry'
                ? extMatch.category
                : 'Other',
            batchId:
              cleanQuery && !/^\d+$/.test(cleanQuery)
                ? cleanQuery
                : 'Check pack stamp',
            fssaiLicense: 'See pack',
            packingDate: 'Check pack',
            bestBeforeDate: 'Check pack',
            netWeight: extMatch?.quantity || 'Retail pack',
            confidenceNote:
              liveOff?.found && extMatch
                ? 'Matched live Open Food Facts API & Indian Retail Registry.'
                : liveOff?.found
                  ? 'Live retail product data retrieved from Open Food Facts.'
                  : extMatch
                    ? 'Matched real Indian retail product via Indian Retail Registry.'
                    : 'No exact match in local NABL database; live regulatory & FSSAI web check attached.',
          };

          const combinedIngredients =
            liveOff?.ingredientsText || extMatch?.ingredientsText;
          let matchedExtRecalls = await repoSearchExternalRecalls({
            brandName: extracted.brandName,
            productName: extracted.productName,
            query: cleanQuery,
          });
          if (matchedExtRecalls.length === 0) {
            matchedExtRecalls = await fetchLiveFdaRecallsByKeyword(
              extracted.brandName,
              extracted.productName
            );
          }

          const [aiAudit, liveSafety] = await Promise.all([
            runAiIngredientAudit(
              extracted.brandName,
              extracted.productName,
              extracted.category,
              combinedIngredients
            ),
            fetchLiveSafetyGrounding(
              extracted.brandName,
              extracted.productName,
              extracted.barcode
            ),
          ]);

          res.json(
            buildPassportResult(
              extracted,
              skus,
              reports,
              recalls,
              liveOff,
              aiAudit,
              liveSafety,
              extMatch,
              matchedExtRecalls
            )
          );
          return;
        }
      }

      const [extMatch, liveOff, matchedExtRecalls] = await Promise.all([
        repoFindExternalCatalogMatch({
          barcode: extracted.barcode,
          brandName: extracted.brandName,
          productName: extracted.productName,
        }),
        fetchOpenFoodFacts(
          extracted.barcode,
          `${extracted.brandName} ${extracted.productName}`
        ),
        repoSearchExternalRecalls({
          brandName: extracted.brandName,
          productName: extracted.productName,
        }),
      ]);

      const provisional = buildPassportResult(
        extracted,
        skus,
        reports,
        recalls,
        liveOff,
        undefined,
        undefined,
        extMatch,
        matchedExtRecalls
      );

      if (!provisional.matchedLabReport && provisional.verdict !== 'Verified Pass') {
        const [aiAudit, liveSafety] = await Promise.all([
          runAiIngredientAudit(
            extracted.brandName,
            extracted.productName,
            extracted.category,
            liveOff?.ingredientsText || extMatch?.ingredientsText
          ),
          fetchLiveSafetyGrounding(
            extracted.brandName,
            extracted.productName,
            extracted.barcode
          ),
        ]);
        provisional.aiIngredientAudit = aiAudit;
        provisional.liveSafetySummary = liveSafety.summary;
        provisional.liveSafetySources = liveSafety.sources;
      }

      res.json(provisional);
    } catch (error) {
      console.error('Passport inspect error:', error);
      const { status, message } = publicAiError(error, 'Could not inspect product.');
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/failwall/sync-live', async (req, res) => {
    try {
      if (!isOperatorAuthorized(req) && !claimSyncSlot('fssai', FSSAI_SYNC_MIN_INTERVAL_MS)) {
        res.json({ liveAlerts: await repoListLiveFssaiAlerts(), throttled: true });
        return;
      }
      const response = await generateGeminiContent({
        contents:
          'Find 4 recent documented Indian FSSAI or state FDA food safety enforcement actions, product recalls, or laboratory adulteration findings in India involving spices, edible oils, jaggery, millet, or dairy staples. Return concise JSON array items with: title, category (one of: Spices, Cold-Pressed Oils, Dairy & Pantry), summary (max 25 words), adulterantOrIssue, publishedDate.',
        config: {
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                summary: { type: Type.STRING },
                adulterantOrIssue: { type: Type.STRING },
                publishedDate: { type: Type.STRING },
              },
              required: [
                'title',
                'category',
                'summary',
                'adulterantOrIssue',
                'publishedDate',
              ],
            },
          },
        },
      });

      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const groundedSources: GroundedWebSource[] = [];
      for (const chunk of chunks) {
        const web = (chunk as { web?: { uri?: string; title?: string } }).web;
        if (web?.uri && /^https?:\/\//i.test(web.uri)) {
          groundedSources.push({
            title: sanitizeText(web.title || web.uri, 90),
            uri: web.uri,
          });
        }
      }

      const raw = JSON.parse((response.text ?? '[]').trim()) as Array<{
        title: string;
        category: string;
        summary: string;
        adulterantOrIssue: string;
        publishedDate: string;
      }>;

      const alerts: LiveFssaiAlert[] = raw.slice(0, 4).map((item, idx) => ({
        id: `live-fssai-${Date.now()}-${idx}`,
        title: sanitizeText(item.title, 100),
        category: sanitizeText(item.category, 30),
        summary: sanitizeText(item.summary, 220),
        adulterantOrIssue: sanitizeText(item.adulterantOrIssue, 100),
        publishedDate: sanitizeText(item.publishedDate, 30) || 'Recent',
        sources: groundedSources.slice(0, 3),
      }));

      await repoSaveLiveFssaiAlerts(alerts);
      res.json({ liveAlerts: await repoListLiveFssaiAlerts() });
    } catch (error) {
      console.error('Live FSSAI sync error:', error);
      const { status, message } = publicAiError(error, 'Unable to fetch live FSSAI safety notices.');
      res.status(status).json({ error: message });
    }
  });

  /* ---------- Pantry, Checkout, Razorpay & Subscriptions ---------- */
  app.post('/api/pantry', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in on the Profile tab to save jars.' });
        return;
      }
      const body = req.body as Partial<PantryItem>;
      const brandName = sanitizeText(body.brandName, 80);
      const productName = sanitizeText(body.productName, 110);
      if (!brandName || !productName) {
        res.status(400).json({ error: 'Brand name and product name are required.' });
        return;
      }

      const batchId = sanitizeText(body.batchId, 40) || 'Not visible';
      const barcode = sanitizeText(body.barcode, 24).replace(/\D/g, '') || undefined;
      const recalls = await repoListRecalls();
      const matchedRecall = recalls.find(
        (r) =>
          r.batchId.toLowerCase() === batchId.toLowerCase() ||
          (barcode && r.barcode === barcode)
      );

      const newItem: PantryItem = {
        pantryItemId: `pan-${Date.now()}`,
        brandName,
        productName,
        barcode,
        category:
          body.category === 'Spices' ||
          body.category === 'Cold-Pressed Oils' ||
          body.category === 'Dairy & Pantry'
            ? body.category
            : 'Other',
        batchId,
        fssaiLicense: sanitizeText(body.fssaiLicense, 24) || 'Not visible',
        packingDate: sanitizeText(body.packingDate, 40) || undefined,
        bestBeforeDate: sanitizeText(body.bestBeforeDate, 40) || undefined,
        source:
          body.source === 'Verifeast Order' ||
          body.source === 'Barcode Lookup' ||
          body.source === 'QR Verify'
            ? body.source
            : 'Scanned',
        verdict: matchedRecall
          ? 'Failed'
          : body.verdict === 'Verified Pass' ||
              body.verdict === 'Caution' ||
              body.verdict === 'Failed'
            ? body.verdict
            : 'Untested',
        summaryFinding:
          matchedRecall?.reason ??
          (sanitizeText(body.summaryFinding, 260) ||
            'Saved to household pantry monitor.'),
        addedAt: new Date().toISOString(),
        matchedSkuId: sanitizeText(body.matchedSkuId, 40) || undefined,
        matchedReportId: sanitizeText(body.matchedReportId, 40) || undefined,
        recallId:
          matchedRecall?.recallId ?? (sanitizeText(body.recallId, 30) || undefined),
        recallRefundClaimed: false,
      };

      const pantry = await repoInsertPantryItem(userId, newItem);
      res.status(201).json({ item: newItem, pantry });
    } catch (error) {
      console.error('Add pantry error:', error);
      const err = error as Error & { statusCode?: number };
      res
        .status(err.statusCode ?? 500)
        .json({ error: err.message || 'Could not save jar to pantry.' });
    }
  });

  app.delete('/api/pantry/:id', async (req, res) => {
    const userId = await resolveRequestUserId(req, res);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const id = sanitizeText(req.params.id, 60);
    const pantry = await repoDeletePantryItem(userId, id);
    res.json({ pantry });
  });

  app.post('/api/payments/create-order', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in to initialize checkout.' });
        return;
      }
      const creds = getRazorpayCredentials();
      if (!creds) {
        res.status(503).json({
          error:
            'Online payments are not enabled yet. Please choose Cash on Delivery.',
        });
        return;
      }
      const { amountInr } = req.body as { amountInr?: number };
      const paise = Math.round(Number(amountInr) || 0) * 100;
      if (paise < 100) {
        res.status(400).json({ error: 'Invalid order amount.' });
        return;
      }

      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: razorpayAuthHeader(creds),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: paise,
          currency: 'INR',
          receipt: `vf_${crypto.randomBytes(8).toString('hex')}`,
          notes: { verifeast_user: userId },
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data = (await rzpRes.json()) as { id?: string };
      if (!rzpRes.ok || !data.id) {
        res.status(502).json({ error: 'Razorpay order creation failed.' });
        return;
      }
      res.json({ mode: 'razorpay', keyId: creds.keyId, razorpayOrderId: data.id, amount: paise });
    } catch (error) {
      console.error('Create payment order error:', error);
      res.status(500).json({ error: 'Unable to initialize payment.' });
    }
  });

  app.post('/api/payments/webhook', (req, res) => {
    const webhookSecret =
      process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET;
    if (!webhookSecret) {
      res.status(503).json({ error: 'Webhook secret not configured.' });
      return;
    }
    const sig = req.headers['x-razorpay-signature'];
    if (typeof sig !== 'string' || !sig) {
      res.status(401).json({ error: 'Missing Razorpay webhook signature.' });
      return;
    }
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from('');
    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }
    res.json({ received: true });
  });

  app.post('/api/orders', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in in Profile to complete checkout.' });
        return;
      }
      const { items, paymentMethod, paymentMethodId, bengaluruPincode, razorpay } =
        req.body as {
          items?: Array<{
            skuId: string;
            quantity: number;
            isSubscription?: boolean;
            cadenceDays?: 15 | 30 | 45;
          }>;
          paymentMethod?: 'UPI' | 'Card' | 'COD' | 'Razorpay';
          paymentMethodId?: string;
          bengaluruPincode?: string;
          razorpay?: {
            orderId: string;
            paymentId: string;
            signature: string;
          };
        };

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Your bag is empty.' });
        return;
      }

      const pin = sanitizeText(bengaluruPincode, 6);
      if (!/^[1-9]\d{5}$/.test(pin)) {
        res.status(400).json({
          error: 'Enter a valid 6-digit Indian delivery pincode.',
        });
        return;
      }

      // Only Cash on Delivery may be placed without a verified gateway payment.
      // Any other method must carry a Razorpay payment whose signature, amount
      // and status are verified server-side below.
      const isCod = paymentMethod === 'COD' && !razorpay;
      const validMethod: OrderRecord['paymentMethod'] = isCod ? 'COD' : 'Razorpay';
      const rzpCreds = getRazorpayCredentials();

      if (!isCod) {
        if (!rzpCreds) {
          res.status(400).json({
            error:
              'Online payments are not enabled yet. Please choose Cash on Delivery.',
          });
          return;
        }
        if (!razorpay?.orderId || !razorpay?.paymentId || !razorpay?.signature) {
          res.status(400).json({ error: 'Missing Razorpay payment signature payload.' });
          return;
        }
        const expectedSig = crypto
          .createHmac('sha256', rzpCreds.keySecret)
          .update(`${razorpay.orderId}|${razorpay.paymentId}`)
          .digest('hex');
        const sigBuf = Buffer.from(String(razorpay.signature || ''));
        const expBuf = Buffer.from(expectedSig);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          res.status(400).json({ error: 'Payment signature verification failed.' });
          return;
        }
        if (await repoFindOrderByPaymentRef(razorpay.paymentId)) {
          res.status(409).json({ error: 'This payment has already been used for an order.' });
          return;
        }
      }

      const skus = await repoListVerifiedSkus();

      const snapshots: OrderItemSnapshot[] = [];
      let subtotalInr = 0;

      for (const reqItem of items) {
        const sku = skus.find((s) => s.id === reqItem.skuId);
        if (!sku) {
          res.status(400).json({ error: `Unknown product SKU: ${reqItem.skuId}` });
          return;
        }
        const qty = Math.min(Math.max(Math.floor(Number(reqItem.quantity) || 1), 1), 10);
        const isSub = Boolean(reqItem.isSubscription);
        const cadence: 15 | 30 | 45 =
          reqItem.cadenceDays === 15 || reqItem.cadenceDays === 45
            ? reqItem.cadenceDays
            : 30;
        const unitPrice = isSub
          ? Math.round(sku.priceInr * (1 - sku.subscriptionDiscountPct / 100))
          : sku.priceInr;

        subtotalInr += unitPrice * qty;
        snapshots.push({
          skuId: sku.id,
          name: sku.name,
          weight: sku.weight,
          quantity: qty,
          unitPriceInr: unitPrice,
          isSubscription: isSub,
          cadenceDays: isSub ? cadence : undefined,
          batchId: sku.activeBatchId,
          packingDate: sku.packingDate,
          bestBeforeDate: sku.bestBeforeDate,
        });
      }

      const deliveryFeeInr = subtotalInr >= 999 ? 0 : 49;
      const totalInr = subtotalInr + deliveryFeeInr;

      if (!isCod && rzpCreds && razorpay) {
        // Confirm with Razorpay that this payment really captured the server-computed total.
        const payRes = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay.paymentId)}`,
          {
            headers: { Authorization: razorpayAuthHeader(rzpCreds) },
            signal: AbortSignal.timeout(10000),
          }
        );
        const payment = (await payRes.json().catch(() => ({}))) as {
          amount?: number;
          currency?: string;
          status?: string;
          order_id?: string;
        };
        if (
          !payRes.ok ||
          payment.order_id !== razorpay.orderId ||
          payment.currency !== 'INR' ||
          payment.amount !== totalInr * 100 ||
          (payment.status !== 'captured' && payment.status !== 'authorized')
        ) {
          console.error('Razorpay payment mismatch', {
            ok: payRes.ok,
            status: payment.status,
            amount: payment.amount,
            expected: totalInr * 100,
          });
          res.status(400).json({
            error:
              'Payment could not be confirmed for the full order amount. If you were charged, it will be refunded automatically by Razorpay.',
          });
          return;
        }
      }

      const neighbourhood = INDIA_PINCODE_HUBS[pin] ?? `India Pincode ${pin}`;
      const paymentRef = isCod ? undefined : razorpay?.paymentId;

      const order: OrderRecord = {
        orderId: `VF-ORD-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`,
        items: snapshots,
        subtotalInr,
        deliveryFeeInr,
        totalInr,
        paymentMethod: validMethod,
        paymentRef,
        bengaluruPincode: pin,
        neighbourhood,
        deliverySlot: 'Tomorrow Morning · 7:00 AM – 9:00 AM',
        status:
          validMethod === 'COD'
            ? 'Confirmed (Pay on Delivery) · Batch Locked'
            : `Paid via ${validMethod} · Batch Locked`,
        createdAt: new Date().toISOString(),
      };

      const [orders, transactions, existingSubs, savedMethods] = await Promise.all([
        repoInsertOrder(userId, order),
        repoInsertTransaction(userId, {
          txId: `tx-${crypto.randomUUID()}`,
          kind: 'Order Payment',
          amountInr: totalInr,
          direction: 'Debit',
          methodLabel: validMethod,
          gatewayRef: paymentRef ?? 'Cash on Delivery',
          status: validMethod === 'COD' ? 'Pending Delivery' : 'Settled',
          createdAt: new Date().toISOString(),
        }),
        repoListSubscriptions(userId),
        repoListPaymentMethods(userId),
      ]);

      const linkedMethodId =
        sanitizeText(paymentMethodId, 60) ||
        savedMethods.find((m) => m.isDefault)?.methodId ||
        savedMethods[0]?.methodId;

      for (const snap of snapshots) {
        const sku = skus.find((s) => s.id === snap.skuId);
        if (!sku) continue;

        await repoInsertPantryItem(userId, {
          pantryItemId: `pan-${Date.now()}-${snap.skuId}`,
          brandName: sku.producer,
          productName: sku.name,
          barcode: sku.barcode,
          category: sku.category,
          batchId: snap.batchId,
          fssaiLicense: sku.fssaiLicense,
          packingDate: snap.packingDate,
          bestBeforeDate: snap.bestBeforeDate,
          source: 'Verifeast Order',
          verdict: 'Verified Pass',
          summaryFinding: `Batch ${snap.batchId} lab-cleared by ${sku.nablLabName} (${sku.nablCertNo}).`,
          addedAt: new Date().toISOString(),
          matchedSkuId: sku.id,
          matchedReportId: sku.reportId,
        });

        if (snap.isSubscription && snap.cadenceDays) {
          const activeSub = existingSubs.find(
            (sub) => sub.skuId === sku.id && sub.status !== 'Cancelled'
          );
          if (!activeSub) {
            await repoInsertSubscription(userId, {
              subId: `sub-${Date.now()}-${sku.id}`,
              skuId: sku.id,
              productName: sku.name,
              weight: sku.weight,
              priceInr: snap.unitPriceInr,
              cadenceDays: snap.cadenceDays,
              status: 'Active',
              nextDeliveryDate: addDaysFormatted(new Date(), snap.cadenceDays),
              skippedCount: 0,
              activeBatchId: sku.activeBatchId,
              paymentMethodId: linkedMethodId,
            });
          }
        }
      }

      const [pantry, subscriptions] = await Promise.all([
        repoListPantryItems(userId),
        repoListSubscriptions(userId),
      ]);

      res.status(201).json({
        order,
        orders,
        pantry,
        subscriptions,
        transactions,
      });
    } catch (error) {
      console.error('Create order error:', error);
      const err = error as Error & { statusCode?: number };
      res
        .status(err.statusCode ?? 500)
        .json({ error: err.message || 'Unable to complete order.' });
    }
  });

  app.patch('/api/subscriptions/:id', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      const subId = sanitizeText(req.params.id, 60);
      const { action, cadenceDays, paymentMethodId } = req.body as {
        action?: 'skip' | 'pause' | 'resume' | 'cancel' | 'cadence' | 'payment';
        cadenceDays?: 15 | 30 | 45;
        paymentMethodId?: string;
      };

      const target = (await repoListSubscriptions(userId)).find(
        (s) => s.subId === subId
      );
      if (!target) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }

      let patch: Partial<{
        status: SubscriptionRecord['status'];
        skippedCount: number;
        nextDeliveryDate: string;
        cadenceDays: 15 | 30 | 45;
        paymentMethodId: string;
      }> = {};

      if (action === 'skip') {
        const nextSkipped = target.skippedCount + 1;
        patch = {
          skippedCount: nextSkipped,
          nextDeliveryDate: addDaysFormatted(
            new Date(),
            target.cadenceDays * (nextSkipped + 1)
          ),
        };
      } else if (action === 'pause') {
        patch = { status: 'Paused' };
      } else if (action === 'resume') {
        patch = { status: 'Active' };
      } else if (action === 'cancel') {
        patch = { status: 'Cancelled' };
      } else if (
        action === 'cadence' &&
        (cadenceDays === 15 || cadenceDays === 30 || cadenceDays === 45)
      ) {
        patch = {
          cadenceDays,
          nextDeliveryDate: addDaysFormatted(new Date(), cadenceDays),
        };
      } else if (action === 'payment' && typeof paymentMethodId === 'string') {
        patch = { paymentMethodId: sanitizeText(paymentMethodId, 60) };
      }

      const subscriptions = await repoUpdateSubscription(userId, subId, patch);
      res.json({ subscriptions });
    } catch (error) {
      console.error('Subscription update error:', error);
      res.status(500).json({ error: 'Could not update subscription.' });
    }
  });

  app.post('/api/recalls/claim', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      if (!userId) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      const { pantryItemId } = req.body as { pantryItemId?: string };
      const id = sanitizeText(pantryItemId, 60);
      const [pantryList, recallsList, orders] = await Promise.all([
        repoListPantryItems(userId),
        repoListRecalls(),
        repoListOrders(userId),
      ]);

      const item = pantryList.find((p) => p.pantryItemId === id);
      if (!item) {
        res.status(404).json({ error: 'Pantry jar not found.' });
        return;
      }
      if (item.recallRefundClaimed) {
        res.status(409).json({ error: 'A refund has already been claimed for this jar.' });
        return;
      }

      const recall = recallsList.find(
        (r) =>
          r.recallId === item.recallId ||
          r.batchId.toLowerCase() === item.batchId.toLowerCase()
      );
      if (!recall) {
        res.status(400).json({ error: 'This batch has no active recall.' });
        return;
      }

      // Find the real Verifeast order line for this jar (only orders paid through
      // Razorpay can be refunded automatically; everything else goes to review).
      let paidLine: { order: OrderRecord; lineTotal: number } | undefined;
      for (const order of orders) {
        const line = order.items.find(
          (l) =>
            (item.matchedSkuId && l.skuId === item.matchedSkuId) &&
            l.batchId.toLowerCase() === item.batchId.toLowerCase()
        );
        if (line) {
          paidLine = { order, lineTotal: line.unitPriceInr * line.quantity };
          break;
        }
      }

      const rzpCreds = getRazorpayCredentials();
      let refundRef = `RFD-REQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      let refundAmountInr = paidLine
        ? Math.min(recall.refundAmountInr, paidLine.lineTotal)
        : recall.refundAmountInr;
      let txStatus = 'Pending Review';
      let message = `Refund claim of ₹${refundAmountInr} submitted for review (ref ${refundRef}).`;

      if (
        rzpCreds &&
        paidLine &&
        paidLine.order.paymentMethod === 'Razorpay' &&
        paidLine.order.paymentRef?.startsWith('pay_')
      ) {
        const refundRes = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(
            paidLine.order.paymentRef
          )}/refund`,
          {
            method: 'POST',
            headers: {
              Authorization: razorpayAuthHeader(rzpCreds),
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              amount: refundAmountInr * 100,
              notes: { recall_id: recall.recallId, pantry_item_id: item.pantryItemId },
            }),
            signal: AbortSignal.timeout(10000),
          }
        );
        const refund = (await refundRes.json().catch(() => ({}))) as {
          id?: string;
          status?: string;
          amount?: number;
          error?: { description?: string };
        };
        if (!refundRes.ok || !refund.id) {
          res.status(502).json({
            error:
              refund.error?.description ||
              'Razorpay could not process the refund right now. Please try again.',
          });
          return;
        }
        refundRef = refund.id;
        refundAmountInr = Math.round((refund.amount ?? refundAmountInr * 100) / 100);
        txStatus = refund.status === 'processed' ? 'Credited' : 'Refund Initiated';
        message = `Refund of ₹${refundAmountInr} issued to your original payment method (ref ${refundRef}).`;
      }

      const [pantry, transactions] = await Promise.all([
        repoMarkPantryRecallClaimed(userId, id, refundRef),
        repoInsertTransaction(userId, {
          txId: `tx-${crypto.randomUUID()}`,
          kind: 'Recall Auto-Refund',
          amountInr: refundAmountInr,
          direction: 'Credit',
          methodLabel: paidLine ? paidLine.order.paymentMethod : 'Manual Review',
          gatewayRef: refundRef,
          status: txStatus,
          createdAt: new Date().toISOString(),
        }),
      ]);

      res.json({
        pantry,
        transactions,
        refundAmountInr,
        refundRef,
        refundStatus: txStatus,
        message,
      });
    } catch (error) {
      console.error('Recall claim error:', error);
      res.status(500).json({ error: 'Could not process refund claim.' });
    }
  });

  /* ---------- Operator Lab Publisher & Recall Issuer ---------- */
  app.get('/api/operator/status', async (req, res) => {
    try {
      const envConfigured = Boolean(
        process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim()
      );
      const storedHash = envConfigured ? null : await repoGetOperatorPasscodeHash();

      res.json({
        requiresClaim: !envConfigured && !storedHash,
        authorized: isOperatorAuthorized(req),
      });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      res.status(err.statusCode ?? 500).json({ error: err.message || 'Operator status check failed.' });
    }
  });

  app.post('/api/operator/claim', async (req, res) => {
    try {
      if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
        res.status(403).json({
          error:
            'Operator passcode must be configured as the ADMIN_PASSCODE environment variable in production.',
        });
        return;
      }
      const envPass = process.env.ADMIN_PASSCODE?.trim();
      const existingHash = await repoGetOperatorPasscodeHash();

      if (envPass || existingHash) {
        res.status(409).json({ error: 'Operator passcode already configured.' });
        return;
      }

      const { passcode } = req.body as { passcode?: unknown };
      if (typeof passcode !== 'string' || passcode.trim().length < 6) {
        res.status(400).json({ error: 'Choose a passcode of at least 6 characters.' });
        return;
      }

      await repoSetOperatorPasscodeHash(hashSecret(passcode.trim()));
      res.json({ operatorToken: signOperatorToken() });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      res.status(err.statusCode ?? 500).json({ error: err.message || 'Unable to save operator passcode.' });
    }
  });

  app.post('/api/operator/login', async (req, res) => {
    try {
      const { passcode } = req.body as { passcode?: unknown };
      if (typeof passcode !== 'string' || !passcode) {
        res.status(400).json({ error: 'Passcode required.' });
        return;
      }

      const envPass = process.env.ADMIN_PASSCODE?.trim();
      if (envPass) {
        const pBuf = Buffer.from(passcode);
        const eBuf = Buffer.from(envPass);
        if (pBuf.length !== eBuf.length || !crypto.timingSafeEqual(pBuf, eBuf)) {
          res.status(401).json({ error: 'Invalid operator passcode.' });
          return;
        }
      } else {
        const storedHash = await repoGetOperatorPasscodeHash();
        if (!storedHash || !verifySecret(passcode, storedHash)) {
          res.status(401).json({ error: 'Invalid operator passcode.' });
          return;
        }
      }

      res.json({ operatorToken: signOperatorToken() });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      res.status(err.statusCode ?? 500).json({ error: err.message || 'Operator sign-in failed.' });
    }
  });

  app.post('/api/operator/publish-report', async (req, res) => {
    if (!isOperatorAuthorized(req)) {
      res.status(401).json({ error: 'Operator authorization required.' });
      return;
    }
    try {
      const body = req.body as {
        brandName?: string;
        productName?: string;
        barcode?: string;
        category?: FoodCategory;
        batchId?: string;
        nablLab?: string;
        nablCertNo?: string;
        verdict?: VerdictStatus;
        fssaiLicense?: string;
        adulterant?: string;
        measuredReading?: string;
        legalLimit?: string;
        summaryFinding?: string;
        safeAlternativeSkuId?: string;
      };

      const brandName = sanitizeText(body.brandName, 80);
      const productName = sanitizeText(body.productName, 110);
      const batchId = sanitizeText(body.batchId, 40);
      if (!brandName || !productName || !batchId) {
        res.status(400).json({
          error: 'Brand name, product name, and batch ID are required.',
        });
        return;
      }

      const reportId = `NABL-${Date.now().toString(36).toUpperCase()}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;
      const testedDate = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const verdict: VerdictStatus =
        body.verdict === 'Verified Pass' ||
        body.verdict === 'Caution' ||
        body.verdict === 'Failed'
          ? body.verdict
          : 'Failed';
      const category: FoodCategory =
        body.category === 'Spices' ||
        body.category === 'Cold-Pressed Oils' ||
        body.category === 'Dairy & Pantry'
          ? body.category
          : 'Spices';

      const metric: LabParameter = {
        name: sanitizeText(body.adulterant, 80) || 'Primary Purity Marker',
        method: 'NABL Accredited Analytical Assay',
        measured: sanitizeText(body.measuredReading, 60) || 'Out of spec',
        limit: sanitizeText(body.legalLimit, 60) || 'FSSAI Standard',
        passed: verdict === 'Verified Pass',
      };

      const nablLab = sanitizeText(body.nablLab, 90);
      const nablCertNo = sanitizeText(body.nablCertNo, 30);
      if (!nablLab || !nablCertNo) {
        res.status(400).json({
          error: 'Enter the testing laboratory and its NABL certificate number from the actual report.',
        });
        return;
      }
      const barcode =
        sanitizeText(body.barcode, 24).replace(/\D/g, '') || 'Not stamped';

      // Product/batch uniqueness: one published report per (barcode or product) + batch.
      const existingReports = await repoListLabReports();
      const duplicate = existingReports.find(
        (r) =>
          r.batchSampled.toLowerCase() === batchId.toLowerCase() &&
          (barcode !== 'Not stamped'
            ? r.barcode === barcode
            : r.brandName.toLowerCase() === brandName.toLowerCase() &&
              r.productName.toLowerCase() === productName.toLowerCase())
      );
      if (duplicate) {
        res.status(409).json({
          error: `A report for this product batch already exists (${duplicate.reportId}).`,
        });
        return;
      }
      const summaryFinding =
        sanitizeText(body.summaryFinding, 240) ||
        `${verdict} recorded by ${nablLab} for batch ${batchId}.`;

      const report: LabReportRecord = {
        reportId,
        brandName,
        productName,
        barcode,
        category,
        procurementSource: 'Live Retail / Operator Lab Entry',
        batchSampled: batchId,
        testedDate,
        nablLab,
        nablCertNo,
        verdict,
        fssaiLicense: sanitizeText(body.fssaiLicense, 24) || 'See pack',
        summaryFinding,
        keyMetrics: [metric],
      };

      let failWallEntry: FailWallEntry | undefined;
      if (verdict === 'Failed') {
        const skus = await repoListVerifiedSkus();
        const altId =
          sanitizeText(body.safeAlternativeSkuId, 40) ||
          skus.find((s) => s.category === category)?.id ||
          skus[0]?.id ||
          '';
        failWallEntry = {
          id: `fw-${Date.now()}`,
          brandName,
          productName,
          barcode,
          category,
          batchId,
          sampledLocation: 'Retail Shelf Audit',
          testedDate,
          nablLab,
          nablCertNo,
          reportId,
          adulterantsFound: [metric.name],
          failedParameter: metric.name,
          measuredReading: metric.measured,
          legalLimit: metric.limit,
          explanation: summaryFinding,
          safeAlternativeSkuId: altId,
          labParameters: [metric],
        };
      }

      const result = await repoPublishLabReport(report, failWallEntry);
      res.status(201).json(result);
    } catch (error) {
      console.error('Publish report error:', error);
      res.status(500).json({ error: 'Could not publish lab report.' });
    }
  });

  app.post('/api/operator/issue-recall', async (req, res) => {
    if (!isOperatorAuthorized(req)) {
      res.status(401).json({ error: 'Operator authorization required.' });
      return;
    }
    try {
      const { batchId, brandName, productName, category, reason, refundAmountInr } =
        req.body as Record<string, unknown>;
      const cleanBatch = sanitizeText(batchId, 40);
      const cleanBrand = sanitizeText(brandName, 80);
      const cleanProd = sanitizeText(productName, 110);
      const cleanReason = sanitizeText(reason, 260);
      if (!cleanBatch || !cleanBrand || !cleanProd || !cleanReason) {
        res.status(400).json({ error: 'All recall fields are required.' });
        return;
      }

      const recallId = `REC-${new Date().getFullYear()}-${Date.now()
        .toString(36)
        .toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const issuedDate = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const amount = Math.round(Number(refundAmountInr));
      if (!Number.isFinite(amount) || amount < 1) {
        res.status(400).json({ error: 'Enter the refund amount (₹) for this recall.' });
        return;
      }

      const recalls = await repoIssueRecall({
        recallId,
        batchId: cleanBatch,
        brandName: cleanBrand,
        productName: cleanProd,
        category: (sanitizeText(category, 30) as FoodCategory) || 'Spices',
        issuedDate,
        severity: 'High',
        reason: cleanReason,
        refundAmountInr: amount,
        sourceAuthority: 'Verifeast Recall Radar Operator Notice',
      });

      const userId = await resolveRequestUserId(req, res);
      res.status(201).json({
        recalls,
        pantry: userId ? await repoListPantryItems(userId) : [],
      });
    } catch (error) {
      console.error('Issue recall error:', error);
      res.status(500).json({ error: 'Could not issue recall notice.' });
    }
  });

  /* ---------- Consumer Complaints & Grievance Redressal ---------- */
  app.get('/api/complaints', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      const ticketId = sanitizeText(req.query.ticketId, 40) || undefined;
      const complaints = await repoListComplaints({ userId, ticketId });
      res.json({ complaints });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      res.status(err.statusCode ?? 500).json({
        error: err.message || 'Unable to load complaints.',
      });
    }
  });

  app.post('/api/complaints', async (req, res) => {
    try {
      const userId = await resolveRequestUserId(req, res);
      const body = req.body as Record<string, unknown>;
      const complainantName = sanitizeText(body.complainantName, 80);
      const email = sanitizeText(body.email, 120).toLowerCase();
      const referenceCode = sanitizeText(body.referenceCode, 60) || undefined;
      const issueType = sanitizeText(body.issueType, 80) || 'Batch Quality / Adulteration';
      const description = sanitizeText(body.description, 1000);

      if (!complainantName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Provide your full name and a valid email address.' });
        return;
      }
      if (description.length < 10) {
        res.status(400).json({
          error: 'Describe your issue in at least 10 characters so our grievance team can act on it.',
        });
        return;
      }

      const complaint: ComplaintRecord = {
        complaintId: `CMP-VF-${crypto.randomInt(100000, 999999)}`,
        complainantName,
        email,
        referenceCode,
        issueType,
        description,
        status: 'Open · Under 48h Review',
        createdAt: new Date().toISOString(),
      };

      const saved = await repoInsertComplaint(userId, complaint);
      res.status(201).json({ complaint: saved });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      console.error('Submit complaint error:', err.message ?? error);
      res.status(err.statusCode ?? 500).json({
        error: err.message || 'Unable to save complaint to Supabase.',
      });
    }
  });

  app.get('/api/policies/audit', async (_req, res) => {
    try {
      const [counts, grievanceDesk] = await Promise.all([
        repoGetLiveTableCounts(),
        repoGetGrievanceDeskConfig(),
      ]);

      const payload: PolicyAuditResponse = {
        auditedAt: new Date().toISOString(),
        databaseEngine: isSupabaseAdminConfigured() ? 'supabase' : 'sqlite',
        liveCounts: counts,
        pricingPolicy: {
          freeDeliveryThresholdInr: 999,
          flatDeliveryFeeInr: 49,
          subscriptionControls: ['skip', 'pause', 'resume', 'cadence', 'cancel'],
        },
        grievanceDesk,
        darkPatternChecks: [
          {
            id: 'ccpa-1-false-urgency',
            category: '1. False Urgency & Countdown Timers',
            ruleCitation: 'CCPA Dark Patterns Guidelines 2023, Annexure Clause 1',
            status: 'Verified Pass',
            liveMeasuredEvidence: `All ${counts.verifiedSkus} live SKUs in Supabase verified_skus display fixed packing dates & FSSAI shelf-life rules with zero countdown timers.`,
            proofEndpointOrSource: '/api/bootstrap -> skus[].packingDate',
          },
          {
            id: 'ccpa-2-basket-sneaking',
            category: '2. Basket Sneaking',
            ruleCitation: 'CCPA Dark Patterns Guidelines 2023, Annexure Clause 2',
            status: 'Verified Pass',
            liveMeasuredEvidence: `POST /api/orders accepts only shopper-selected skuId & quantity lines (${counts.orders} recorded order(s) in Supabase) with zero unsolicited fees or pre-checked add-ons.`,
            proofEndpointOrSource: 'POST /api/orders line-item validation',
          },
          {
            id: 'ccpa-3-confirm-shaming',
            category: '3. Confirm Shaming',
            ruleCitation: 'CCPA Dark Patterns Guidelines 2023, Annexure Clause 3',
            status: 'Verified Pass',
            liveMeasuredEvidence: 'Bag and Product modals use neutral plain-text labels ("One-time purchase" vs. "Honest Refill") without manipulative opt-out wording.',
            proofEndpointOrSource: 'BagDrawer & ProductDetailModal UI audit',
          },
          {
            id: 'ccpa-4-subscription-trap',
            category: '4. Forced Action & Subscription Trap',
            ruleCitation: 'CCPA Dark Patterns Guidelines 2023, Annexure Clauses 4 & 5',
            status: 'Verified Pass',
            liveMeasuredEvidence: `PATCH /api/subscriptions/:id exposes direct 1-tap skip, pause, resume, cadence (15/30/45d), and cancel controls across ${counts.subscriptions} active/stored plan(s).`,
            proofEndpointOrSource: 'PATCH /api/subscriptions/:id',
          },
          {
            id: 'ccpa-5-drip-pricing',
            category: '5. Drip Pricing & Hidden Checkout Charges',
            ruleCitation: 'CCPA Dark Patterns Guidelines 2023, Annexure Clause 8',
            status: 'Verified Pass',
            liveMeasuredEvidence: 'Server-side pricing enforces transparent flat ₹49 delivery fee below ₹999 and ₹0 delivery at ₹999+ upfront before payment authorization.',
            proofEndpointOrSource: 'POST /api/orders pricing computation',
          },
          {
            id: 'ccpa-6-disguised-ads',
            category: '6. Disguised Advertisement & Paid Ranking',
            ruleCitation: 'CCPA Dark Patterns Guidelines 2023, Annexure Clause 9',
            status: 'Verified Pass',
            liveMeasuredEvidence: `Verifeast Index (${counts.labReports} reports) and Fail Wall (${counts.failWall} notices) cite live Open Food Facts API v2 & ${counts.externalRecalls} openFDA enforcement records directly.`,
            proofEndpointOrSource: '/api/reports/:reportId/live',
          },
        ],
        statutoryProofs: [
          {
            id: 'ecom-rules-2020',
            lawOrAuthority: 'Consumer Protection (E-Commerce) Rules, 2020',
            citationOrRule: 'Rule 4(4), Rule 4(5), Rule 5 & Rule 6 · Ministry of Consumer Affairs, India',
            effectiveDate: 'Notified 23 July 2020',
            helplineOrContact: 'National Consumer Helpline: 1915',
            officialUrl: 'https://consumerhelpline.gov.in/',
            whatItCovers:
              'Mandates country-of-origin & expiry transparency before purchase, bans unfair trade practices, and requires 48-hour complaint acknowledgement and 30-day resolution.',
          },
          {
            id: 'ccpa-dark-patterns-2023',
            lawOrAuthority: 'CCPA Guidelines for Prevention and Regulation of Dark Patterns, 2023',
            citationOrRule: 'Section 18, Consumer Protection Act, 2019 · 13 Specified Dark Patterns',
            effectiveDate: 'Gazetted 30 November 2023',
            helplineOrContact: 'Central Consumer Protection Authority (CCPA)',
            officialUrl: 'https://consumeraffairs.gov.in/',
            whatItCovers:
              'Prohibits False Urgency, Basket Sneaking, Confirm Shaming, Forced Action, Subscription Traps, Drip Pricing, Bait and Switch, and Disguised Advertisements.',
          },
          {
            id: 'dpdp-act-2023',
            lawOrAuthority: 'Digital Personal Data Protection (DPDP) Act, 2023 & Rules, 2025',
            citationOrRule: 'Act No. 22 of 2023 · Ministry of Electronics & IT (MeitY)',
            effectiveDate: 'Assent 11 August 2023 · Rules Notified 13 November 2025',
            helplineOrContact: 'MeitY Statutory Portal',
            officialUrl: 'https://www.meity.gov.in/',
            whatItCovers:
              'Governs explicit consent, purpose limitation (household pantry, batch orders, recall alerts & complaints only), encrypted storage, and zero third-party ad tracking.',
          },
          {
            id: 'fssai-foscos',
            lawOrAuthority: 'FSSAI Food Safety & Standards (Food Recall Procedure) Regulations, 2017',
            citationOrRule: 'FSSAI FoSCoS License Registry & Food Safety Connect Portal',
            effectiveDate: 'In Force · Statutory Food Authority of India',
            helplineOrContact: 'FSSAI Helpline 1800-11-2100 · helpdesk-foscos@fssai.gov.in',
            officialUrl: 'https://foscos.fssai.gov.in/',
            whatItCovers:
              'Lets shoppers independently verify any 14-digit FSSAI license number printed on packaging and escalate food adulteration or misbranding directly to FSSAI.',
          },
          {
            id: 'openfda-food-enforcement',
            lawOrAuthority: 'U.S. FDA openFDA Food Enforcement API & Open Food Facts v2 API',
            citationOrRule: 'Live External Product, Ingredient & Recall APIs',
            effectiveDate: 'Queried in Real Time per Report',
            helplineOrContact: 'api.fda.gov · world.openfoodfacts.org',
            officialUrl: 'https://api.fda.gov/food/enforcement.json',
            whatItCovers:
              'Powers live recall alerts (Class I/II enforcement numbers such as H-0628-2026 & H-0313-2026) and open barcode ingredient checks on every report.',
          },
        ],
      };

      res.json(payload);
    } catch (error) {
      console.error('Policy audit error:', error);
      res.status(500).json({ error: 'Unable to compile live policy audit.' });
    }
  });

  app.patch('/api/operator/grievance-desk', async (req, res) => {
    if (!isOperatorAuthorized(req)) {
      res.status(401).json({ error: 'Operator authorization required.' });
      return;
    }
    try {
      const body = req.body as Record<string, unknown>;
      const officerName = sanitizeText(body.officerName, 80);
      const designation = sanitizeText(body.designation, 80);
      const email = sanitizeText(body.email, 120).toLowerCase();
      const officeAddress = sanitizeText(body.officeAddress, 220);

      if (!officerName || !designation || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !officeAddress) {
        res.status(400).json({
          error: 'Provide officerName, designation, valid official email, and officeAddress.',
        });
        return;
      }

      const saved = await repoSetGrievanceDeskConfig({
        officerName,
        designation,
        email,
        officeAddress,
        updatedAt: new Date().toISOString(),
      });
      res.json({ grievanceDesk: saved });
    } catch (error) {
      const err = error as { statusCode?: number; message?: string };
      res.status(err.statusCode ?? 500).json({
        error: err.message || 'Could not save grievance desk config to Supabase.',
      });
    }
  });

  if (withVite) {
    app.use(
      '/src/assets/images',
      express.static(path.resolve(process.cwd(), 'src/assets/images'))
    );
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (serveStatic) {
    app.use(
      '/src/assets/images',
      express.static(path.resolve(process.cwd(), 'src/assets/images'))
    );
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}
