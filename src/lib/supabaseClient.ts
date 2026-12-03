import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

function resolvePublicSupabaseConfig(): { url: string; anonKey: string } | null {
  const url =
    import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
    import.meta.env.VITE_SUPABASE_URL;
  const anonKey =
    import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!url || !anonKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    return { url: parsed.origin, anonKey: String(anonKey).trim() };
  } catch {
    return null;
  }
}

export function getBrowserSupabase(): SupabaseClient | null {
  if (browserClient) return browserClient;
  const cfg = resolvePublicSupabaseConfig();
  if (!cfg) return null;
  browserClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return browserClient;
}

export function isBrowserSupabaseConfigured(): boolean {
  return resolvePublicSupabaseConfig() !== null;
}
