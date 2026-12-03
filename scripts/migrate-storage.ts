import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {
  getStoragePublicUrl,
  getSupabaseAdmin,
} from '../server/supabaseClient.ts';

async function ensureBucket(name: string, isPublic: boolean) {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error('Supabase admin credentials missing.');

  const { data: buckets, error: listErr } = await sb.storage.listBuckets();
  if (listErr) throw new Error(`Failed listing buckets: ${listErr.message}`);

  if (!buckets?.some((b) => b.name === name)) {
    const { error } = await sb.storage.createBucket(name, { public: isPublic });
    if (error) throw new Error(`Failed creating bucket ${name}: ${error.message}`);
    console.log(`Created bucket: ${name} (public=${isPublic})`);
  } else {
    console.log(`Bucket exists: ${name}`);
  }
}

async function main() {
  const sb = getSupabaseAdmin();
  if (!sb) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before migrating storage.');
  }

  await ensureBucket('product-assets', true);
  await ensureBucket('pantry-scans', false);

  const imgDir = path.resolve(process.cwd(), 'src/assets/images');
  const files = fs
    .readdirSync(imgDir)
    .filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));

  let uploaded = 0;
  for (const file of files) {
    const fullPath = path.join(imgDir, file);
    const bytes = fs.readFileSync(fullPath);
    const contentType = file.endsWith('.png')
      ? 'image/png'
      : file.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';

    const { error } = await sb.storage.from('product-assets').upload(file, bytes, {
      contentType,
      upsert: true,
    });
    if (error) {
      throw new Error(`Upload failed for ${file}: ${error.message}`);
    }
    uploaded++;
  }
  console.log(`Uploaded ${uploaded}/${files.length} images to product-assets.`);

  // Update verified_skus.image_url in Supabase PostgreSQL to point to Supabase Storage public URLs
  // Read the live catalogue from Supabase (never from hard-coded data).
  const { data: skuRows, error: skuErr } = await sb
    .from('verified_skus')
    .select('id, image_url');
  if (skuErr) throw new Error(`Failed reading verified_skus: ${skuErr.message}`);
  for (const sku of skuRows ?? []) {
    const imageUrl = String(sku.image_url || '');
    // Only rewrite rows that still point at a bundled local asset.
    if (!imageUrl.startsWith('/src/assets/images/')) continue;
    const filename = path.basename(imageUrl);
    const publicUrl = getStoragePublicUrl('product-assets', filename);
    if (!publicUrl) continue;
    const { error } = await sb
      .from('verified_skus')
      .update({ image_url: publicUrl })
      .eq('id', sku.id);
    if (error) {
      console.warn(`Could not update image_url for ${sku.id}: ${error.message}`);
    }
  }
  console.log('Updated verified_skus.image_url records with Supabase Storage URLs.');
}

main().catch((err) => {
  console.error('Storage migration failed:', err);
  process.exit(1);
});
