import { inflateRawSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ExternalCatalogRecord,
  ExternalRecallRecord,
} from '../src/types/verifeast.ts';
import {
  listDatasetSyncStatus,
  upsertDatasetSyncMeta,
  upsertExternalCatalogBatch,
  upsertExternalRecallsBatch,
} from './db.ts';
import { getSupabaseAdmin, isPostgrestSchemaMissing } from './supabaseClient.ts';

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function extractFilesFromZip(
  buf: Buffer
): Array<{ name: string; text: string }> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return [];

  const cdOffset = buf.readUInt32LE(eocd + 16);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  const entries: Array<{ name: string; text: string }> = [];
  let ptr = cdOffset;

  for (let e = 0; e < totalEntries; e++) {
    if (ptr + 46 > buf.length) break;
    const compMethod = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const lfhOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);

    const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);

    const raw =
      compMethod === 0
        ? compressed
        : compMethod === 8
          ? inflateRawSync(compressed)
          : null;
    if (raw) {
      entries.push({ name, text: raw.toString('utf8').replace(/^\uFEFF/, '') });
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function mapCategoryFromText(text: string): string {
  const lower = text.toLowerCase();
  if (
    /turmeric|haldi|chilli|chili|mirch|pepper|saffron|kesar|spice|masala|cumin|jeera|coriander|cardamom|cinnamon/.test(
      lower
    )
  ) {
    return 'Spices';
  }
  if (
    /oil|mustard|groundnut|sesame|gingelly|coconut oil|olive oil|sunflower/.test(
      lower
    )
  ) {
    return 'Cold-Pressed Oils';
  }
  if (/jaggery|ragi|millet|paneer|curd|milk|flour|atta|dal|rice/.test(lower)) {
    return 'Dairy & Pantry';
  }
  return 'Packaged Pantry';
}

function containsGheeOrHoney(text: string): boolean {
  return /\b(ghee|honey)\b/i.test(text);
}

export async function fetchHuggingFacePackSenseIndiaRows(): Promise<
  ExternalCatalogRecord[]
> {
  const url =
    'https://huggingface.co/datasets/PackSense/packsense-india/resolve/main/india_products.csv';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'VerifeastFoodSafety/1.0' },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    throw new Error(`Hugging Face dataset HTTP ${res.status}`);
  }
  const csv = await res.text();
  const lines = csv.split(/\r?\n/);
  if (lines.length < 2) return [];

  const hdr = parseCsvLine(lines[0]);
  const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));

  const prioritized: ExternalCatalogRecord[] = [];
  const general: ExternalCatalogRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const barcode = (cols[idx.code] ?? '').replace(/\D/g, '');
    const productName = (cols[idx.product_name] ?? '').trim();
    const brandName = (cols[idx.brands] ?? '').trim();
    const cats = (cols[idx.categories_tags] ?? '').trim();
    if (!barcode || !productName || !brandName) continue;
    if (containsGheeOrHoney(`${productName} ${cats}`)) continue;

    const qtyAmt = (cols[idx.quantity_amount] ?? '').trim();
    const qtyUnit = (cols[idx.quantity_unit] ?? '').trim();
    const nutriRaw = (cols[idx.nutriscore_grade] ?? '').trim();
    const nutriScore =
      nutriRaw && nutriRaw !== 'unknown' && nutriRaw !== 'not-applicable'
        ? nutriRaw.toUpperCase()
        : undefined;
    const novaRaw = Number(cols[idx.nova_group]);
    const novaGroup =
      Number.isFinite(novaRaw) && novaRaw >= 1 && novaRaw <= 4
        ? novaRaw
        : undefined;
    const mappedCat = mapCategoryFromText(`${productName} ${cats}`);

    const rec: ExternalCatalogRecord = {
      id: `hf-ps-${barcode}`,
      source: 'HuggingFace:PackSense-India',
      barcode,
      productName: productName.slice(0, 120),
      brandName: brandName.slice(0, 90),
      category: mappedCat,
      subCategory: cats.split('|').slice(-1)[0]?.replace(/^en:/, '').replace(/-/g, ' '),
      quantity: qtyAmt ? `${qtyAmt} ${qtyUnit}`.trim() : undefined,
      nutriScore,
      novaGroup,
      sourceUrl: `https://world.openfoodfacts.org/product/${barcode}`,
    };

    if (
      barcode.startsWith('890') &&
      (mappedCat === 'Spices' ||
        mappedCat === 'Cold-Pressed Oils' ||
        mappedCat === 'Dairy & Pantry')
    ) {
      prioritized.push(rec);
    } else if (barcode.startsWith('890') && general.length < 3000) {
      general.push(rec);
    }
  }

  return [...prioritized.slice(0, 2500), ...general].slice(0, 5000);
}

