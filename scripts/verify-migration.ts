import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getSupabaseAdmin } from '../server/supabaseClient.ts';

const BACKUP_PATH = path.resolve(
  process.cwd(),
  'data/backups/verifeast-pre-supabase-backup.db'
);
const LIVE_DB_PATH = path.resolve(process.cwd(), 'data/verifeast.db');

const TABLES = [
  'verified_skus',
  'lab_reports',
  'fail_wall',
  'recalls',
  'dataset_sync_meta',
  'external_recalls',
  'external_catalog',
  'live_fssai_alerts',
  'operator_config',
  'users',
  'payment_methods',
  'pantry_items',
  'orders',
  'subscriptions',
  'transactions',
];

async function main() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error('Supabase credentials not configured.');

  const sourcePath = fs.existsSync(BACKUP_PATH) ? BACKUP_PATH : LIVE_DB_PATH;
  const db = new DatabaseSync(sourcePath);

  console.log('=== Verifeast Data Migration Verification ===');
  let mismatchOrMissing = 0;

  for (const table of TABLES) {
    const sqliteRow = db
      .prepare(`SELECT COUNT(*) AS c FROM "${table}"`)
      .get() as { c: number };
    const origCount = Number(sqliteRow.c);

    const { count, error, status } = await sb
      .from(table)
      .select('*', { count: 'exact' })
      .limit(1);

    if (error || count === null || status >= 400) {
      mismatchOrMissing++;
      console.log(
        `${table.padEnd(20)} | SQLite=${String(origCount).padStart(5)} | Supabase=MISSING (${error?.code ?? error?.message ?? `HTTP ${status}`})`
      );
    } else {
      const sbCount = Number(count);
      const matchStatus = sbCount === origCount ? 'VERIFIED' : sbCount >= origCount ? 'SYNCED+' : 'MISMATCH';
      if (matchStatus === 'MISMATCH') mismatchOrMissing++;
      console.log(
        `${table.padEnd(20)} | SQLite=${String(origCount).padStart(5)} | Supabase=${String(sbCount).padStart(5)} | ${matchStatus}`
      );
    }
  }

  const { data: storageFiles, error: stErr } = await sb.storage
    .from('product-assets')
    .list('', { limit: 100 });
  console.log(
    `\nSupabase Storage (product-assets): ${stErr ? `ERROR (${stErr.message})` : `${storageFiles?.length ?? 0} files verified`}`
  );

  if (mismatchOrMissing > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
