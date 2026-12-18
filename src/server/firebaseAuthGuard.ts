import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

interface CertCacheState {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCacheState | null = null;
let inflightCertFetch: Promise<Record<string, string>> | null = null;
let cachedProjectId: string | null = null;

export function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const envId = (process.env.FIREBASE_PROJECT_ID ?? process.env.VITE_FIREBASE_PROJECT_ID ?? '').trim();
  if (envId) {
    cachedProjectId = envId;
    return envId;
  }
  try {
    const configPath = path.resolve(__dirname, '..', '..', 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId && typeof parsed.projectId === 'string') {
      cachedProjectId = parsed.projectId.trim();
      return cachedProjectId;
    }
  } catch {
    // Fallback below
  }
  return '';
}

function base64UrlToBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLength), 'base64');
}

function parseJsonSegment<T>(segment: string): T | null {
  try {
    return JSON.parse(base64UrlToBuffer(segment).toString('utf-8')) as T;
  } catch {
    return null;
  }
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const seconds = Number.parseInt(match[1], 10);
  if (!Number.isFinite(seconds) || seconds < 60) return 300;
  return Math.min(seconds, 86_400);
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  if (inflightCertFetch) {
    return inflightCertFetch;
  }

  inflightCertFetch = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(GOOGLE_CERTS_URL, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Google public cert fetch failed (HTTP ${res.status})`);
      }
      const certs = (await res.json()) as Record<string, string>;
      const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
      certCache = {
        certs,
        expiresAt: Date.now() + maxAgeSec * 1000,
      };
      return certs;
    } finally {
      clearTimeout(timer);
      inflightCertFetch = null;
    }
  })();

  return inflightCertFetch;
}

export interface VerifyJwtOptions {
  projectId?: string;
  certsOverride?: Record<string, string>;
  nowEpochSeconds?: number;
}

/**
 * Cryptographically verifies a Firebase ID token (RS256 JWT) against Google's
 * official X.509 signing certificates without requiring IAM or Admin SDK credentials.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options?: VerifyJwtOptions
): Promise<VerifiedFirebaseUser | null> {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 8192) return null;

  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = parseJsonSegment<{ alg?: string; kid?: string; typ?: string }>(headerB64);
  const payload = parseJsonSegment<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return null;
  }

  const projectId = (options?.projectId ?? getFirebaseProjectId()).trim();
  if (!projectId) return null;

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = options?.nowEpochSeconds ?? Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  let certs: Record<string, string>;
  if (options?.certsOverride) {
    certs = options.certsOverride;
  } else {
    try {
      certs = await fetchGooglePublicCerts(false);
      if (!certs[header.kid]) {
        certs = await fetchGooglePublicCerts(true);
      }
    } catch {
      return null;
    }
  }

  const certPem = certs[header.kid];
  if (!certPem) return null;

  try {
    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf-8');
    const signature = base64UrlToBuffer(signatureB64);
    const verified = crypto.verify('RSA-SHA256', signingInput, certPem, signature);
    if (!verified) return null;
  } catch {
    return null;
  }

  return {
    uid: payload.sub.trim(),
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture.trim() : undefined,
  };
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/i.exec(
    authorizationHeader.trim()
  );
  return match ? match[1] : null;
}