export async function syncHuggingFacePackSenseIndia(
  db: DatabaseSync
): Promise<number> {
  const finalRows = await fetchHuggingFacePackSenseIndiaRows();
  if (finalRows.length > 0) {
    upsertExternalCatalogBatch(db, finalRows);
    upsertDatasetSyncMeta(db, {
      datasetKey: 'hf-packsense-india',
      label: 'PackSense India Retail Barcode Catalogue',
      sourcePlatform: 'Hugging Face',
      recordCount: finalRows.length,
      lastSyncedAt: new Date().toISOString(),
      sourceUrl: 'https://huggingface.co/datasets/PackSense/packsense-india',
    });
  }
  return finalRows.length;
}

export async function fetchKaggleIndianDatasetsRows(): Promise<{
  bigBasketRows: ExternalCatalogRecord[];
  packagedFoodsRows: ExternalCatalogRecord[];
}> {
  const bigBasketRows: ExternalCatalogRecord[] = [];
  try {
    const bbRes = await fetch(
      'https://www.kaggle.com/api/v1/datasets/download/chinmayshanbhag/big-basket-products',
      { signal: AbortSignal.timeout(25000) }
    );
    if (bbRes.ok) {
      const files = extractFilesFromZip(Buffer.from(await bbRes.arrayBuffer()));
      const csvFile = files.find((f) => f.name.endsWith('.csv')) ?? files[0];
      if (csvFile) {
        const lines = csvFile.text.split(/\r?\n/);
        const hdr = parseCsvLine(lines[0] ?? '');
        const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));
        for (let i = 1; i < lines.length && bigBasketRows.length < 2500; i++) {
          if (!lines[i]) continue;
          const cols = parseCsvLine(lines[i]);
          const productName = (cols[idx.ProductName] ?? '').trim();
          const brandName = (cols[idx.Brand] ?? '').trim();
          const catRaw = (cols[idx.Category] ?? '').trim();
          const subRaw = (cols[idx.SubCategory] ?? '').trim();
          if (!productName || !brandName) continue;
          if (containsGheeOrHoney(`${productName} ${subRaw}`)) continue;

          const mappedCat = mapCategoryFromText(
            `${productName} ${catRaw} ${subRaw}`
          );
          if (
            mappedCat === 'Packaged Pantry' &&
            !/Foodgrains|Oil|Masala|Dairy|Bakery/i.test(catRaw)
          ) {
            continue;
          }
          const price = Number(cols[idx.DiscountPrice] || cols[idx.Price]);
          bigBasketRows.push({
            id: `kg-bb-${i}`,
            source: 'Kaggle:BigBasket-Products',
            productName: productName.slice(0, 120),
            brandName: brandName.slice(0, 80),
            category: mappedCat,
            subCategory: subRaw || catRaw,
            quantity: (cols[idx.Quantity] ?? '').trim() || undefined,
            priceInr: Number.isFinite(price) && price > 0 ? price : undefined,
            sourceUrl: (cols[idx.Absolute_Url] ?? '').trim() || undefined,
          });
        }
      }
    }
  } catch (err) {
    console.warn('Kaggle BigBasket sync warning:', err);
  }

  const packagedFoodsRows: ExternalCatalogRecord[] = [];
  try {
    const nfRes = await fetch(
      'https://www.kaggle.com/api/v1/datasets/download/lalit7881/indian-packaged-foods-nutritional-dataset-2026',
      { signal: AbortSignal.timeout(25000) }
    );
    if (nfRes.ok) {
      const files = extractFilesFromZip(Buffer.from(await nfRes.arrayBuffer()));
      const csvFile = files.find((f) => f.name.endsWith('.csv')) ?? files[0];
      if (csvFile) {
        const lines = csvFile.text.split(/\r?\n/);
        const hdr = parseCsvLine(lines[0] ?? '');
        const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));
        for (let i = 1; i < lines.length; i++) {
          if (!lines[i]) continue;
          const cols = parseCsvLine(lines[i]);
          const productName = (cols[idx['Item name']] ?? '').trim();
          const brandName = (cols[idx.Brand_Name] ?? '').trim();
          const catRaw = (cols[idx.Category] ?? '').trim();
          const subRaw = (cols[idx.Sub_Category] ?? '').trim();
          const ingredients = (cols[idx.Ingredients] ?? '').trim();
          if (!productName || !brandName) continue;
          if (containsGheeOrHoney(`${productName} ${catRaw} ${ingredients}`)) {
            continue;
          }
          const price = Number(cols[idx.Price_INR]);
          const serving = (cols[idx.Serving_Size_g] ?? '').trim();
          packagedFoodsRows.push({
            id: `kg-nf-${i}`,
            source: 'Kaggle:Indian-Packaged-Foods-2026',
            productName: productName.slice(0, 120),
            brandName: brandName.slice(0, 80),
            category: mapCategoryFromText(`${productName} ${catRaw} ${subRaw}`),
            subCategory: subRaw || catRaw,
            quantity: serving ? `Per ${serving}g serving` : undefined,
            priceInr: Number.isFinite(price) && price > 0 ? price : undefined,
            ingredientsText: ingredients.slice(0, 480) || undefined,
            sourceUrl:
              'https://www.kaggle.com/datasets/lalit7881/indian-packaged-foods-nutritional-dataset-2026',
          });
        }
      }
    }
  } catch (err) {
    console.warn('Kaggle Packaged Foods 2026 sync warning:', err);
  }

  return { bigBasketRows, packagedFoodsRows };
}

