import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type { Request, Response } from 'express';
import {
  extractBearerToken,
  verifyFirebaseIdToken,
} from './firebaseAuthGuard.ts';
import {
  containsPrototypePollutionKey,
  createAuthGuards,
  createRateLimiter,
  isAllowedOrigin,
  isSuspiciousProbePath,
  type AuthenticatedRequest,
} from './securityMiddleware.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: unknown = null;
  const res = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
    end() {
      return this;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeaders: () => headers,
  };
}

function signTestJwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  kid = 'test-key-1'
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .sign('RSA-SHA256', Buffer.from(`${header}.${body}`, 'utf-8'), privateKeyPem)
    .toString('base64url');
  return `${header}.${body}.${signature}`;
}

test('verifyFirebaseIdToken cryptographically verifies RS256 signatures and rejects forged or expired tokens', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const projectId = 'constitution-law-test';
  const nowSec = 1_800_000_000;
  const validToken = signTestJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: nowSec - 60,
      exp: nowSec + 3600,
      email: 'mnsimhasima@gmail.com',
      email_verified: true,
    },
    privPem
  );

  const verified = await verifyFirebaseIdToken(validToken, {
    projectId,
    certsOverride: { 'test-key-1': pubPem },
    nowEpochSeconds: nowSec,
  });
  assert.equal(verified?.uid, 'user-uid-123');
  assert.equal(verified?.email, 'mnsimhasima@gmail.com');
  assert.equal(verified?.emailVerified, true);

  // Tampered payload must be rejected
  const [h, , s] = validToken.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'victim-uid',
      iat: nowSec - 60,
      exp: nowSec + 3600,
    })
  ).toString('base64url');
  const forged = await verifyFirebaseIdToken(`${h}.${forgedPayload}.${s}`, {
    projectId,
    certsOverride: { 'test-key-1': pubPem },
    nowEpochSeconds: nowSec,
  });
  assert.equal(forged, null);

  // Expired token must be rejected
  const expiredToken = signTestJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: nowSec - 7200,
      exp: nowSec - 10,
    },
    privPem
  );
  const expiredResult = await verifyFirebaseIdToken(expiredToken, {
    projectId,
    certsOverride: { 'test-key-1': pubPem },
    nowEpochSeconds: nowSec,
  });
  assert.equal(expiredResult, null);

  assert.equal(extractBearerToken(`Bearer ${validToken}`), validToken);
  assert.equal(extractBearerToken('Basic dXNlcjpwYXNz'), null);
});

test('isSuspiciousProbePath blocks .env, .git, keystores, path traversal, and server source probes', () => {
  assert.equal(isSuspiciousProbePath('/.env'), true);
  assert.equal(isSuspiciousProbePath('/.env.local'), true);
  assert.equal(isSuspiciousProbePath('/.git/config'), true);
  assert.equal(isSuspiciousProbePath('/android/app/constitution-law-upload.jks'), true);
  assert.equal(isSuspiciousProbePath('/data/books-structures.json'), true);
  assert.equal(isSuspiciousProbePath('/server.ts'), true);
  assert.equal(isSuspiciousProbePath('/api/books-structures/%2e%2e/.env'), true);
  assert.equal(isSuspiciousProbePath('/wp-admin/install.php'), true);

  // Legitimate app routes remain allowed
  assert.equal(isSuspiciousProbePath('/'), false);
  assert.equal(isSuspiciousProbePath('/api/books-structures/master-books'), false);
  assert.equal(isSuspiciousProbePath('/api/plans/bootstrap'), false);
});

test('containsPrototypePollutionKey detects nested __proto__, constructor, and prototype payloads', () => {
  const malicious = JSON.parse('{"title":"ok","nested":{"__proto__":{"isAdmin":true}}}');
  assert.equal(containsPrototypePollutionKey(malicious), true);
  assert.equal(containsPrototypePollutionKey({ constructor: { prototype: {} } }), true);
  assert.equal(containsPrototypePollutionKey({ title: 'Article 21', tags: ['rights'] }), false);
});

