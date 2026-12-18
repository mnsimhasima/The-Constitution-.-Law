import type { NextFunction, Request, Response } from 'express';
import type { AccountRole, StaffRole, StaffRoleRecord } from '../types/backend.ts';
import { BOOTSTRAPPED_ADMIN_EMAIL, resolveUserRole } from '../utils/rbacLogic.ts';
import type { PublicCmsStaffUser } from './cmsAuthStore.ts';
import {
  extractBearerToken,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from './firebaseAuthGuard.ts';

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
  authRole?: AccountRole;
  cmsStaffUser?: PublicCmsStaffUser;
}

const TRUSTED_ORIGINS_SUFFIXES = ['.run.app', '.constitutionlaw.org'];
const EXACT_TRUSTED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

/**
 * Checks whether an HTTP Origin header belongs to this server's trusted web/native origins.
 */
export function isAllowedOrigin(
  originHeader: string | undefined,
  requestHostHeader?: string
): boolean {
  if (!originHeader) return false;
  const cleanOrigin = originHeader.trim();
  if (EXACT_TRUSTED_ORIGINS.has(cleanOrigin)) return true;

  try {
    const parsed = new URL(cleanOrigin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

    const hostOnly = parsed.host.toLowerCase();
    const hostname = parsed.hostname.toLowerCase();

    if (requestHostHeader && hostOnly === requestHostHeader.trim().toLowerCase()) {
      return true;
    }

    const appUrl = (process.env.APP_URL ?? '').trim();
    if (appUrl) {
      try {
        const appParsed = new URL(appUrl);
        if (parsed.origin === appParsed.origin) return true;
      } catch {
        // Ignore malformed APP_URL
      }
    }

    if (parsed.protocol === 'https:') {
      for (const suffix of TRUSTED_ORIGINS_SUFFIXES) {
        if (hostname.endsWith(suffix)) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Blocks common attacker probe paths (dotfiles, .env, .git, keystores, backups,
 * private runtime data files, and encoded path traversal attempts).
 */
const BLOCKED_PROBE_PATTERNS: RegExp[] = [
  /(?:^|\/)\.env(?:\.|$)/i,
  /(?:^|\/)\.git(?:\/|$)/i,
  /(?:^|\/)\.htaccess$/i,
  /(?:^|\/)\.htpasswd$/i,
  /(?:^|\/)\.ssh(?:\/|$)/i,
  /(?:^|\/)wp-(?:admin|login|content|includes)(?:\/|$)/i,
  /(?:^|\/)phpinfo\.php$/i,
  /(?:^|\/)etc\/passwd/i,
  /\.(?:jks|keystore|p12|pfx|pem|key|crt|sql|bak|swp|orig)$/i,
  /(?:^|\/)data\/[^/]+\.json$/i,
  /(?:^|\/)server\.ts$/i,
  /(?:^|\/)package(?:-lock)?\.json$/i,
  /(?:^|\/)bun\.lock$/i,
  /(?:^|\/)firestore\.rules$/i,
  /(?:^|\/)security_spec\.md$/i,
];

export function isSuspiciousProbePath(rawPath: string): boolean {
  if (!rawPath) return false;
  if (rawPath.includes('\0') || /%00/i.test(rawPath)) return true;
  if (/(?:\.\.%2f|%2e%2e|%2f\.\.|\.\.\\)/i.test(rawPath)) return true;

  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return true;
  }
  if (decoded.includes('\0') || decoded.includes('..')) return true;

  return BLOCKED_PROBE_PATTERNS.some((pattern) => pattern.test(decoded));
}

export function blockSensitiveProbesMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const urlPath = (req.originalUrl || req.url || '').split('?')[0] ?? '';
  if (isSuspiciousProbePath(urlPath)) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  next();
}

/**
 * Recursively detects prototype-pollution keys (`__proto__`, `constructor`, `prototype`)
 * in parsed JSON request bodies.
 */
export function containsPrototypePollutionKey(value: unknown, depth = 0): boolean {
  if (depth > 16 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, 500); i += 1) {
      if (containsPrototypePollutionKey(value[i], depth + 1)) return true;
    }
    return false;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (containsPrototypePollutionKey(record[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export function prototypePollutionGuardMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.body && containsPrototypePollutionKey(req.body)) {
    res.status(400).json({ error: 'Rejected malformed payload.' });
    return;
  }
  next();
}

/**
 * Applies defense-in-depth HTTP security headers compatible with AI Studio preview
 * iframe, Capacitor WebView, Firebase Auth popup sign-in, and Supabase endpoints.
 */
export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');

  // Enforce HSTS whenever served over HTTPS (Cloud Run sets x-forwarded-proto: https)
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Content Security Policy: blocks plugins/objects, base-tag hijacking, and untrusted form targets
  // while permitting Vite/Tailwind, Google Fonts, Firebase Auth popups, Supabase, and media blobs.
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' https: wss: ws:",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com",
  ].join('; ');
  res.setHeader('Content-Security-Policy', csp);

  // Strict CORS allowlist (never wildcard '*' on API endpoints)
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (origin && isAllowedOrigin(origin, req.headers.host)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,If-None-Match');
    res.setHeader('Access-Control-Expose-Headers', 'ETag,X-App-Version,Content-Disposition');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  } else if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
    res.status(403).json({ error: 'Cross-origin request blocked by server policy.' });
    return;
  }

  next();
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  bucketName: string;
  keyGenerator?: (req: Request) => string;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Lightweight sliding-window in-memory rate limiter with automatic bounded memory cleanup
 * to protect AI quotas, media upload endpoints, and APK bandwidth from automated abuse.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const store = new Map<string, RateBucket>();
  const MAX_ENTRIES = 10_000;

  const pruneExpired = (now: number) => {
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
  };

  const cleanupTimer = setInterval(() => pruneExpired(Date.now()), Math.max(30_000, options.windowMs));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    if (store.size > MAX_ENTRIES) {
      pruneExpired(now);
    }
    const clientKey = options.keyGenerator
      ? options.keyGenerator(req)
      : `${options.bucketName}:${extractClientIp(req)}`;
    const existing = store.get(clientKey);

    if (!existing || existing.resetAt <= now) {
      store.set(clientKey, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - 1)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.maxRequests - existing.count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please slow down and try again shortly.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    next();
  };
}

export interface AuthMiddlewareDeps {
  getStaffRoles: () => Promise<StaffRoleRecord[]>;
  verifyToken?: (token: string) => Promise<VerifiedFirebaseUser | null>;
  verifyCmsSessionToken?: (token: string) => Promise<PublicCmsStaffUser | null>;
}

export function createAuthGuards(deps: AuthMiddlewareDeps) {
  const verifyFn = deps.verifyToken ?? ((token: string) => verifyFirebaseIdToken(token));
  const verifyCmsFn = deps.verifyCmsSessionToken;

  const resolveVerifiedRole = async (user: VerifiedFirebaseUser): Promise<AccountRole> => {
    const normalizedEmail = user.email.trim().toLowerCase();
    if (user.emailVerified && normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
      return 'admin';
    }
    try {
      const staffRoles = await deps.getStaffRoles();
      return resolveUserRole(user.emailVerified ? normalizedEmail : '', user.uid, staffRoles);
    } catch {
      return 'user';
    }
  };

  const resolveAuthFromBearer = async (
    token: string
  ): Promise<{
    authUser: VerifiedFirebaseUser;
    authRole: AccountRole;
    cmsStaffUser?: PublicCmsStaffUser;
  } | null> => {
    // 1. Check CMS staff HMAC session tokens (`cms.<payload>.<sig>`)
    if (token.startsWith('cms.') && verifyCmsFn) {
      const cmsUser = await verifyCmsFn(token);
      if (!cmsUser || !cmsUser.active) return null;
      return {
        authUser: {
          uid: cmsUser.id,
          email: cmsUser.email || `${cmsUser.username}@constitutionlaw.org`,
          emailVerified: true,
          name: cmsUser.displayName,
        },
        authRole: cmsUser.role,
        cmsStaffUser: cmsUser,
      };
    }

    // 2. Fallback to cryptographic Firebase ID token verification
    const verified = await verifyFn(token);
    if (!verified) return null;
    const role = await resolveVerifiedRole(verified);
    return {
      authUser: verified,
      authRole: role,
    };
  };

  /**
   * Attaches req.authUser & req.authRole when a valid Bearer token is present,
   * without blocking unauthenticated guest requests.
   */
  const attachOptionalAuth = async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      next();
      return;
    }
    const resolved = await resolveAuthFromBearer(token);
    if (resolved) {
      req.authUser = resolved.authUser;
      req.authRole = resolved.authRole;
      req.cmsStaffUser = resolved.cmsStaffUser;
    }
    next();
  };

  /**
   * Requires a cryptographically valid CMS session token or Firebase ID token.
   */
  const requireAuth = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    const resolved = await resolveAuthFromBearer(token);
    if (!resolved) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }
    req.authUser = resolved.authUser;
    req.authRole = resolved.authRole;
    req.cmsStaffUser = resolved.cmsStaffUser;
    next();
  };

  /**
   * Enforces resource ownership: caller's verified UID must match `req.params[paramName]`,
   * OR caller must hold an active `admin` or `security` staff role.
   */
  const requireOwnerOrStaff = (paramName: string) => {
    return async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      await requireAuth(req, res, () => {
        const targetUid = String(req.params[paramName] ?? '').trim();
        const callerUid = req.authUser?.uid ?? '';
        const role = req.authRole ?? 'user';
        const isPrivilegedStaff = role === 'admin' || role === 'security';
        if (!targetUid || (callerUid !== targetUid && !isPrivilegedStaff)) {
          res.status(403).json({ error: 'Access denied. You can only access your own account data.' });
          return;
        }
        next();
      });
    };
  };

  /**
   * Enforces server-side RBAC for Admin & Editorial CMS routes.
   */
  const requireStaffRole = (allowedRoles: StaffRole[]) => {
    return async (
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      await requireAuth(req, res, () => {
        const role = req.authRole ?? 'user';
        if (role === 'user' || !allowedRoles.includes(role)) {
          res.status(403).json({
            error: 'Insufficient permissions. Staff authorization is required for this action.',
          });
          return;
        }
        next();
      });
    };
  };

  return {
    attachOptionalAuth,
    requireAuth,
    requireOwnerOrStaff,
    requireStaffRole,
  };
}