export async function syncKaggleIndianDatasets(
  db: DatabaseSync
): Promise<{ bigBasketCount: number; packagedFoodsCount: number }> {
  const { bigBasketRows, packagedFoodsRows } =
    await fetchKaggleIndianDatasetsRows();

  if (bigBasketRows.length > 0) {
    upsertExternalCatalogBatch(db, bigBasketRows);
    upsertDatasetSyncMeta(db, {
      datasetKey: 'kaggle-bigbasket-products',
      label: 'Indian Retail Grocery Catalogue (BigBasket)',
      sourcePlatform: 'Kaggle',
      recordCount: bigBasketRows.length,
      lastSyncedAt: new Date().toISOString(),
      sourceUrl:
        'https://www.kaggle.com/datasets/chinmayshanbhag/big-basket-products',
    });
  }

  if (packagedFoodsRows.length > 0) {
    upsertExternalCatalogBatch(db, packagedFoodsRows);
    upsertDatasetSyncMeta(db, {
      datasetKey: 'kaggle-indian-packaged-2026',
      label: 'Indian Packaged Foods & Ingredients (2026)',
      sourcePlatform: 'Kaggle',
      recordCount: packagedFoodsRows.length,
      lastSyncedAt: new Date().toISOString(),
      sourceUrl:
        'https://www.kaggle.com/datasets/lalit7881/indian-packaged-foods-nutritional-dataset-2026',
    });
  }

  return {
    bigBasketCount: bigBasketRows.length,
    packagedFoodsCount: packagedFoodsRows.length,
  };
}

