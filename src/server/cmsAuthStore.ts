import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StaffRole } from '../types/backend.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_STORE_PATH = path.resolve(__dirname, '..', '..', 'data', 'cms-staff-auth.json');

const VALID_STAFF_ROLES = new Set<StaffRole>(['admin', 'editor', 'reviewer', 'security']);
const USERNAME_REGEX = /^[a-z0-9._@-]{3,48}$/;
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

export interface StoredCmsStaffUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: StaffRole;
  isSuperAdmin: boolean;
  active: boolean;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  createdBy: string;
}

export interface PublicCmsStaffUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: StaffRole;
  isSuperAdmin: boolean;
  envManaged?: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  createdBy: string;
}

export interface CmsSessionClaims {
  jti: string;
  sub: string;
  username: string;
  displayName: string;
  email: string;
  role: StaffRole;
  isSuperAdmin: boolean;
  iat: number;
  exp: number;
}

interface PersistedCmsAuthFile {
  version: number;
  users: StoredCmsStaffUser[];
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(raw: string): string | null {
  const normalized = normalizeUsername(raw);
  if (!USERNAME_REGEX.test(normalized)) {
    return 'Username must be 3 to 48 characters using letters, numbers, dots, underscores, @, or hyphens.';
  }
  return null;
}

export function validatePasswordStrength(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (raw.length > MAX_PASSWORD_LENGTH) {
    return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  }
  return null;
}

export function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { salt, hash: derived.toString('hex') };
}

export function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = crypto.createHash('sha256').update(a, 'utf-8').digest();
  const bufB = crypto.createHash('sha256').update(b, 'utf-8').digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

function toPublicUser(user: StoredCmsStaffUser, envManaged = false): PublicCmsStaffUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    role: user.role,
    isSuperAdmin: user.isSuperAdmin,
    envManaged,
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
    createdBy: user.createdBy,
  };
}

export interface CmsAuthStoreOptions {
  filePath?: string;
  sessionSecret?: string;
  getEnvCredentials?: () => { username: string; password: string; email?: string };
}

export class CmsAuthStore {
  private readonly filePath: string;
  private readonly signingSecret: Buffer;
  private readonly getEnvCredentials: () => { username: string; password: string; email?: string };
  private loaded = false;
  private loadPromise: Promise<void> | null = null;
  private users: StoredCmsStaffUser[] = [];
  private revokedJtis = new Map<string, number>();

