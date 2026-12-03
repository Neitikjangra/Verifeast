import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface ResolvedSupabaseCreds {
  url: string;
  serviceKey: string;
  anonKey?: string;
}

let cachedAdmin: { key: string; client: SupabaseClient } | null = null;
let cachedAuthClient: { key: string; client: SupabaseClient } | null = null;

export function resolveSupabaseCredentials(): ResolvedSupabaseCreds | null {
  const rawUrl = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!rawUrl || !serviceKey) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      console.warn('Supabase URL must use https://');
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      console.warn('Blocked private/loopback Supabase host.');
      return null;
    }
    return {
      url: parsed.origin,
      serviceKey,
      anonKey: anonKey || undefined,
    };
  } catch {
    console.warn('Invalid Supabase URL format.');
    return null;
  }
}

export function isSupabaseAdminConfigured(): boolean {
  return resolveSupabaseCredentials() !== null;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const creds = resolveSupabaseCredentials();
  if (!creds) return null;
  const cacheKey = `${creds.url}:${creds.serviceKey.slice(0, 12)}`;
  if (cachedAdmin && cachedAdmin.key === cacheKey) {
    return cachedAdmin.client;
  }
  const client = createClient(creds.url, creds.serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedAdmin = { key: cacheKey, client };
  return client;
}

/**
 * Returns a stateless Supabase client suitable for password sign-in / password-reset
 * operations (using anon key if provided, or service key strictly on the server).
 */
export function getSupabaseAuthClient(): SupabaseClient | null {
  const creds = resolveSupabaseCredentials();
  if (!creds) return null;
  const keyToUse = creds.anonKey || creds.serviceKey;
  const cacheKey = `${creds.url}:auth:${keyToUse.slice(0, 12)}`;
  if (cachedAuthClient && cachedAuthClient.key === cacheKey) {
    return cachedAuthClient.client;
  }
  const client = createClient(creds.url, keyToUse, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedAuthClient = { key: cacheKey, client };
  return client;
}

export function getStoragePublicUrl(bucket: string, objectPath: string): string | null {
  const creds = resolveSupabaseCredentials();
  if (!creds) return null;
  const cleanPath = objectPath.replace(/^\/+/, '');
  return `${creds.url}/storage/v1/object/public/${encodeURIComponent(bucket)}/${cleanPath}`;
}

export function isPostgrestSchemaMissing(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === 'PGRST205' || Boolean(err.message && err.message.includes('PGRST205'));
}