function formatFdaDate(raw: string): string {
  if (/^\d{8}$/.test(raw)) {
    const y = raw.slice(0, 4);
    const m = Number(raw.slice(4, 6)) - 1;
    const d = Number(raw.slice(6, 8));
    const dt = new Date(Date.UTC(Number(y), m, d));
    return dt.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return raw;
}

export async function fetchOpenFdaFoodRecallsRows(): Promise<
  ExternalRecallRecord[]
> {
  const endpoints = [
    'https://api.fda.gov/food/enforcement.json?search=product_description:(turmeric+OR+cinnamon+OR+chili+OR+chilli+OR+pepper+OR+cumin+OR+spice)+AND+reason_for_recall:(lead+OR+salmonella+OR+dye+OR+aflatoxin+OR+undeclared)&sort=report_date:desc&limit=10',
    'https://api.fda.gov/food/enforcement.json?search=product_description:(mustard+OR+sesame+OR+groundnut+OR+coconut+OR+oil)+AND+reason_for_recall:(erucic+OR+salmonella+OR+lead+OR+aflatoxin+OR+undeclared+OR+adulterated)&sort=report_date:desc&limit=10',
  ];

  const collected = new Map<string, ExternalRecallRecord>();
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'VerifeastFoodSafety/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        results?: Array<Record<string, unknown>>;
      };
      for (const item of json.results ?? []) {
        const recallNumber =
          String(item.recall_number || '').trim() ||
          String(item.event_id || '').trim();
        if (!recallNumber) continue;
        const productDesc = String(item.product_description || '').trim();
        if (!productDesc || containsGheeOrHoney(productDesc)) continue;

        const mappedCat = mapCategoryFromText(productDesc);
        collected.set(recallNumber, {
          recallNumber,
          source: 'openFDA:FoodEnforcement',
          recallingFirm: String(item.recalling_firm || 'Unspecified Firm').slice(
            0,
            100
          ),
          productDescription: productDesc.slice(0, 260),
          reasonForRecall: String(item.reason_for_recall || '').slice(0, 280),
          classification: String(item.classification || 'Class II'),
          status: String(item.status || 'Ongoing'),
          reportDate: formatFdaDate(String(item.report_date || '')),
          codeInfo: item.code_info
            ? String(item.code_info).slice(0, 140)
            : undefined,
          distributionPattern: item.distribution_pattern
            ? String(item.distribution_pattern).slice(0, 120)
            : undefined,
          category: mappedCat,
          sourceUrl: `https://api.fda.gov/food/enforcement.json?search=recall_number.exact:%22${encodeURIComponent(
            recallNumber
          )}%22`,
        });
      }
    } catch (err) {
      console.warn('openFDA recall fetch warning:', err);
    }
  }

  return Array.from(collected.values());
}

export async function syncOpenFdaFoodRecalls(
  db: DatabaseSync
): Promise<number> {
  const rows = await fetchOpenFdaFoodRecallsRows();
  if (rows.length > 0) {
    upsertExternalRecallsBatch(db, rows);
    upsertDatasetSyncMeta(db, {
      datasetKey: 'openfda-food-enforcement',
      label: 'openFDA Official Food Enforcement Recalls',
      sourcePlatform: 'openFDA',
      recordCount: rows.length,
      lastSyncedAt: new Date().toISOString(),
      sourceUrl: 'https://open.fda.gov/apis/food/enforcement/',
    });
  }
  return rows.length;
}

export async function fetchLiveFdaRecallsByKeyword(
  brandOrQuery: string,
  productName?: string
): Promise<ExternalRecallRecord[]> {
  const generic = new Set([
    'powder', 'pure', 'india', 'food', 'pack', 'chilli', 'chili', 'turmeric',
    'pepper', 'mustard', 'sesame', 'coconut', 'groundnut', 'oil', 'oils',
    'spice', 'spices', 'masala', 'organic', 'natural', 'brand', 'retail', 'unknown',
  ]);
  const cleanBrand = brandOrQuery.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  const brandWords = cleanBrand
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !generic.has(w.toLowerCase()));

  const cleanProd = (productName ?? '').replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  const prodWords = cleanProd
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !generic.has(w.toLowerCase()));

  const words = Array.from(new Set([...brandWords, ...prodWords])).slice(0, 2);
  if (words.length === 0) return [];

  try {
    const q = words.map((w) => `product_description:${encodeURIComponent(w)}`).join('+AND+');
    const res = await fetch(
      `https://api.fda.gov/food/enforcement.json?search=${q}&sort=report_date:desc&limit=4`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<Record<string, unknown>>;
    };
    return (json.results ?? [])
      .filter((item) => !containsGheeOrHoney(String(item.product_description || '')))
      .map((item) => {
        const recallNumber =
          String(item.recall_number || '').trim() ||
          String(item.event_id || '').trim() ||
          `FDA-${Date.now()}`;
        const desc = String(item.product_description || '');
        return {
          recallNumber,
          source: 'openFDA:FoodEnforcement' as const,
          recallingFirm: String(item.recalling_firm || 'Unspecified Firm').slice(0, 100),
          productDescription: desc.slice(0, 240),
          reasonForRecall: String(item.reason_for_recall || '').slice(0, 240),
          classification: String(item.classification || 'Class II'),
          status: String(item.status || 'Ongoing'),
          reportDate: formatFdaDate(String(item.report_date || '')),
          codeInfo: item.code_info ? String(item.code_info).slice(0, 120) : undefined,
          category: mapCategoryFromText(desc),
          sourceUrl: `https://api.fda.gov/food/enforcement.json?search=recall_number:${encodeURIComponent(
            recallNumber
          )}`,
        };
      });
  } catch {
    return [];
  }
}