  constructor(options: CmsAuthStoreOptions = {}) {
    this.filePath = options.filePath ?? DEFAULT_STORE_PATH;
    const rawSecret = options.sessionSecret ?? process.env.CMS_SESSION_SECRET ?? '';
    this.signingSecret = rawSecret.trim()
      ? crypto.createHash('sha256').update(rawSecret.trim(), 'utf-8').digest()
      : crypto.randomBytes(32);
    this.getEnvCredentials =
      options.getEnvCredentials ??
      (() => ({
        username: (process.env.CMS_SUPER_ADMIN_USERNAME ?? '').trim(),
        password: process.env.CMS_SUPER_ADMIN_PASSWORD ?? '',
        email: (process.env.CMS_SUPER_ADMIN_EMAIL ?? '').trim(),
      }));
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        try {
          const raw = await fs.readFile(this.filePath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<PersistedCmsAuthFile>;
          if (Array.isArray(parsed.users)) {
            this.users = parsed.users.filter(
              (u): u is StoredCmsStaffUser =>
                Boolean(u && typeof u.id === 'string' && typeof u.username === 'string')
            );
          }
        } catch {
          this.users = [];
        } finally {
          this.loaded = true;
        }
      })();
    }
    await this.loadPromise;
  }

  private async persist(): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const payload: PersistedCmsAuthFile = {
      version: 1,
      users: this.users,
    };
    await fs.writeFile(tempPath, JSON.stringify(payload, null, 2), { encoding: 'utf-8', mode: 0o600 });
    await fs.rename(tempPath, this.filePath);
  }

  private getEnvSuperAdminConfig(): { username: string; password: string; email: string } | null {
    const env = this.getEnvCredentials();
    const password = env.password;
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      return null;
    }
    const username = normalizeUsername(env.username || 'superadmin');
    if (!USERNAME_REGEX.test(username)) {
      return null;
    }
    const email = (env.email || `${username}@constitutionlaw.org`).trim().toLowerCase();
    return { username, password, email };
  }

  private buildEnvSuperAdminRecord(cfg: { username: string; email: string }): PublicCmsStaffUser {
    const now = new Date().toISOString();
    return {
      id: 'cms-super-admin-env',
      username: cfg.username,
      displayName: 'Super Admin',
      email: cfg.email,
      role: 'admin',
      isSuperAdmin: true,
      envManaged: true,
      active: true,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      createdBy: 'environment',
    };
  }

  async getAuthStatus(): Promise<{ initialized: boolean; superAdminEnvManaged: boolean }> {
    await this.ensureLoaded();
    const envCfg = this.getEnvSuperAdminConfig();
    if (envCfg) {
      return { initialized: true, superAdminEnvManaged: true };
    }
    const hasSuperAdmin = this.users.some((u) => u.isSuperAdmin && u.active);
    return { initialized: hasSuperAdmin, superAdminEnvManaged: false };
  }

  /**
   * One-time Super Admin bootstrap/claim route when no env password is set and no Super Admin exists yet.
   */
  async claimInitialSuperAdmin(input: {
    username: string;
    password: string;
    displayName?: string;
    email?: string;
  }): Promise<{ user: PublicCmsStaffUser; token: string; expiresAt: string }> {
    await this.ensureLoaded();
    if (this.getEnvSuperAdminConfig()) {
      throw new Error('Super Admin credentials are already configured via server secrets.');
    }
    if (this.users.some((u) => u.isSuperAdmin)) {
      throw new Error('Super Admin has already been initialized. Please sign in.');
    }

    const usernameErr = validateUsername(input.username);
    if (usernameErr) throw new Error(usernameErr);
    const passwordErr = validatePasswordStrength(input.password);
    if (passwordErr) throw new Error(passwordErr);

    const normalizedUsername = normalizeUsername(input.username);
    const now = new Date().toISOString();
    const { salt, hash } = hashPassword(input.password);
    const displayName = (input.displayName ?? '').trim().slice(0, 80) || 'Super Admin';
    const email =
      (input.email ?? '').trim().toLowerCase().slice(0, 120) ||
      `${normalizedUsername}@constitutionlaw.org`;

    const superAdmin: StoredCmsStaffUser = {
      id: 'cms-super-admin',
      username: normalizedUsername,
      displayName,
      email,
      role: 'admin',
      isSuperAdmin: true,
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
      createdBy: 'bootstrap-setup',
    };

    this.users = [superAdmin, ...this.users.filter((u) => u.username !== normalizedUsername)];
    await this.persist();

    const pub = toPublicUser(superAdmin, false);
    const session = this.issueSessionToken(pub);
    return { user: pub, token: session.token, expiresAt: session.expiresAt };
  }

  async authenticate(
    rawUsername: string,
    rawPassword: string
  ): Promise<{ user: PublicCmsStaffUser; token: string; expiresAt: string } | null> {
    await this.ensureLoaded();
    const normalizedUsername = normalizeUsername(rawUsername ?? '');
    if (!normalizedUsername || !rawPassword) return null;

    // 1. Environment-configured Super Admin always takes precedence when present
    const envCfg = this.getEnvSuperAdminConfig();
    if (
      envCfg &&
      timingSafeEqualString(normalizedUsername, envCfg.username) &&
      timingSafeEqualString(rawPassword, envCfg.password)
    ) {
      const pub = {
        ...this.buildEnvSuperAdminRecord(envCfg),
        lastLoginAt: new Date().toISOString(),
      };
      const session = this.issueSessionToken(pub);
      return { user: pub, token: session.token, expiresAt: session.expiresAt };
    }

    // 2. Stored CMS staff accounts (including claimed Super Admin)
    const match = this.users.find((u) => u.username === normalizedUsername);
    if (!match) return null;
    if (!match.active) return null;
    // If env Super Admin is configured, do not allow an older claimed Super Admin hash to override it
    if (envCfg && match.isSuperAdmin) return null;

    const valid = verifyPassword(rawPassword, match.passwordSalt, match.passwordHash);
    if (!valid) return null;

    match.lastLoginAt = new Date().toISOString();
    match.updatedAt = match.lastLoginAt;
    await this.persist();

    const pub = toPublicUser(match, false);
    const session = this.issueSessionToken(pub);
    return { user: pub, token: session.token, expiresAt: session.expiresAt };
  }

  issueSessionToken(user: PublicCmsStaffUser): { token: string; expiresAt: string } {
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + SESSION_TTL_SECONDS;
    const claims: CmsSessionClaims = {
      jti: crypto.randomBytes(16).toString('hex'),
      sub: user.id,
      username: user.username,
      displayName: user.displayName,
      email: user.email,
      role: user.role,
      isSuperAdmin: user.isSuperAdmin,
      iat: nowSec,
      exp: expSec,
    };
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf-8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(`cms.${payloadB64}`, 'utf-8')
      .digest('base64url');
    return {
      token: `cms.${payloadB64}.${sig}`,
      expiresAt: new Date(expSec * 1000).toISOString(),
    };
  }

  revokeSessionToken(token: string): void {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'cms') return;
    try {
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8')) as Partial<CmsSessionClaims>;
      if (typeof claims.jti === 'string' && typeof claims.exp === 'number') {
        this.revokedJtis.set(claims.jti, claims.exp * 1000);
      }
    } catch {
      // Ignore malformed token on logout
    }
    this.pruneRevokedTokens();
  }

  private pruneRevokedTokens(): void {
    const now = Date.now();
    for (const [jti, expMs] of this.revokedJtis.entries()) {
      if (expMs <= now) {
        this.revokedJtis.delete(jti);
      }
    }
  }

  async verifySessionToken(token: string): Promise<PublicCmsStaffUser | null> {
    if (!token || !token.startsWith('cms.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [, payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(`cms.${payloadB64}`, 'utf-8')
      .digest();
    let actualSig: Buffer;
    try {
      actualSig = Buffer.from(sigB64, 'base64url');
    } catch {
      return null;
    }
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }

    let claims: CmsSessionClaims;
    try {
      claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as CmsSessionClaims;
    } catch {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.sub || !claims.jti || typeof claims.exp !== 'number' || claims.exp <= nowSec) {
      return null;
    }
    if (this.revokedJtis.has(claims.jti)) {
      return null;
    }

    await this.ensureLoaded();

    // Check env-managed Super Admin session
    if (claims.sub === 'cms-super-admin-env') {
      const envCfg = this.getEnvSuperAdminConfig();
      if (!envCfg || envCfg.username !== claims.username) return null;
      return this.buildEnvSuperAdminRecord(envCfg);
    }

    // Re-read current account state so role updates, disabling, or deletion take effect immediately
    const stored = this.users.find((u) => u.id === claims.sub);
    if (!stored || !stored.active) return null;
    return toPublicUser(stored, false);
  }

  async listUsers(): Promise<PublicCmsStaffUser[]> {
    await this.ensureLoaded();
    const envCfg = this.getEnvSuperAdminConfig();
    const list: PublicCmsStaffUser[] = [];
    if (envCfg) {
      list.push(this.buildEnvSuperAdminRecord(envCfg));
    }
    for (const user of this.users) {
      if (envCfg && user.isSuperAdmin) continue;
      list.push(toPublicUser(user, false));
    }
    return list;
  }

  async createUser(
    input: {
      username: string;
      password: string;
      displayName: string;
      email?: string;
      role: StaffRole;
    },
    actorUsername: string
  ): Promise<PublicCmsStaffUser> {
    await this.ensureLoaded();

    const usernameErr = validateUsername(input.username);
    if (usernameErr) throw new Error(usernameErr);
    const passwordErr = validatePasswordStrength(input.password);
    if (passwordErr) throw new Error(passwordErr);
    if (!VALID_STAFF_ROLES.has(input.role)) {
      throw new Error('Role must be admin, editor, reviewer, or security.');
    }

    const normalizedUsername = normalizeUsername(input.username);
    const envCfg = this.getEnvSuperAdminConfig();
    if (
      (envCfg && envCfg.username === normalizedUsername) ||
      this.users.some((u) => u.username === normalizedUsername)
    ) {
      throw new Error(`Username "${normalizedUsername}" is already in use.`);
    }

    const now = new Date().toISOString();
    const { salt, hash } = hashPassword(input.password);
    const displayName = (input.displayName ?? '').trim().slice(0, 80) || normalizedUsername;
    const email =
      (input.email ?? '').trim().toLowerCase().slice(0, 120) ||
      `${normalizedUsername}@constitutionlaw.org`;

    const created: StoredCmsStaffUser = {
      id: `cms-staff-${crypto.randomBytes(6).toString('hex')}`,
      username: normalizedUsername,
      displayName,
      email,
      role: input.role,
      isSuperAdmin: false,
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      createdBy: actorUsername,
    };

    this.users.push(created);
    await this.persist();
    return toPublicUser(created, false);
  }

  async updateUser(
    userId: string,
    updates: {
      username?: string;
      displayName?: string;
      email?: string;
      role?: StaffRole;
      active?: boolean;
      password?: string;
    },
    actorId: string
  ): Promise<PublicCmsStaffUser> {
    await this.ensureLoaded();

    if (userId === 'cms-super-admin-env') {
      throw new Error(
        'This Super Admin account is managed via server Secrets (CMS_SUPER_ADMIN_USERNAME / CMS_SUPER_ADMIN_PASSWORD).'
      );
    }

    const target = this.users.find((u) => u.id === userId);
    if (!target) {
      throw new Error('CMS staff user not found.');
    }

    if (updates.username !== undefined) {
      const usernameErr = validateUsername(updates.username);
      if (usernameErr) throw new Error(usernameErr);
      const nextUsername = normalizeUsername(updates.username);
      const envCfg = this.getEnvSuperAdminConfig();
      if (
        (envCfg && envCfg.username === nextUsername) ||
        this.users.some((u) => u.id !== userId && u.username === nextUsername)
      ) {
        throw new Error(`Username "${nextUsername}" is already in use.`);
      }
      target.username = nextUsername;
    }

    if (updates.displayName !== undefined) {
      const cleanName = updates.displayName.trim().slice(0, 80);
      if (cleanName) target.displayName = cleanName;
    }

    if (updates.email !== undefined) {
      target.email = updates.email.trim().toLowerCase().slice(0, 120);
    }

    if (updates.role !== undefined) {
      if (!VALID_STAFF_ROLES.has(updates.role)) {
        throw new Error('Invalid staff role.');
      }
      if (target.isSuperAdmin && updates.role !== 'admin') {
        throw new Error('The Super Admin role cannot be downgraded.');
      }
      target.role = updates.role;
    }

    if (updates.active !== undefined) {
      if (target.isSuperAdmin && !updates.active) {
        throw new Error('The Super Admin account cannot be disabled.');
      }
      if (target.id === actorId && !updates.active) {
        throw new Error('You cannot disable your own active account.');
      }
      target.active = Boolean(updates.active);
    }

    if (updates.password !== undefined && updates.password.length > 0) {
      const passwordErr = validatePasswordStrength(updates.password);
      if (passwordErr) throw new Error(passwordErr);
      const { salt, hash } = hashPassword(updates.password);
      target.passwordSalt = salt;
      target.passwordHash = hash;
    }

    target.updatedAt = new Date().toISOString();
    await this.persist();
    return toPublicUser(target, false);
  }

  async deleteUser(userId: string, actorId: string): Promise<{ deleted: true; id: string }> {
    await this.ensureLoaded();

    if (userId === 'cms-super-admin-env') {
      throw new Error('The environment-managed Super Admin cannot be deleted.');
    }

    const idx = this.users.findIndex((u) => u.id === userId);
    if (idx < 0) {
      throw new Error('CMS staff user not found.');
    }
    const target = this.users[idx];
    if (target.isSuperAdmin) {
      throw new Error('The Super Admin account cannot be deleted.');
    }
    if (target.id === actorId) {
      throw new Error('You cannot delete your own currently signed-in account.');
    }

    this.users.splice(idx, 1);
    await this.persist();
    return { deleted: true, id: userId };
  }
}

export const cmsAuthStore = new CmsAuthStore();
