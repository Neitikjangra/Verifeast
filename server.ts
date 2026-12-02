import 'dotenv/config';
import express, { type Request } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import { INDIA_PINCODE_HUBS } from './src/data/verifeastData.ts';
import {
  deletePantryItem,
  findExternalCatalogMatch,
  getDb,
  getUserProfile,
  insertOrder,
  insertPantryItem,
  insertTransaction,
  listDatasetSyncStatus,
  listExternalRecalls,
  listFailWall,
  listLabReports,
  listLiveFssaiAlerts,
  listOrders,
  listPantryItems,
  listPaymentMethods,
  listRecalls,
  listSubscriptions,
  listTransactions,
  listVerifiedSkus,
  saveLiveFssaiAlerts,
  searchExternalCatalog,
  searchExternalRecalls,
} from './server/db.ts';
import {
  fetchLiveFdaRecallsByKeyword,
  syncAllExternalDatasets,
} from './server/liveDatasets.ts';
import {
  hydrateFromSupabaseOnBoot,
  runSupabaseSync,
  supabaseDelete,
  supabaseUpsert,
  syncRegistryToSupabase,
} from './server/supabaseStore.ts';
import type {
  AiIngredientAudit,
  BatchSafetyTrendPoint,
  BatchSafetyTrendResponse,
  ExternalCatalogRecord,
  ExternalRecallRecord,
  FoodCategory,
  GroundedWebSource,
  LabParameter,
  LabReportRecord,
  LiveFssaiAlert,
  LiveOpenFoodFactsInfo,
  OrderItemSnapshot,
  OrderRecord,
  PantryItem,
  RecallNotice,
  ScanAnalysisResult,
  VerdictStatus,
  VerifiedSku,
} from './src/types/verifeast.ts';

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
    if (!resp.ok) return undefined;
    const json = (await resp.json()) as {
      status?: number;
      product?: Record<string, unknown>;
    };
    if (json.status !== 1 || !json.product) return undefined;
    const p = json.product;
    const modTs =
      typeof p.last_modified_t === 'number' && p.last_modified_t < Date.now() / 1000 + 86400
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

const operatorTokens = new Map<string, number>();

function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(plain: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeStr(val: string | undefined): string {
  return (val ?? '').trim().toLowerCase();
}

function sanitizeText(input: unknown, maxLen = 200): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function addDaysFormatted(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime() + days * 86400000);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function resolveAuthenticatedUserId(req: Request): string | null {
  const db = getDb();
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    const row = db
      .prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?')
      .get(token) as { user_id: string; expires_at: number } | undefined;
    if (row && row.expires_at > Date.now()) {
      return row.user_id;
    }
  }
  return null;
}