async function upsertCatalogChunkedToSupabase(
  rows: ExternalCatalogRecord[]
): Promise<{ ok: boolean; missingTable: boolean }> {
  const sb = getSupabaseAdmin();
  if (!sb || rows.length === 0) return { ok: true, missingTable: false };

  const syncedAtMs = Date.now();
  const mapped = rows.map((r) => ({
    id: r.id,
    source: r.source,
    barcode: r.barcode ?? null,
    product_name: r.productName,
    brand_name: r.brandName,
    category: r.category,
    sub_category: r.subCategory ?? null,
    quantity: r.quantity ?? null,
    price_inr: r.priceInr ?? null,
    ingredients_text: r.ingredientsText ?? null,
    nutri_score: r.nutriScore ?? null,
    nova_group: r.novaGroup ?? null,
    source_url: r.sourceUrl ?? null,
    synced_at: syncedAtMs,
  }));

  for (let i = 0; i < mapped.length; i += 500) {
    const { error } = await sb
      .from('external_catalog')
      .upsert(mapped.slice(i, i + 500), { onConflict: 'id' });
    if (error) {
      if (isPostgrestSchemaMissing(error)) {
        return { ok: false, missingTable: true };
      }
      throw new Error(`Supabase external_catalog upsert failed: ${error.message}`);
    }
  }
  return { ok: true, missingTable: false };
}

let supabaseSyncInFlight: Promise<void> | null = null;

/**
 * Syncs openFDA, Hugging Face PackSense India, and Kaggle datasets directly
 * into Supabase PostgreSQL without opening or writing to local SQLite.
 */
