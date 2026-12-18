import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedSignature = '';

const SUPABASE_FETCH_TIMEOUT_MS = 3500;
const SUPABASE_PROBE_TIMEOUT_MS = 2500;
const SUPABASE_HEALTHY_CACHE_MS = 60_000;
const SUPABASE_UNREACHABLE_COOLDOWN_MS = 120_000;
let supabaseUnreachableUntil = 0;
let supabaseLastHealthyAt = 0;
let inflightReachabilityProbe: Promise<boolean> | null = null;

function readEnv(name: string): string {
  return (process.env[name] ?? '').trim();
}

export function isSupabaseNetworkError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? '')}`
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : String(err ?? '');
  return /fetch failed|network|econnrefused|enotfound|etimedout|eai_again|econnreset|socket|aborterror|timeouterror|und_err|timed out|unreachable/i.test(
    message
  );
}

export function isSupabaseTemporarilyUnavailable(now = Date.now()): boolean {
  return supabaseUnreachableUntil > now;
}

export function markSupabaseUnreachable(
  cooldownMs = SUPABASE_UNREACHABLE_COOLDOWN_MS,
  now = Date.now()
): void {
  supabaseUnreachableUntil = Math.max(supabaseUnreachableUntil, now + cooldownMs);
}

export function resetSupabaseAvailabilityForTests(): void {
  supabaseUnreachableUntil = 0;
  supabaseLastHealthyAt = 0;
  inflightReachabilityProbe = null;
  cachedAdminClient = null;
  cachedSignature = '';
}

export async function probeSupabaseReachability(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  if (isSupabaseTemporarilyUnavailable()) return false;
  if (supabaseLastHealthyAt > 0 && Date.now() - supabaseLastHealthyAt < SUPABASE_HEALTHY_CACHE_MS) {
    return true;
  }
  if (inflightReachabilityProbe) {
    return inflightReachabilityProbe;
  }

  inflightReachabilityProbe = (async () => {
    const url = getSupabaseUrl().replace(/\/+$/, '');
    const key = getSupabaseAnonKey() || getSupabaseServiceRoleKey();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SUPABASE_PROBE_TIMEOUT_MS);
    try {
      await fetch(`${url}/rest/v1/`, {
        method: 'HEAD',
        headers: key ? { apikey: key } : undefined,
        signal: controller.signal,
      });
      supabaseUnreachableUntil = 0;
      supabaseLastHealthyAt = Date.now();
      return true;
    } catch {
      markSupabaseUnreachable();
      return false;
    } finally {
      clearTimeout(timer);
      inflightReachabilityProbe = null;
    }
  })();

  return inflightReachabilityProbe;
}

const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  if (isSupabaseTemporarilyUnavailable()) {
    throw new Error('Supabase temporarily unreachable; using local fallback');
  }

  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    supabaseUnreachableUntil = 0;
    return response;
  } catch (err) {
    if (isSupabaseNetworkError(err) || controller.signal.aborted) {
      markSupabaseUnreachable();
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

export function getSupabaseUrl(): string {
  return readEnv('SUPABASE_URL');
}

export function getSupabaseAnonKey(): string {
  return readEnv('SUPABASE_ANON_KEY') || readEnv('SUPABASE_PUBLISHABLE_KEY');
}

export function getSupabaseServiceRoleKey(): string {
  return readEnv('SUPABASE_SERVICE_ROLE_KEY') || readEnv('SUPABASE_SECRET_KEY');
}

export function isSupabaseConfigured(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();
  return Boolean(url && key && url.startsWith('https://'));
}

export interface SupabasePublicConfig {
  configured: boolean;
  url: string;
  anonKey: string;
  audioBucket: string;
  region: string;
}

/**
 * Returns strictly public browser-safe Supabase settings (project URL and RLS-protected
 * anon/publishable key). Never exposes `service_role`, secret keys, or S3 secrets.
 */
export function getSupabasePublicConfig(): SupabasePublicConfig {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  const audioBucket = readEnv('SUPABASE_S3_BUCKET') || 'Constitution Files';
  const region = readEnv('SUPABASE_S3_REGION') || 'ap-northeast-1';
  const configured =
    Boolean(url && anonKey && url.startsWith('https://')) && !isSupabaseTemporarilyUnavailable();
  return {
    configured,
    url: configured ? url : '',
    anonKey: configured ? anonKey : '',
    audioBucket,
    region,
  };
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured() || isSupabaseTemporarilyUnavailable()) {
    return null;
  }
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();
  const sig = `${url}|${key.slice(0, 12)}|${key.length}`;
  if (cachedAdminClient && cachedSignature === sig) {
    return cachedAdminClient;
  }
  cachedAdminClient = createClient(url, key, {
    global: {
      fetch: resilientSupabaseFetch,
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedSignature = sig;
  return cachedAdminClient;
}

export interface SupabaseRuntimeStatus {
  databaseProvider: 'supabase' | 'local-fallback';
  configured: boolean;
  s3Configured: boolean;
  s3Bucket: string;
  s3Region: string;
}

export function getSupabaseRuntimeStatus(): SupabaseRuntimeStatus {
  const s3Endpoint = readEnv('SUPABASE_S3_ENDPOINT');
  const s3KeyId = readEnv('SUPABASE_S3_ACCESS_KEY_ID');
  const s3Secret = readEnv('SUPABASE_S3_SECRET_ACCESS_KEY');
  const s3Bucket = readEnv('SUPABASE_S3_BUCKET') || 'Constitution Files';
  const s3Region = readEnv('SUPABASE_S3_REGION') || 'ap-northeast-1';
  const configured = isSupabaseConfigured();
  const reachable = configured && !isSupabaseTemporarilyUnavailable();
  const s3Configured = Boolean(s3Endpoint && s3KeyId && s3Secret && s3Endpoint.startsWith('https://'));

  return {
    databaseProvider: reachable ? 'supabase' : 'local-fallback',
    configured,
    s3Configured,
    s3Bucket,
    s3Region,
  };
}
