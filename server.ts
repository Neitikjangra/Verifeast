import 'dotenv/config';
import { createVerifeastApp } from './server/app.ts';
import { getDb } from './server/db.ts';
import {
  syncAllExternalDatasets,
  syncAllExternalDatasetsToSupabase,
} from './server/liveDatasets.ts';
import { isSupabaseAdminConfigured } from './server/supabaseClient.ts';

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const app = await createVerifeastApp({
    withVite: !isProd,
    serveStatic: isProd,
  });

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Verifeast server running on http://0.0.0.0:${PORT}`);
    void (async () => {
      try {
        if (isSupabaseAdminConfigured()) {
          await syncAllExternalDatasetsToSupabase();
        } else {
          const db = getDb();
          await syncAllExternalDatasets(db);
        }
      } catch (err) {
        console.warn('Initial dataset sync warning:', err);
      }
    })();
  });
}

startServer().catch((err) => {
  console.error('Failed to start Verifeast server:', err);
  process.exit(1);
});