test('isAllowedOrigin accepts trusted origins and blocks untrusted cross-origin attackers', () => {
  assert.equal(isAllowedOrigin('https://localhost'), true);
  assert.equal(isAllowedOrigin('capacitor://localhost'), true);
  assert.equal(
    isAllowedOrigin('https://ais-pre-23e5d63ichap2ss45ln7br-1010262055688.asia-east1.run.app'),
    true
  );
  assert.equal(isAllowedOrigin('https://evil-attacker.example.com', 'localhost:3000'), false);
  assert.equal(isAllowedOrigin('javascript:alert(1)'), false);
});

test('createRateLimiter enforces sliding window caps and returns HTTP 429 with Retry-After', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    bucketName: 'test-ai',
  });
  const req = { headers: {}, ip: '203.0.113.10' } as unknown as Request;

  let passed = 0;
  const r1 = createMockRes();
  limiter(req, r1.res, () => {
    passed += 1;
  });
  const r2 = createMockRes();
  limiter(req, r2.res, () => {
    passed += 1;
  });
  const r3 = createMockRes();
  limiter(req, r3.res, () => {
    passed += 1;
  });

  assert.equal(passed, 2);
  assert.equal(r3.getStatus(), 429);
  assert.ok(r3.getHeaders()['retry-after']);
});

test('createAuthGuards blocks unauthenticated admin mutations and cross-user IDOR access', async () => {
  const guards = createAuthGuards({
    getStaffRoles: async () => [],
    verifyToken: async (token) => {
      if (token === 'a.b.reader') {
        return { uid: 'uid-alice', email: 'alice@example.com', emailVerified: true };
      }
      if (token === 'a.b.admin') {
        return { uid: 'uid-admin', email: 'mnsimhasima@gmail.com', emailVerified: true };
      }
      return null;
    },
  });

  // 1. Unauthenticated request to admin route -> 401
  const unauthReq = { headers: {} } as AuthenticatedRequest;
  const unauthRes = createMockRes();
  let nextCalled = false;
  await guards.requireStaffRole(['admin'])(unauthReq, unauthRes.res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(unauthRes.getStatus(), 401);

  // 2. Normal signed-in reader hitting admin route -> 403
  const readerAdminReq = {
    headers: { authorization: 'Bearer a.b.reader' },
  } as AuthenticatedRequest;
  const readerAdminRes = createMockRes();
  await guards.requireStaffRole(['admin'])(readerAdminReq, readerAdminRes.res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(readerAdminRes.getStatus(), 403);

  // 3. Alice attempting IDOR read on Bob's private notes -> 403
  const idorReq = {
    headers: { authorization: 'Bearer a.b.reader' },
    params: { uid: 'uid-bob' },
  } as unknown as AuthenticatedRequest;
  const idorRes = createMockRes();
  await guards.requireOwnerOrStaff('uid')(idorReq, idorRes.res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(idorRes.getStatus(), 403);

  // 4. Alice accessing her own private notes -> 200 (allowed)
  const selfReq = {
    headers: { authorization: 'Bearer a.b.reader' },
    params: { uid: 'uid-alice' },
  } as unknown as AuthenticatedRequest;
  const selfRes = createMockRes();
  let selfPassed = false;
  await guards.requireOwnerOrStaff('uid')(selfReq, selfRes.res, () => {
    selfPassed = true;
  });
  assert.equal(selfPassed, true);

  // 5. Verified bootstrapped admin accessing admin route -> allowed
  const adminReq = {
    headers: { authorization: 'Bearer a.b.admin' },
  } as AuthenticatedRequest;
  const adminRes = createMockRes();
  let adminPassed = false;
  await guards.requireStaffRole(['admin'])(adminReq, adminRes.res, () => {
    adminPassed = true;
  });
  assert.equal(adminPassed, true);
});