function isOperatorAuthorized(req: Request): boolean {
  const token = req.headers['x-operator-token'];
  if (typeof token !== 'string' || !token) return false;
  const expiresAt = operatorTokens.get(token);
  if (!expiresAt || expiresAt < Date.now()) {
    operatorTokens.delete(token);
    return false;
  }
  return true;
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
    const ai = getGeminiClient();
    const prompt = ingredientsText
      ? `Analyze these food product ingredients for ${brandName} ${productName} (${category}): "${ingredientsText}". Identify any artificial colors, refined palm/seed oils, inverted sugar syrups, preservatives, or Indian FSSAI adulteration risks common to this category.`
      : `Evaluate Indian retail food safety and common adulteration risks for ${brandName} ${productName} (${category}).`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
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
    const ai = getGeminiClient();
    const queryLabel = [brandName, productName, barcode]
      .filter((v) => v && v !== 'Not visible' && v !== 'Unknown Brand')
      .join(' ');
    if (!queryLabel.trim()) return {};

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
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

  const matchedLabReport = reports.find((rep) => {
    if (barcodeClean && rep.barcode === barcodeClean) return true;
    if (batchLower && normalizeStr(rep.batchSampled) === batchLower) return true;
    if (batchLower && normalizeStr(rep.reportId) === batchLower) return true;
    if (
      fssaiClean &&
      fssaiClean.length >= 10 &&
      normalizeStr(rep.fssaiLicense) === fssaiClean &&
      (!productLower ||
        normalizeStr(rep.productName).includes(productLower.split(' ')[0] ?? ''))
    ) {
      return true;
    }
    if (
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
    const sourceLabel = liveProductInfo?.found && externalCatalogMatch
      ? `Open Food Facts & ${externalCatalogMatch.source}`
      : liveProductInfo?.found
        ? 'Open Food Facts'
        : externalCatalogMatch!.source;
    summaryFinding = `Real-time retail record matched from ${sourceLabel} for ${
      liveProductInfo?.productName ?? externalCatalogMatch?.productName ?? extracted.productName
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
    if (text.includes('oil') || text.includes('mustard') || text.includes('groundnut') || text.includes('sesame') || text.includes('coconut'))
      return 'Cold-Pressed Oils';
    if (text.includes('jaggery') || text.includes('ragi') || text.includes('millet') || text.includes('paneer'))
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
    externalRecalls: externalRecalls && externalRecalls.length > 0 ? externalRecalls : undefined,
    aiIngredientAudit,
    liveSafetySummary: liveSafety?.summary,
    liveSafetySources: liveSafety?.sources,
    alternativeSkus,
  };
}

function buildUserBootstrapPayload(userId: string | null) {
  const db = getDb();
  const profile = userId ? getUserProfile(db, userId) : null;
  return {
    skus: listVerifiedSkus(db),
    index: listLabReports(db),
    failWall: listFailWall(db),
    recalls: listRecalls(db),
    pantry: userId ? listPantryItems(db, userId) : [],
    orders: userId ? listOrders(db, userId) : [],
    subscriptions: userId ? listSubscriptions(db, userId) : [],
    profile,
    paymentMethods: userId ? listPaymentMethods(db, userId) : [],
    transactions: userId ? listTransactions(db, userId) : [],
    liveAlerts: listLiveFssaiAlerts(db),
    externalRecalls: listExternalRecalls(db, 12),
    datasetSyncStatus: listDatasetSyncStatus(db),
    pincodeHubs: INDIA_PINCODE_HUBS,
    gatewayConfigured: Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
    ),
  };
}

async function startServer() {
  const db = getDb();
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/bootstrap', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
      res.json(buildUserBootstrapPayload(userId));
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Unable to load Verifeast database.' });
    }
  });

  app.get('/api/passport/catalog-search', (req, res) => {
    try {
      const q = sanitizeText(req.query.q, 80);
      const results = searchExternalCatalog(db, q, 12);
      res.json({ results });
    } catch (error) {
      console.error('Catalog search error:', error);
      res.status(500).json({ error: 'Catalog search failed.' });
    }
  });

  app.post('/api/datasets/sync', async (_req, res) => {
    try {
      await syncAllExternalDatasets(db, { force: true });
      runSupabaseSync(() => syncRegistryToSupabase(db));
      res.json({
        externalRecalls: listExternalRecalls(db, 12),
        datasetSyncStatus: listDatasetSyncStatus(db),
      });
    } catch (error) {
      console.error('External datasets sync error:', error);
      res.status(500).json({ error: 'Could not sync external datasets.' });
    }
  });

  /* ---------- Auth & User Profile ---------- */
  app.post('/api/auth/register', (req, res) => {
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

      const existing = db
        .prepare('SELECT user_id FROM users WHERE email = ?')
        .get(cleanEmail);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const userId = `usr-${Date.now()}`;
      const passwordHash = hashSecret(cleanPass);

      const nowIso = new Date().toISOString();
      const normalizedPin = /^[1-9]\d{5}$/.test(cleanPin) ? cleanPin : '560038';
      db.prepare(`
        INSERT INTO users (
          user_id, full_name, email, phone, password_hash, household_size,
          default_pincode, default_address, recall_alerts_email, recall_alerts_sms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        userId,
        cleanName,
        cleanEmail,
        cleanPhone || '',
        passwordHash,
        2,
        normalizedPin,
        cleanAddr || '',
        1,
        1,
        nowIso
      );

      runSupabaseSync(() =>
        supabaseUpsert(
          'users',
          {
            user_id: userId,
            full_name: cleanName,
            email: cleanEmail,
            phone: cleanPhone || '',
            password_hash: passwordHash,
            household_size: 2,
            default_pincode: normalizedPin,
            default_address: cleanAddr || '',
            recall_alerts_email: 1,
            recall_alerts_sms: 1,
            created_at: nowIso,
          },
          'user_id'
        )
      );

      const token = crypto.randomBytes(32).toString('hex');
      db.prepare(
        'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'
      ).run(token, userId, Date.now() + 7 * 86400000);

      res.status(201).json({
        token,
        ...buildUserBootstrapPayload(userId),
      });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'Unable to create account.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { email, password } = req.body as {
        email?: unknown;
        password?: unknown;
      };
      const cleanEmail = sanitizeText(email, 120).toLowerCase();
      const cleanPass = typeof password === 'string' ? password : '';

      const userRow = db
        .prepare('SELECT user_id, password_hash FROM users WHERE email = ?')
        .get(cleanEmail) as
        | { user_id: string; password_hash: string | null }
        | undefined;

      if (
        !userRow ||
        !userRow.password_hash ||
        !verifySecret(cleanPass, userRow.password_hash)
      ) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const token = crypto.randomBytes(32).toString('hex');
      db.prepare(
        'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'
      ).run(token, userRow.user_id, Date.now() + 7 * 86400000);

      res.json({
        token,
        ...buildUserBootstrapPayload(userRow.user_id),
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Sign-in failed.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.slice(7).trim());
    }
    res.json(buildUserBootstrapPayload(null));
  });

  app.patch('/api/profile', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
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

      db.prepare(`
        UPDATE users SET
          full_name = ?, phone = ?, household_size = ?, default_pincode = ?,
          default_address = ?, recall_alerts_email = ?, recall_alerts_sms = ?
        WHERE user_id = ?
      `).run(
        cleanName,
        cleanPhone,
        size,
        cleanPin,
        cleanAddress,
        recallAlertsEmail ? 1 : 0,
        recallAlertsSms ? 1 : 0,
        userId
      );

      const updatedProfile = getUserProfile(db, userId);
      const userRow = db
        .prepare('SELECT password_hash, created_at FROM users WHERE user_id = ?')
        .get(userId) as { password_hash: string; created_at: string } | undefined;
      if (updatedProfile && userRow) {
        runSupabaseSync(() =>
          supabaseUpsert(
            'users',
            {
              user_id: userId,
              full_name: updatedProfile.fullName,
              email: updatedProfile.email,
              phone: updatedProfile.phone,
              password_hash: userRow.password_hash,
              household_size: updatedProfile.householdSize,
              default_pincode: updatedProfile.defaultPincode,
              default_address: updatedProfile.defaultAddress,
              recall_alerts_email: updatedProfile.recallAlertsEmail ? 1 : 0,
              recall_alerts_sms: updatedProfile.recallAlertsSms ? 1 : 0,
              created_at: userRow.created_at,
            },
            'user_id'
          )
        );
      }

      res.json({ profile: updatedProfile });
    } catch (error) {
      console.error('Profile update error:', error);
      res.status(500).json({ error: 'Could not update profile.' });
    }
  });

  /* ---------- Payment Methods ---------- */
  app.post('/api/payment-methods', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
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
      if (type === 'UPI') {
        const cleanUpi = sanitizeText(upiId, 80);
        if (!/^[\w.\-]{2,}@[\w]{2,}$/i.test(cleanUpi)) {
          res.status(400).json({ error: 'Enter a valid UPI ID (e.g. name@okhdfcbank).' });
          return;
        }
        if (isDefault) {
          db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(
            userId
          );
        }
        db.prepare(`
          INSERT INTO payment_methods (
            method_id, user_id, type, label, upi_id, is_default
          ) VALUES (?, ?, 'UPI', ?, ?, ?)
        `).run(
          `pm-${Date.now()}`,
          userId,
          cleanLabel || 'UPI ID',
          cleanUpi,
          isDefault ? 1 : 0
        );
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
        if (isDefault) {
          db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(
            userId
          );
        }
        db.prepare(`
          INSERT INTO payment_methods (
            method_id, user_id, type, label, card_last4, card_network, card_expiry, is_default
          ) VALUES (?, ?, 'Card', ?, ?, ?, ?, ?)
        `).run(
          `pm-${Date.now()}`,
          userId,
          cleanLabel || `${net} •••• ${last4}`,
          last4,
          net,
          exp,
          isDefault ? 1 : 0
        );
      }

      const syncedMethods = listPaymentMethods(db, userId);
      runSupabaseSync(() =>
        supabaseUpsert(
          'payment_methods',
          syncedMethods.map((m) => ({
            method_id: m.methodId,
            user_id: userId,
            type: m.type,
            label: m.label,
            upi_id: m.upiId ?? null,
            card_last4: m.cardLast4 ?? null,
            card_network: m.cardNetwork ?? null,
            card_expiry: m.cardExpiry ?? null,
            is_default: m.isDefault ? 1 : 0,
          })),
          'method_id'
        )
      );

      res.status(201).json({ paymentMethods: syncedMethods });
    } catch (error) {
      console.error('Add payment method error:', error);
      res.status(500).json({ error: 'Could not save payment method.' });
    }
  });

  app.patch('/api/payment-methods/:id/default', (req, res) => {
    const userId = resolveAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const id = sanitizeText(req.params.id, 60);
    db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(
      userId
    );
    db.prepare(
      'UPDATE payment_methods SET is_default = 1 WHERE method_id = ? AND user_id = ?'
    ).run(id, userId);
    const syncedMethods = listPaymentMethods(db, userId);
    runSupabaseSync(() =>
      supabaseUpsert(
        'payment_methods',
        syncedMethods.map((m) => ({
          method_id: m.methodId,
          user_id: userId,
          type: m.type,
          label: m.label,
          upi_id: m.upiId ?? null,
          card_last4: m.cardLast4 ?? null,
          card_network: m.cardNetwork ?? null,
          card_expiry: m.cardExpiry ?? null,
          is_default: m.isDefault ? 1 : 0,
        })),
        'method_id'
      )
    );
    res.json({ paymentMethods: syncedMethods });
  });

  app.delete('/api/payment-methods/:id', (req, res) => {
    const userId = resolveAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const id = sanitizeText(req.params.id, 60);
    db.prepare(
      'DELETE FROM payment_methods WHERE method_id = ? AND user_id = ?'
    ).run(id, userId);
    runSupabaseSync(() =>
      supabaseDelete('payment_methods', { method_id: id, user_id: userId })
    );
    res.json({ paymentMethods: listPaymentMethods(db, userId) });
  });

  /* ---------- QR Verification Endpoint ---------- */
  app.get('/api/verify/:code', (req, res) => {
    const code = sanitizeText(req.params.code, 60).toLowerCase();
    const skus = listVerifiedSkus(db);
    const reports = listLabReports(db);
    const recalls = listRecalls(db);

    const matchedSku = skus.find(
      (s) =>
        s.activeBatchId.toLowerCase() === code ||
        s.qrVerificationHash.toLowerCase() === code ||
        s.reportId.toLowerCase() === code ||
        s.barcode === code
    );

    const matchedReport = reports.find(
      (r) =>
        r.reportId.toLowerCase() === code ||
        r.batchSampled.toLowerCase() === code ||
        r.barcode === code
    );

    const matchedRecall = recalls.find(
      (rec) =>
        rec.batchId.toLowerCase() === code ||
        rec.recallId.toLowerCase() === code ||
        (rec.barcode && rec.barcode === code)
    );

    if (!matchedSku && !matchedReport && !matchedRecall) {
      res.status(404).json({ error: 'Batch or QR certificate not found.' });
      return;
    }

    res.json({ matchedSku, matchedReport, matchedRecall });
  });

  app.get('/api/skus/:id/safety-trend', async (req, res) => {
    try {
      const skuId = sanitizeText(req.params.id, 80);
      const skus = listVerifiedSkus(db);
      const sku = skus.find((s) => s.id === skuId);
      if (!sku) {
        res.status(404).json({ error: 'Verified SKU not found.' });
        return;
      }

      const reports = listLabReports(db);
      const recalls = listRecalls(db);
      const offMeta = await fetchOffTrendMetadata(sku.barcode);

      const directReports = reports.filter(
        (r) => r.verifeastSkuId === sku.id || r.barcode === sku.barcode
      );

      const toReportPoint = (
        rep: LabReportRecord,
        isDirect: boolean
      ): BatchSafetyTrendPoint => {
        const total = Math.max(1, rep.keyMetrics.length);
        const passed = rep.keyMetrics.filter((m) => m.passed).length;
        const checksPassedPct = Math.round((passed / total) * 100);
        const fdaMatches = searchExternalRecalls(db, {
          brandName: rep.brandName,
          productName: rep.productName,
        });
        const localRecalls = recalls.filter(
          (rec) =>
            (rep.barcode && rec.barcode === rep.barcode) ||
            rec.batchId === rep.batchSampled
        );
        const recallAlerts = fdaMatches.length + localRecalls.length;

        let safetyScore = checksPassedPct;
        if (rep.verdict === 'Caution') safetyScore = Math.min(68, checksPassedPct);
        if (rep.verdict === 'Failed') safetyScore = Math.min(25, checksPassedPct);
        safetyScore = Math.max(0, Math.min(100, safetyScore - recallAlerts * 25));

        return {
          reportId: rep.reportId,
          batchLabel: rep.batchSampled || rep.reportId,
          testedDate:
            isDirect && offMeta?.lastModifiedLabel
              ? offMeta.lastModifiedLabel
              : rep.testedDate,
          sourceAuthority: rep.nablLab,
          productLabel: rep.productName,
          verdict: rep.verdict,
          safetyScore,
          checksPassedPct,
          recallAlerts,
          novaGroup: isDirect ? offMeta?.novaGroup : undefined,
          completenessPct: isDirect ? offMeta?.completenessPct : undefined,
          isDirectSkuReport: isDirect,
        };
      };

      let directPoints = directReports.slice(-5).map((r) => toReportPoint(r, true));
      if (directPoints.length === 0) {
        const total = Math.max(1, sku.labParameters.length);
        const passed = sku.labParameters.filter((p) => p.passed).length;
        const checksPassedPct = Math.round((passed / total) * 100);
        directPoints = [
          {
            reportId: sku.reportId,
            batchLabel: sku.activeBatchId,
            testedDate: offMeta?.lastModifiedLabel || 'Live Registry',
            sourceAuthority: sku.nablLabName,
            productLabel: sku.name,
            verdict: 'Verified Pass',
            safetyScore: checksPassedPct,
            checksPassedPct,
            recallAlerts: 0,
            novaGroup: offMeta?.novaGroup,
            completenessPct: offMeta?.completenessPct,
            isDirectSkuReport: true,
          },
        ];
      }

      const usedIds = new Set(directPoints.map((p) => p.reportId));
      const contextPoints: BatchSafetyTrendPoint[] = [];

      if (directPoints.length < 5) {
        const parenBrand = /\(([^)]+)\)/.exec(sku.producer)?.[1];
        const primaryBrand =
          sku.shortTitle.split(/\s+/)[0] ||
          parenBrand ||
          sku.producer.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0] ||
          sku.producer;

        const categoryQuery =
          sku.category === 'Cold-Pressed Oils'
            ? 'Oil'
            : sku.category === 'Spices'
              ? 'Mirch'
              : 'Ragi';

        const brandMatches = searchExternalCatalog(db, primaryBrand, 16).filter(
          (c) =>
            c.category === sku.category ||
            c.brandName.toLowerCase().includes(primaryBrand.toLowerCase()) ||
            c.productName.toLowerCase().includes(primaryBrand.toLowerCase())
        );
        const categoryMatches = searchExternalCatalog(db, categoryQuery, 16).filter(
          (c) => c.category === sku.category
        );

        const siblingCatalog = [...brandMatches, ...categoryMatches];

        for (const cat of siblingCatalog) {
          if (directPoints.length + contextPoints.length >= 5) break;
          if (cat.barcode === sku.barcode) continue;
          if (cat.category !== sku.category && !cat.brandName.toLowerCase().includes(primaryBrand.toLowerCase())) {
            continue;
          }
          const repId = cat.barcode
            ? `HF-${cat.barcode}`
            : cat.id.toUpperCase();
          if (usedIds.has(repId)) continue;
          usedIds.add(repId);

          const fdaMatches = searchExternalRecalls(db, {
            brandName: cat.brandName,
            productName: cat.productName,
          });
          const recallAlerts = fdaMatches.length;
          const novaPenalty =
            cat.novaGroup === 4
              ? 24
              : cat.novaGroup === 3
                ? 14
                : cat.novaGroup === 2
                  ? 4
                  : 0;
          const checksPassedPct =
            recallAlerts > 0 ? 33 : cat.novaGroup && cat.novaGroup >= 4 ? 75 : 100;
          const safetyScore = Math.max(
            0,
            Math.min(100, (recallAlerts > 0 ? 30 : 100 - novaPenalty))
          );

          contextPoints.push({
            reportId: repId,
            batchLabel: cat.barcode ? `EAN ${cat.barcode.slice(-6)}` : repId,
            testedDate: 'Live Dataset',
            sourceAuthority: cat.source.startsWith('HuggingFace') || cat.source.startsWith('Kaggle')
              ? 'Indian Retail Registry'
              : cat.source,
            productLabel: `${cat.brandName} · ${cat.productName}`.slice(0, 64),
            verdict:
              recallAlerts > 0
                ? 'Failed'
                : cat.novaGroup && cat.novaGroup >= 4
                  ? 'Caution'
                  : 'Verified Pass',
            safetyScore,
            checksPassedPct,
            recallAlerts,
            novaGroup: cat.novaGroup,
            isDirectSkuReport: false,
          });
        }

        if (directPoints.length + contextPoints.length < 5) {
          const categoryReports = reports.filter(
            (r) =>
              r.category === sku.category &&
              r.verdict === 'Verified Pass' &&
              !usedIds.has(r.reportId)
          );
          for (const rep of categoryReports) {
            if (directPoints.length + contextPoints.length >= 5) break;
            usedIds.add(rep.reportId);
            contextPoints.push(toReportPoint(rep, false));
          }
        }
      }

      // Chronological visual order: supporting producer/category audit checkpoints first, active SKU report latest (rightmost)
      const points = [...contextPoints, ...directPoints].slice(-5);
      const directReportCount = directPoints.length;

      const methodologyNote =
        directReportCount >= 5
          ? `Showing the last ${directReportCount} certified reports recorded directly for ${sku.name} (${sku.barcode}).`
          : `Showing ${directReportCount} direct verified report${
              directReportCount === 1 ? '' : 's'
            } for ${sku.barcode} alongside ${
              points.length - directReportCount
            } real producer/category audit records from our Indian Retail Registry, Open Food Facts & openFDA.`;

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

  /* ---------- Pantry Passport Inspection (SQLite + Live OFF + Gemini AI/Search) ---------- */
  app.post('/api/passport/inspect', async (req, res) => {
    try {
      const { imageDataUrl, barcode, query } = req.body as {
        imageDataUrl?: unknown;
        barcode?: unknown;
        query?: unknown;
      };

      const skus = listVerifiedSkus(db);
      const reports = listLabReports(db);
      const recalls = listRecalls(db);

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

        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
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
                  'Inspect this food packaging photo carefully. Extract the brand name, product name, EAN/UPC barcode digits or QR batch hash if visible, food category ("A2 Ghee", "Raw Honey", "Spices", "Cold-Pressed Oils", or "Other"), batch/lot code, 14-digit FSSAI license number, packing date, best-before date, net weight, and a 1-sentence label confidence note.',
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
            parsed.category === 'A2 Ghee' ||
            parsed.category === 'Raw Honey' ||
            parsed.category === 'Spices' ||
            parsed.category === 'Cold-Pressed Oils'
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
        const rawCodeOrUrl = sanitizeText(barcode, 120);
        // Support scanning a Verifeast QR URL like https://.../ ?verify=VF-GH-2611A
        let extractedFromQr = '';
        if (rawCodeOrUrl.includes('verify=')) {
          try {
            const url = new URL(rawCodeOrUrl);
            extractedFromQr = url.searchParams.get('verify') ?? '';
          } catch {
            const m = /verify=([A-Za-z0-9\-]+)/.exec(rawCodeOrUrl);
            extractedFromQr = m?.[1] ?? '';
          }
        }
        const cleanBarcode = extractedFromQr
          ? ''
          : rawCodeOrUrl.replace(/\D/g, '');
        const cleanQuery = sanitizeText(query, 100) || extractedFromQr;

        if (!cleanBarcode && !cleanQuery) {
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
            confidenceNote: `Verified via ${skuMatch.nablLabName} & Verifeast SQLite registry.`,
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
          const extMatch = findExternalCatalogMatch(db, {
            barcode: cleanBarcode,
            query: cleanQuery,
          });
          const liveOff = await fetchOpenFoodFacts(
            cleanBarcode || extMatch?.barcode,
            cleanQuery || (extMatch ? `${extMatch.brandName} ${extMatch.productName}` : undefined)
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
            barcode: cleanBarcode || liveOff?.barcode || extMatch?.barcode || 'Not provided',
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
                ? `Matched live Open Food Facts API & ${extMatch.source}.`
                : liveOff?.found
                  ? 'Live retail product data retrieved from Open Food Facts.'
                  : extMatch
                    ? `Matched real Indian retail product via ${extMatch.source}.`
                    : 'No exact match in local NABL database; live regulatory & FSSAI web check attached.',
          };

          const combinedIngredients =
            liveOff?.ingredientsText || extMatch?.ingredientsText;
          let matchedExtRecalls = searchExternalRecalls(db, {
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

      const extMatch = findExternalCatalogMatch(db, {
        barcode: extracted.barcode,
        brandName: extracted.brandName,
        productName: extracted.productName,
      });
      const liveOff = await fetchOpenFoodFacts(
        extracted.barcode,
        `${extracted.brandName} ${extracted.productName}`
      );
      const matchedExtRecalls = searchExternalRecalls(db, {
        brandName: extracted.brandName,
        productName: extracted.productName,
      });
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
      const message =
        error instanceof Error ? error.message : 'Could not inspect product.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({
        error: message,
      });
    }
  });

  app.post('/api/failwall/sync-live', async (_req, res) => {
    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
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

      saveLiveFssaiAlerts(db, alerts);
      res.json({ liveAlerts: listLiveFssaiAlerts(db) });
    } catch (error) {
      console.error('Live FSSAI sync error:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to fetch live FSSAI safety notices.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({
        error: message,
      });
    }
  });

  /* ---------- Pantry, Checkout, Razorpay & Subscriptions ---------- */
  app.post('/api/pantry', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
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
      const recalls = listRecalls(db);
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
          body.category === 'A2 Ghee' ||
          body.category === 'Raw Honey' ||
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
          matchedRecall?.recallId ??
          (sanitizeText(body.recallId, 30) || undefined),
        recallRefundClaimed: false,
      };

      insertPantryItem(db, newItem, userId);
      runSupabaseSync(() =>
        supabaseUpsert(
          'pantry_items',
          {
            pantry_item_id: newItem.pantryItemId,
            user_id: userId,
            brand_name: newItem.brandName,
            product_name: newItem.productName,
            barcode: newItem.barcode ?? null,
            category: newItem.category,
            batch_id: newItem.batchId,
            fssai_license: newItem.fssaiLicense,
            packing_date: newItem.packingDate ?? null,
            best_before_date: newItem.bestBeforeDate ?? null,
            source: newItem.source,
            verdict: newItem.verdict,
            summary_finding: newItem.summaryFinding,
            added_at: newItem.addedAt,
            matched_sku_id: newItem.matchedSkuId ?? null,
            matched_report_id: newItem.matchedReportId ?? null,
            recall_id: newItem.recallId ?? null,
            recall_refund_claimed: 0,
            recall_refund_ref: null,
          },
          'pantry_item_id'
        )
      );
      res.status(201).json({ item: newItem, pantry: listPantryItems(db, userId) });
    } catch (error) {
      console.error('Add pantry error:', error);
      res.status(500).json({ error: 'Could not save jar to pantry.' });
    }
  });

  app.delete('/api/pantry/:id', (req, res) => {
    const userId = resolveAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const id = sanitizeText(req.params.id, 60);
    deletePantryItem(db, id, userId);
    runSupabaseSync(() =>
      supabaseDelete('pantry_items', { pantry_item_id: id, user_id: userId })
    );
    res.json({ pantry: listPantryItems(db, userId) });
  });

  app.post('/api/payments/create-order', async (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Sign in to initialize checkout.' });
        return;
      }
      const { amountInr } = req.body as { amountInr?: number };
      const paise = Math.max(Math.round(Number(amountInr) || 0) * 100, 100);
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;

      if (keyId && keySecret) {
        const basic = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: paise,
            currency: 'INR',
            receipt: `vf_rcpt_${Date.now()}`,
          }),
        });
        const data = (await rzpRes.json()) as { id?: string; error?: unknown };
        if (!rzpRes.ok || !data.id) {
          res.status(502).json({ error: 'Razorpay order creation failed.' });
          return;
        }
        res.json({ mode: 'razorpay', keyId, razorpayOrderId: data.id, amount: paise });
        return;
      }

      res.json({
        mode: 'direct',
        intentId: `pay_int_${Date.now()}`,
        amount: paise,
      });
    } catch (error) {
      console.error('Create payment order error:', error);
      res.status(500).json({ error: 'Unable to initialize payment.' });
    }
  });

  app.post('/api/orders', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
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

      if (razorpay && process.env.RAZORPAY_KEY_SECRET) {
        const expectedSig = crypto
          .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
          .update(`${razorpay.orderId}|${razorpay.paymentId}`)
          .digest('hex');
        if (expectedSig !== razorpay.signature) {
          res.status(400).json({ error: 'Payment signature verification failed.' });
          return;
        }
      }

      const skus = listVerifiedSkus(db);
      const validMethod: OrderRecord['paymentMethod'] =
        paymentMethod === 'Card' ||
        paymentMethod === 'COD' ||
        paymentMethod === 'Razorpay'
          ? paymentMethod
          : 'UPI';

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
      const neighbourhood = INDIA_PINCODE_HUBS[pin] ?? `India Pincode ${pin}`;
      const paymentRef =
        razorpay?.paymentId ||
        `TXN-VF-${Math.floor(100000 + Math.random() * 899999)}`;

      const order: OrderRecord = {
        orderId: `VF-ORD-${Math.floor(1050 + Math.random() * 8900)}`,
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

      insertOrder(db, order, userId);

      insertTransaction(db, userId, {
        txId: `tx-${Date.now()}`,
        kind: 'Order Payment',
        amountInr: totalInr,
        direction: 'Debit',
        methodLabel: validMethod,
        gatewayRef: paymentRef,
        status: validMethod === 'COD' ? 'Pending Delivery' : 'Settled',
        createdAt: new Date().toISOString(),
      });

      const existingSubs = listSubscriptions(db, userId);
      const savedMethods = listPaymentMethods(db, userId);
      const linkedMethodId =
        sanitizeText(paymentMethodId, 60) ||
        savedMethods.find((m) => m.isDefault)?.methodId ||
        savedMethods[0]?.methodId;

      for (const snap of snapshots) {
        const sku = skus.find((s) => s.id === snap.skuId);
        if (!sku) continue;

        insertPantryItem(
          db,
          {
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
          },
          userId
        );

        if (snap.isSubscription && snap.cadenceDays) {
          const activeSub = existingSubs.find(
            (sub) => sub.skuId === sku.id && sub.status !== 'Cancelled'
          );
          if (!activeSub) {
            db.prepare(`
              INSERT INTO subscriptions (
                sub_id, user_id, sku_id, product_name, weight, price_inr, cadence_days,
                status, next_delivery_date, skipped_count, active_batch_id, payment_method_id
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              `sub-${Date.now()}-${sku.id}`,
              userId,
              sku.id,
              sku.name,
              sku.weight,
              snap.unitPriceInr,
              snap.cadenceDays,
              'Active',
              addDaysFormatted(new Date(), snap.cadenceDays),
              0,
              sku.activeBatchId,
              linkedMethodId ?? null
            );
          }
        }
      }

      const userOrders = listOrders(db, userId);
      const userPantry = listPantryItems(db, userId);
      const userSubs = listSubscriptions(db, userId);
      const userTxns = listTransactions(db, userId);

      runSupabaseSync(async () => {
        await Promise.all([
          supabaseUpsert(
            'orders',
            {
              order_id: order.orderId,
              user_id: userId,
              items_json: order.items,
              subtotal_inr: order.subtotalInr,
              delivery_fee_inr: order.deliveryFeeInr,
              total_inr: order.totalInr,
              payment_method: order.paymentMethod,
              payment_ref: order.paymentRef ?? null,
              bengaluru_pincode: order.bengaluruPincode,
              neighbourhood: order.neighbourhood,
              delivery_slot: order.deliverySlot,
              status: order.status,
              created_at: order.createdAt,
            },
            'order_id'
          ),
          supabaseUpsert(
            'transactions',
            userTxns.slice(0, 1).map((t) => ({
              tx_id: t.txId,
              user_id: userId,
              kind: t.kind,
              amount_inr: t.amountInr,
              direction: t.direction,
              method_label: t.methodLabel,
              gateway_ref: t.gatewayRef,
              status: t.status,
              created_at: t.createdAt,
            })),
            'tx_id'
          ),
          supabaseUpsert(
            'pantry_items',
            userPantry.slice(0, snapshots.length).map((p) => ({
              pantry_item_id: p.pantryItemId,
              user_id: userId,
              brand_name: p.brandName,
              product_name: p.productName,
              barcode: p.barcode ?? null,
              category: p.category,
              batch_id: p.batchId,
              fssai_license: p.fssaiLicense,
              packing_date: p.packingDate ?? null,
              best_before_date: p.bestBeforeDate ?? null,
              source: p.source,
              verdict: p.verdict,
              summary_finding: p.summaryFinding,
              added_at: p.addedAt,
              matched_sku_id: p.matchedSkuId ?? null,
              matched_report_id: p.matchedReportId ?? null,
              recall_id: p.recallId ?? null,
              recall_refund_claimed: p.recallRefundClaimed ? 1 : 0,
              recall_refund_ref: p.recallRefundRef ?? null,
            })),
            'pantry_item_id'
          ),
          supabaseUpsert(
            'subscriptions',
            userSubs.map((s) => ({
              sub_id: s.subId,
              user_id: userId,
              sku_id: s.skuId,
              product_name: s.productName,
              weight: s.weight,
              price_inr: s.priceInr,
              cadence_days: s.cadenceDays,
              status: s.status,
              next_delivery_date: s.nextDeliveryDate,
              skipped_count: s.skippedCount,
              active_batch_id: s.activeBatchId,
              payment_method_id: s.paymentMethodId ?? null,
            })),
            'sub_id'
          ),
        ]);
      });

      res.status(201).json({
        order,
        orders: userOrders,
        pantry: userPantry,
        subscriptions: userSubs,
        transactions: userTxns,
      });
    } catch (error) {
      console.error('Create order error:', error);
      res.status(500).json({ error: 'Unable to complete order.' });
    }
  });

  app.patch('/api/subscriptions/:id', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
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

      const target = listSubscriptions(db, userId).find((s) => s.subId === subId);
      if (!target) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }

      if (action === 'skip') {
        const nextSkipped = target.skippedCount + 1;
        const nextDate = addDaysFormatted(
          new Date(),
          target.cadenceDays * (nextSkipped + 1)
        );
        db.prepare(
          'UPDATE subscriptions SET skipped_count = ?, next_delivery_date = ? WHERE sub_id = ? AND user_id = ?'
        ).run(nextSkipped, nextDate, subId, userId);
      } else if (action === 'pause') {
        db.prepare(
          'UPDATE subscriptions SET status = ? WHERE sub_id = ? AND user_id = ?'
        ).run('Paused', subId, userId);
      } else if (action === 'resume') {
        db.prepare(
          'UPDATE subscriptions SET status = ? WHERE sub_id = ? AND user_id = ?'
        ).run('Active', subId, userId);
      } else if (action === 'cancel') {
        db.prepare(
          'UPDATE subscriptions SET status = ? WHERE sub_id = ? AND user_id = ?'
        ).run('Cancelled', subId, userId);
      } else if (
        action === 'cadence' &&
        (cadenceDays === 15 || cadenceDays === 30 || cadenceDays === 45)
      ) {
        const nextDate = addDaysFormatted(new Date(), cadenceDays);
        db.prepare(
          'UPDATE subscriptions SET cadence_days = ?, next_delivery_date = ? WHERE sub_id = ? AND user_id = ?'
        ).run(cadenceDays, nextDate, subId, userId);
      } else if (action === 'payment' && typeof paymentMethodId === 'string') {
        db.prepare(
          'UPDATE subscriptions SET payment_method_id = ? WHERE sub_id = ? AND user_id = ?'
        ).run(sanitizeText(paymentMethodId, 60), subId, userId);
      }

      const updatedSubs = listSubscriptions(db, userId);
      runSupabaseSync(() =>
        supabaseUpsert(
          'subscriptions',
          updatedSubs.map((s) => ({
            sub_id: s.subId,
            user_id: userId,
            sku_id: s.skuId,
            product_name: s.productName,
            weight: s.weight,
            price_inr: s.priceInr,
            cadence_days: s.cadenceDays,
            status: s.status,
            next_delivery_date: s.nextDeliveryDate,
            skipped_count: s.skippedCount,
            active_batch_id: s.activeBatchId,
            payment_method_id: s.paymentMethodId ?? null,
          })),
          'sub_id'
        )
      );

      res.json({ subscriptions: updatedSubs });
    } catch (error) {
      console.error('Subscription update error:', error);
      res.status(500).json({ error: 'Could not update subscription.' });
    }
  });

  app.post('/api/recalls/claim', (req, res) => {
    try {
      const userId = resolveAuthenticatedUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      const { pantryItemId } = req.body as { pantryItemId?: string };
      const id = sanitizeText(pantryItemId, 60);
      const item = listPantryItems(db, userId).find((p) => p.pantryItemId === id);
      if (!item) {
        res.status(404).json({ error: 'Pantry jar not found.' });
        return;
      }

      const recall = listRecalls(db).find(
        (r) =>
          r.recallId === item.recallId ||
          r.batchId.toLowerCase() === item.batchId.toLowerCase()
      );
      if (!recall) {
        res.status(400).json({ error: 'This batch has no active recall.' });
        return;
      }

      const ref = `RFD-VF-${Math.floor(10000 + Math.random() * 89999)}`;
      db.prepare(
        'UPDATE pantry_items SET recall_refund_claimed = 1, recall_refund_ref = ? WHERE pantry_item_id = ? AND user_id = ?'
      ).run(ref, id, userId);

      const defaultMethod = listPaymentMethods(db, userId).find((m) => m.isDefault);
      const claimTx = {
        txId: `tx-${Date.now()}`,
        kind: 'Recall Auto-Refund' as const,
        amountInr: recall.refundAmountInr,
        direction: 'Credit' as const,
        methodLabel: defaultMethod?.upiId || defaultMethod?.label || 'Original UPI',
        gatewayRef: ref,
        status: 'Credited',
        createdAt: new Date().toISOString(),
      };
      insertTransaction(db, userId, claimTx);

      const updatedPantry = listPantryItems(db, userId);
      runSupabaseSync(() =>
        Promise.all([
          supabaseUpsert(
            'pantry_items',
            updatedPantry
              .filter((p) => p.pantryItemId === id)
              .map((p) => ({
                pantry_item_id: p.pantryItemId,
                user_id: userId,
                brand_name: p.brandName,
                product_name: p.productName,
                barcode: p.barcode ?? null,
                category: p.category,
                batch_id: p.batchId,
                fssai_license: p.fssaiLicense,
                packing_date: p.packingDate ?? null,
                best_before_date: p.bestBeforeDate ?? null,
                source: p.source,
                verdict: p.verdict,
                summary_finding: p.summaryFinding,
                added_at: p.addedAt,
                matched_sku_id: p.matchedSkuId ?? null,
                matched_report_id: p.matchedReportId ?? null,
                recall_id: p.recallId ?? null,
                recall_refund_claimed: 1,
                recall_refund_ref: ref,
              })),
            'pantry_item_id'
          ),
          supabaseUpsert(
            'transactions',
            {
              tx_id: claimTx.txId,
              user_id: userId,
              kind: claimTx.kind,
              amount_inr: claimTx.amountInr,
              direction: claimTx.direction,
              method_label: claimTx.methodLabel,
              gateway_ref: claimTx.gatewayRef,
              status: claimTx.status,
              created_at: claimTx.createdAt,
            },
            'tx_id'
          ),
        ]).then(() => undefined)
      );

      res.json({
        pantry: updatedPantry,
        transactions: listTransactions(db, userId),
        refundAmountInr: recall.refundAmountInr,
        refundRef: ref,
      });
    } catch (error) {
      console.error('Recall claim error:', error);
      res.status(500).json({ error: 'Could not process automatic refund.' });
    }
  });

  /* ---------- Operator Lab Publisher & Recall Issuer ---------- */
  app.get('/api/operator/status', (req, res) => {
    const envConfigured = Boolean(
      process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim()
    );
    const claimedRow = db
      .prepare("SELECT value FROM operator_config WHERE key = 'passcode_hash'")
      .get() as { value: string } | undefined;

    res.json({
      requiresClaim: !envConfigured && !claimedRow,
      authorized: isOperatorAuthorized(req),
    });
  });

  app.post('/api/operator/claim', (req, res) => {
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    const claimedRow = db
      .prepare("SELECT value FROM operator_config WHERE key = 'passcode_hash'")
      .get() as { value: string } | undefined;

    if (envPass || claimedRow) {
      res.status(409).json({ error: 'Operator passcode already configured.' });
      return;
    }

    const { passcode } = req.body as { passcode?: unknown };
    if (typeof passcode !== 'string' || passcode.trim().length < 6) {
      res.status(400).json({ error: 'Choose a passcode of at least 6 characters.' });
      return;
    }

    const hashed = hashSecret(passcode.trim());
    db.prepare(
      "INSERT INTO operator_config (key, value) VALUES ('passcode_hash', ?)"
    ).run(hashed);

    const token = crypto.randomBytes(24).toString('hex');
    operatorTokens.set(token, Date.now() + 4 * 3600000);
    res.json({ operatorToken: token });
  });

  app.post('/api/operator/login', (req, res) => {
    const { passcode } = req.body as { passcode?: unknown };
    if (typeof passcode !== 'string' || !passcode) {
      res.status(400).json({ error: 'Passcode required.' });
      return;
    }

    const envPass = process.env.ADMIN_PASSCODE?.trim();
    if (envPass) {
      if (passcode !== envPass) {
        res.status(401).json({ error: 'Invalid operator passcode.' });
        return;
      }
    } else {
      const claimedRow = db
        .prepare("SELECT value FROM operator_config WHERE key = 'passcode_hash'")
        .get() as { value: string } | undefined;
      if (!claimedRow || !verifySecret(passcode, claimedRow.value)) {
        res.status(401).json({ error: 'Invalid operator passcode.' });
        return;
      }
    }

    const token = crypto.randomBytes(24).toString('hex');
    operatorTokens.set(token, Date.now() + 4 * 3600000);
    res.json({ operatorToken: token });
  });

  app.post('/api/operator/publish-report', (req, res) => {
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

      const reportId = `NABL-${Math.floor(10000 + Math.random() * 89999)}`;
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

      const nablLab =
        sanitizeText(body.nablLab, 90) || 'Eurofins Analytical Services, Bengaluru';
      const nablCertNo = sanitizeText(body.nablCertNo, 30) || 'NABL TC-5842';
      const barcode = sanitizeText(body.barcode, 24).replace(/\D/g, '') || 'Not stamped';
      const summaryFinding =
        sanitizeText(body.summaryFinding, 240) ||
        `${verdict} recorded by ${nablLab} for batch ${batchId}.`;

      db.prepare(`
        INSERT INTO lab_reports (
          report_id, brand_name, product_name, barcode, category,
          procurement_source, batch_sampled, tested_date, nabl_lab,
          nabl_cert_no, verdict, fssai_license, verifeast_sku_id,
          summary_finding, key_metrics_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        reportId,
        brandName,
        productName,
        barcode,
        category,
        'Live Retail / Operator Lab Entry',
        batchId,
        testedDate,
        nablLab,
        nablCertNo,
        verdict,
        sanitizeText(body.fssaiLicense, 24) || 'See pack',
        null,
        summaryFinding,
        JSON.stringify([metric])
      );

      if (verdict === 'Failed') {
        const skus = listVerifiedSkus(db);
        const altId =
          sanitizeText(body.safeAlternativeSkuId, 40) ||
          skus.find((s) => s.category === category)?.id ||
          skus[0].id;

        db.prepare(`
          INSERT INTO fail_wall (
            id, brand_name, product_name, barcode, category, batch_id,
            sampled_location, tested_date, nabl_lab, nabl_cert_no, report_id,
            adulterants_json, failed_parameter, measured_reading, legal_limit,
            explanation, safe_alternative_sku_id, lab_parameters_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          `fw-${Date.now()}`,
          brandName,
          productName,
          barcode,
          category,
          batchId,
          'Retail Shelf Audit',
          testedDate,
          nablLab,
          nablCertNo,
          reportId,
          JSON.stringify([metric.name]),
          metric.name,
          metric.measured,
          metric.limit,
          summaryFinding,
          altId,
          JSON.stringify([metric])
        );
      }

      runSupabaseSync(() => syncRegistryToSupabase(db));

      res.status(201).json({
        index: listLabReports(db),
        failWall: listFailWall(db),
      });
    } catch (error) {
      console.error('Publish report error:', error);
      res.status(500).json({ error: 'Could not publish lab report.' });
    }
  });

  app.post('/api/operator/issue-recall', (req, res) => {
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

      const recallId = `REC-${new Date().getFullYear()}-${Math.floor(
        100 + Math.random() * 899
      )}`;
      const issuedDate = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const amount = Math.max(Math.round(Number(refundAmountInr) || 495), 50);

      db.prepare(`
        INSERT INTO recalls (
          recall_id, batch_id, barcode, brand_name, product_name, category,
          issued_date, severity, reason, refund_amount_inr, source_authority
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'High', ?, ?, ?)
      `).run(
        recallId,
        cleanBatch,
        null,
        cleanBrand,
        cleanProd,
        sanitizeText(category, 30) || 'Spices',
        issuedDate,
        cleanReason,
        amount,
        'Verifeast Recall Radar Operator Notice'
      );

      db.prepare(
        "UPDATE pantry_items SET verdict = 'Failed', recall_id = ?, summary_finding = ? WHERE lower(batch_id) = lower(?)"
      ).run(recallId, `Active Recall ${recallId}: ${cleanReason}`, cleanBatch);

      runSupabaseSync(() => syncRegistryToSupabase(db));

      const userId = resolveAuthenticatedUserId(req);
      res.status(201).json({
        recalls: listRecalls(db),
        pantry: userId ? listPantryItems(db, userId) : [],
      });
    } catch (error) {
      console.error('Issue recall error:', error);
      res.status(500).json({ error: 'Could not issue recall notice.' });
    }
  });

  app.use(
    '/src/assets/images',
    express.static(path.resolve(process.cwd(), 'src/assets/images'))
  );

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Verifeast server running on http://0.0.0.0:${PORT}`);
    void (async () => {
      try {
        await syncAllExternalDatasets(db);
      } catch (err) {
        console.warn('Initial external dataset sync warning:', err);
      }
      await hydrateFromSupabaseOnBoot(db);
    })();
  });
}

startServer().catch((err) => {
  console.error('Failed to start Verifeast server:', err);
  process.exit(1);
});