export async function syncAllExternalDatasetsToSupabase(options?: {
  force?: boolean;
}): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) return;
  if (supabaseSyncInFlight) return supabaseSyncInFlight;

  const { data: existingMeta, error: metaErr } = await sb
    .from('dataset_sync_meta')
    .select('dataset_key, last_synced_at');
  if (metaErr && !isPostgrestSchemaMissing(metaErr)) {
    throw new Error(`Supabase dataset_sync_meta read error: ${metaErr.message}`);
  }

  const sixHoursAgo = Date.now() - 6 * 3600 * 1000;
  const freshEnough =
    !options?.force &&
    Array.isArray(existingMeta) &&
    existingMeta.length >= 3 &&
    existingMeta.every((s) => Date.parse(String(s.last_synced_at)) > sixHoursAgo);

  if (freshEnough) return;

  supabaseSyncInFlight = (async () => {
    try {
      const [hfResult, kaggleResult, fdaResult] = await Promise.allSettled([
        fetchHuggingFacePackSenseIndiaRows(),
        fetchKaggleIndianDatasetsRows(),
        fetchOpenFdaFoodRecallsRows(),
      ]);

      const nowIso = new Date().toISOString();
      const metaRows: Array<Record<string, unknown>> = [];
      let catalogMissingTable = false;

      if (hfResult.status === 'fulfilled' && hfResult.value.length > 0) {
        const res = await upsertCatalogChunkedToSupabase(hfResult.value);
        if (res.missingTable) catalogMissingTable = true;
        metaRows.push({
          dataset_key: 'hf-packsense-india',
          label: 'PackSense India Retail Barcode Catalogue',
          source_platform: 'Hugging Face',
          record_count: hfResult.value.length,
          last_synced_at: nowIso,
          source_url: 'https://huggingface.co/datasets/PackSense/packsense-india',
        });
      }

      if (kaggleResult.status === 'fulfilled') {
        const { bigBasketRows, packagedFoodsRows } = kaggleResult.value;
        if (bigBasketRows.length > 0 && !catalogMissingTable) {
          const res = await upsertCatalogChunkedToSupabase(bigBasketRows);
          if (res.missingTable) catalogMissingTable = true;
        }
        if (bigBasketRows.length > 0) {
          metaRows.push({
            dataset_key: 'kaggle-bigbasket-products',
            label: 'Indian Retail Grocery Catalogue (BigBasket)',
            source_platform: 'Kaggle',
            record_count: bigBasketRows.length,
            last_synced_at: nowIso,
            source_url:
              'https://www.kaggle.com/datasets/chinmayshanbhag/big-basket-products',
          });
        }
        if (packagedFoodsRows.length > 0 && !catalogMissingTable) {
          const res = await upsertCatalogChunkedToSupabase(packagedFoodsRows);
          if (res.missingTable) catalogMissingTable = true;
        }
        if (packagedFoodsRows.length > 0) {
          metaRows.push({
            dataset_key: 'kaggle-indian-packaged-2026',
            label: 'Indian Packaged Foods & Ingredients (2026)',
            source_platform: 'Kaggle',
            record_count: packagedFoodsRows.length,
            last_synced_at: nowIso,
            source_url:
              'https://www.kaggle.com/datasets/lalit7881/indian-packaged-foods-nutritional-dataset-2026',
          });
        }
      }

      if (fdaResult.status === 'fulfilled' && fdaResult.value.length > 0) {
        const syncedAtMs = Date.now();
        const { error: fdaErr } = await sb.from('external_recalls').upsert(
          fdaResult.value.map((r) => ({
            recall_number: r.recallNumber,
            source: r.source,
            recalling_firm: r.recallingFirm,
            product_description: r.productDescription,
            reason_for_recall: r.reasonForRecall,
            classification: r.classification,
            status: r.status,
            report_date: r.reportDate,
            code_info: r.codeInfo ?? null,
            distribution_pattern: r.distributionPattern ?? null,
            category: r.category,
            source_url: r.sourceUrl,
            synced_at: syncedAtMs,
          })),
          { onConflict: 'recall_number' }
        );
        if (fdaErr) {
          throw new Error(`Supabase external_recalls upsert failed: ${fdaErr.message}`);
        }
        metaRows.push({
          dataset_key: 'openfda-food-enforcement',
          label: 'openFDA Official Food Enforcement Recalls',
          source_platform: 'openFDA',
          record_count: fdaResult.value.length,
          last_synced_at: nowIso,
          source_url: 'https://open.fda.gov/apis/food/enforcement/',
        });
      }

      if (metaRows.length > 0) {
        const { error: upErr } = await sb
          .from('dataset_sync_meta')
          .upsert(metaRows, { onConflict: 'dataset_key' });
        if (upErr) {
          throw new Error(`Supabase dataset_sync_meta upsert failed: ${upErr.message}`);
        }
      }

      if (catalogMissingTable) {
        console.warn(
          'Supabase external_catalog table not found yet (PGRST205). Run updated supabase/schema.sql in Supabase SQL Editor.'
        );
      }
    } finally {
      supabaseSyncInFlight = null;
    }
  })();

  return supabaseSyncInFlight;
}

let syncInFlight: Promise<void> | null = null;

export async function syncAllExternalDatasets(
  db: DatabaseSync,
  options?: { force?: boolean }
): Promise<void> {
  if (syncInFlight) return syncInFlight;

  const existing = listDatasetSyncStatus(db);
  const sixHoursAgo = Date.now() - 6 * 3600 * 1000;
  const freshEnough =
    !options?.force &&
    existing.length >= 3 &&
    existing.every((s) => Date.parse(s.lastSyncedAt) > sixHoursAgo);

  if (freshEnough) return;

  syncInFlight = (async () => {
    try {
      await Promise.allSettled([
        syncHuggingFacePackSenseIndia(db),
        syncKaggleIndianDatasets(db),
        syncOpenFdaFoodRecalls(db),
      ]);
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}
