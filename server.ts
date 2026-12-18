import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  attachGeminiLiveWebSocketServer,
  callOpenRouterChat,
  callOpenRouterVoiceSearch,
  getOpenRouterStatus,
  searchAllAppContentOnServer,
  transcribeAudioWithGemini,
  validateOpenRouterChatPayload,
  validateOpenRouterVoiceSearchPayload,
  validateTranscribePayload,
} from './src/server/aiStudioBridge.ts';
import {
  COMMUNITY_OFF_TOPIC_ERROR,
  COMMUNITY_PROFANITY_ERROR,
  validateCommunityPostTextLocally,
} from './src/utils/communityModeration.ts';
import { parseBulkBooksCsv, parseBulkBooksJson } from './src/utils/bulkImportParser.ts';
import { INITIAL_LAW_BOOKS } from './src/data/booksData.ts';
import { computeCatalogVersion } from './src/utils/bookIndexSync.ts';
import { booksStructuresStore } from './src/server/ottCatalogStore.ts';
import {
  getSupabaseAdmin,
  getSupabasePublicConfig,
  getSupabaseRuntimeStatus,
  probeSupabaseReachability,
} from './src/server/supabaseClient.ts';
import { getSupabaseS3Bucket, uploadAudioToSupabaseS3 } from './src/server/supabaseS3.ts';
import { isValidRecordId, supabaseDataService } from './src/server/supabaseDataService.ts';
import { spotlightStore } from './src/server/spotlightStore.ts';
import { plansStore } from './src/server/plansStore.ts';
import {
  CURRENT_APK_FILENAME,
  CURRENT_APP_VERSION,
  CURRENT_APP_VERSION_CODE,
  CURRENT_RELEASE_HIGHLIGHTS,
  CURRENT_RELEASE_SUMMARY,
  CURRENT_RELEASE_TITLE,
} from './src/utils/appRelease.ts';
import {
  blockSensitiveProbesMiddleware,
  createAuthGuards,
  createRateLimiter,
  prototypePollutionGuardMiddleware,
  securityHeadersMiddleware,
  type AuthenticatedRequest,
} from './src/server/securityMiddleware.ts';
import { cmsAuthStore } from './src/server/cmsAuthStore.ts';
import { extractBearerToken } from './src/server/firebaseAuthGuard.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

const PORT = Number(readCliArg('--port') ?? process.env.PORT ?? 3000);
const HOST = readCliArg('--host') ?? '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Defense-in-depth probe blocking, security headers, and strict CORS allowlist
  app.use(blockSensitiveProbesMiddleware);
  app.use(securityHeadersMiddleware);

  // Tiered rate limiters protecting AI quotas, media uploads, APK bandwidth, and general API routes
  const apiGeneralLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 240,
    bucketName: 'api-general',
  });
  const aiQuotaLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    bucketName: 'ai-quota',
  });
  const mediaUploadLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    bucketName: 'media-upload',
  });
  const apkDownloadLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 15,
    bucketName: 'apk-download',
  });

  const cmsAuthLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 25,
    bucketName: 'cms-auth-login',
  });

  // Cryptographic Firebase Auth + CMS Staff Session + Server-Side RBAC & Ownership Guards
  const { attachOptionalAuth, requireAuth, requireOwnerOrStaff, requireStaffRole } = createAuthGuards({
    getStaffRoles: async () => (await supabaseDataService.getCmsBootstrap()).staffRoles,
    verifyCmsSessionToken: (token) => cmsAuthStore.verifySessionToken(token),
  });
  const requireAdmin = requireStaffRole(['admin']);
  const requireEditorial = requireStaffRole(['admin', 'editor']);
  const requireReviewer = requireStaffRole(['admin', 'reviewer']);
  const requireSecurity = requireStaffRole(['admin', 'security']);
  const requireAnyStaff = requireStaffRole(['admin', 'editor', 'reviewer', 'security']);

  app.use('/api', apiGeneralLimiter);
  app.use('/api/gemini/transcribe', express.json({ limit: '22mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(prototypePollutionGuardMiddleware);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'constitution-law-backend' });
  });

  // =========================================================================
  // BACKEND CMS AUTHENTICATION & SUPER ADMIN STAFF ACCOUNT MANAGEMENT APIs
  // =========================================================================
  app.get('/api/cms/auth/status', async (_req, res) => {
    try {
      const status = await cmsAuthStore.getAuthStatus();
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(status);
    } catch {
      res.status(500).json({ error: 'Unable to check CMS authentication status.' });
    }
  });

  app.post('/api/cms/auth/setup', cmsAuthLimiter, async (req, res) => {
    try {
      const result = await cmsAuthStore.claimInitialSuperAdmin({
        username: String(req.body?.username ?? ''),
        password: String(req.body?.password ?? ''),
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        email: typeof req.body?.email === 'string' ? req.body.email : undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize Super Admin account.';
      const status = /already/i.test(msg) ? 409 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/cms/auth/login', cmsAuthLimiter, async (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const result = await cmsAuthStore.authenticate(username, password);
      if (!result) {
        res.status(401).json({ error: 'Invalid username or password, or account is disabled.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch {
      res.status(500).json({ error: 'Authentication failed. Please try again.' });
    }
  });

  app.get('/api/cms/auth/me', requireAnyStaff, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.cmsStaffUser) {
      res.status(200).json({ user: req.cmsStaffUser });
      return;
    }
    res.status(200).json({
      user: {
        id: req.authUser?.uid ?? 'staff',
        username: req.authUser?.email ?? 'staff',
        displayName: req.authUser?.name ?? req.authUser?.email ?? 'Staff User',
        email: req.authUser?.email ?? '',
        role: req.authRole ?? 'editor',
        isSuperAdmin: req.authRole === 'admin',
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
        createdBy: 'google-auth',
      },
    });
  });

  app.post('/api/cms/auth/logout', (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (token) {
      cmsAuthStore.revokeSessionToken(token);
    }
    res.status(200).json({ loggedOut: true });
  });

  app.get('/api/cms/auth/users', requireAdmin, async (_req, res) => {
    try {
      const users = await cmsAuthStore.listUsers();
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ users });
    } catch {
      res.status(500).json({ error: 'Failed to load CMS staff accounts.' });
    }
  });

  app.post('/api/cms/auth/users', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await cmsAuthStore.createUser(
        {
          username: String(req.body?.username ?? ''),
          password: String(req.body?.password ?? ''),
          displayName: String(req.body?.displayName ?? ''),
          email: typeof req.body?.email === 'string' ? req.body.email : undefined,
          role: req.body?.role,
        },
        req.cmsStaffUser?.username ?? req.authUser?.email ?? 'superadmin'
      );
      res.status(201).json({ user: created });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not create CMS staff user.',
      });
    }
  });

  app.patch('/api/cms/auth/users/:userId', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.userId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const updated = await cmsAuthStore.updateUser(
        req.params.userId,
        {
          username: typeof req.body?.username === 'string' ? req.body.username : undefined,
          displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
          email: typeof req.body?.email === 'string' ? req.body.email : undefined,
          role: req.body?.role,
          active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
          password: typeof req.body?.password === 'string' ? req.body.password : undefined,
        },
        req.authUser?.uid ?? ''
      );
      res.status(200).json({ user: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not update CMS staff user.',
      });
    }
  });

  app.delete('/api/cms/auth/users/:userId', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.userId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const result = await cmsAuthStore.deleteUser(req.params.userId, req.authUser?.uid ?? '');
      res.status(200).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not delete CMS staff user.',
      });
    }
  });

  const APK_VERSION = CURRENT_APP_VERSION;
  const APK_VERSION_CODE = CURRENT_APP_VERSION_CODE;
  const APK_FILENAME = CURRENT_APK_FILENAME;
  const APK_SUPABASE_KEY = `releases/${APK_FILENAME}`;
  const APK_CANDIDATE_PATHS = [
    path.resolve(
      __dirname,
      'android',
      'app',
      'build',
      'outputs',
      'apk',
      'debug',
      'app-debug.apk'
    ),
    path.resolve(__dirname, 'android', 'releases', APK_FILENAME),
  ];

  const resolveExistingApkPath = async (): Promise<string | null> => {
    for (const candidate of APK_CANDIDATE_PATHS) {
      try {
        const stat = await fs.stat(candidate);
        if (stat.isFile() && stat.size > 0) {
          return candidate;
        }
      } catch {
        // Try next path
      }
    }
    return null;
  };

  // Authoritative latest Android APK release manifest (polled by installed APKs for automatic update notifications)
  app.get('/api/app/latest-release', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const apkPath = await resolveExistingApkPath();
    let byteSize: number | null = null;
    let publishedAt = new Date().toISOString();
    if (apkPath) {
      try {
        const stat = await fs.stat(apkPath);
        byteSize = stat.size;
        publishedAt = stat.mtime.toISOString();
      } catch {
        // Ignore stat error
      }
    }

    res.status(200).json({
      version: APK_VERSION,
      versionCode: APK_VERSION_CODE,
      apkFilename: APK_FILENAME,
      title: CURRENT_RELEASE_TITLE,
      summary: CURRENT_RELEASE_SUMMARY,
      highlights: [...CURRENT_RELEASE_HIGHLIGHTS],
      publishedAt,
      downloadPath: '/api/android/apk',
      bundlePath: '/api/android/apk-bundle',
      apkAvailable: Boolean(apkPath),
      byteSize,
    });
  });

  const fetchApkFallbackBuffer = async (): Promise<Buffer | null> => {
    const admin = getSupabaseAdmin();
    if (!admin) return null;
    try {
      const bucket = getSupabaseS3Bucket();
      const { data, error } = await admin.storage.from(bucket).download(APK_SUPABASE_KEY);
      if (error || !data) return null;
      const arrBuf = await data.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      // Cache locally into android/releases for instant subsequent downloads
      const releaseDir = path.resolve(__dirname, 'android', 'releases');
      await fs.mkdir(releaseDir, { recursive: true }).catch(() => {});
      await fs.writeFile(path.resolve(releaseDir, APK_FILENAME), buf).catch(() => {});
      return buf;
    } catch {
      return null;
    }
  };

  // Compiled Android APK download endpoint (direct browser download)
  app.get(['/api/android/apk', '/download/constitution-law.apk'], apkDownloadLimiter, async (_req, res) => {
    const apkPath = await resolveExistingApkPath();
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('X-App-Version', APK_VERSION);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${APK_FILENAME}"`);

    if (apkPath) {
      res.sendFile(apkPath);
      return;
    }

    const fallbackBuffer = await fetchApkFallbackBuffer();
    if (fallbackBuffer) {
      res.send(fallbackBuffer);
      return;
    }

    res.status(404).json({ error: 'APK file has not been compiled yet.' });
  });

  // Binary octet-stream endpoint for in-app Blob download (bypasses proxy navigation 403 in iframe)
  app.get('/api/android/apk-bundle', apkDownloadLimiter, async (_req, res) => {
    const apkPath = await resolveExistingApkPath();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-App-Version', APK_VERSION);
    res.setHeader('Cache-Control', 'no-store');

    if (apkPath) {
      res.sendFile(apkPath);
      return;
    }

    const fallbackBuffer = await fetchApkFallbackBuffer();
    if (fallbackBuffer) {
      res.send(fallbackBuffer);
      return;
    }

    res.status(404).json({ error: 'APK file has not been compiled yet.' });
  });

  // Publish APK to Supabase Storage ("Constitution Files") and return direct public/signed URLs (Admin only)
  app.get('/api/android/apk-supabase', requireAdmin, apkDownloadLimiter, async (_req, res) => {
    try {
      const apkPath = await resolveExistingApkPath();
      const apkBuffer = apkPath ? await fs.readFile(apkPath) : await fetchApkFallbackBuffer();
      if (!apkBuffer) {
        res.status(404).json({ error: 'APK file has not been compiled yet.' });
        return;
      }
      const bucket = getSupabaseS3Bucket();
      const s3Result = await uploadAudioToSupabaseS3({
        key: APK_SUPABASE_KEY,
        body: apkBuffer,
        contentType: 'application/octet-stream',
      });
      const admin = getSupabaseAdmin();
      let signedUrl: string | null = null;
      if (admin) {
        if (!s3Result) {
          await admin.storage
            .from(bucket)
            .upload(APK_SUPABASE_KEY, apkBuffer, {
              contentType: 'application/octet-stream',
              upsert: true,
            })
            .catch(() => null);
        }
        const { data: signed } = await admin.storage
          .from(bucket)
          .createSignedUrl(APK_SUPABASE_KEY, 60 * 60 * 24 * 7, {
            download: APK_FILENAME,
          });
        signedUrl = signed?.signedUrl ?? null;
      }
      res.status(200).json({
        version: APK_VERSION,
        publicUrl: s3Result?.publicUrl ?? null,
        signedUrl,
        byteSize: apkBuffer.byteLength,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to prepare Supabase APK link.',
      });
    }
  });

  // Community Text-Only AI + Profanity Moderation Endpoint
  app.post('/api/community/moderate', aiQuotaLimiter, async (req, res) => {
    const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
    const content = rawContent.trim();

    // Step 1: Fast deterministic text-only & profanity check
    const localCheck = validateCommunityPostTextLocally(content);
    if (!localCheck.valid) {
      res.status(200).json({
        allowed: false,
        containsProfanity: localCheck.containsProfanity,
        isRelatedToCommunity: false,
        errorMessage: localCheck.errorMessage,
        reason: localCheck.containsProfanity ? 'Blocked by profanity filter' : 'Text-only rule check',
      });
      return;
    }

    // Step 2: Gemini semantic relevance & multilingual profanity verification
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        allowed: false,
        containsProfanity: false,
        isRelatedToCommunity: false,
        errorMessage:
          'AI community moderation service is not configured on the server. Please configure GEMINI_API_KEY.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const callModerationModel = async () => {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Evaluate this community post submitted to "The Constitution & Law" civic education app:\n\n"""${content}"""`,
          config: {
            systemInstruction:
              'You are a strict content moderator for "The Constitution & Law" civic and legal learning community. ' +
              'Determine two things: ' +
              '(1) containsProfanity: true if the text has any profanity, slurs, insults, hate speech, sexual content, or bad words in any language (including English, Telugu, Hindi, or transliterated slang). ' +
              '(2) isRelatedToCommunity: true ONLY if the post meaningfully relates to constitutions, laws, legal rights, civic duties, courts, justice, governance, democracy, public policy, Dr. B. R. Ambedkar, human rights, or studying constitutional/legal books. ' +
              'Posts about unrelated topics (such as movies, cricket/sports, recipes, video games, shopping, crypto, dating, random greetings without legal context, or spam) MUST return isRelatedToCommunity: false.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                containsProfanity: { type: Type.BOOLEAN },
                isRelatedToCommunity: { type: Type.BOOLEAN },
                reason: { type: Type.STRING },
              },
              required: ['containsProfanity', 'isRelatedToCommunity', 'reason'],
            },
          },
        });
        const rawJson = (response.text ?? '')
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();
        if (!rawJson) throw new Error('Empty moderation response from model');
        return JSON.parse(rawJson) as {
          containsProfanity?: boolean;
          isRelatedToCommunity?: boolean;
          reason?: string;
        };
      };

      let verdict: {
        containsProfanity?: boolean;
        isRelatedToCommunity?: boolean;
        reason?: string;
      };
      try {
        verdict = await callModerationModel();
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
        verdict = await callModerationModel();
      }

      const containsProfanity = Boolean(verdict.containsProfanity);
      const isRelatedToCommunity = Boolean(verdict.isRelatedToCommunity);
      const reason = typeof verdict.reason === 'string' ? verdict.reason : '';

      if (containsProfanity) {
        res.status(200).json({
          allowed: false,
          containsProfanity: true,
          isRelatedToCommunity,
          errorMessage: COMMUNITY_PROFANITY_ERROR,
          reason,
        });
        return;
      }

      if (!isRelatedToCommunity) {
        res.status(200).json({
          allowed: false,
          containsProfanity: false,
          isRelatedToCommunity: false,
          errorMessage: COMMUNITY_OFF_TOPIC_ERROR,
          reason,
        });
        return;
      }

      res.status(200).json({
        allowed: true,
        containsProfanity: false,
        isRelatedToCommunity: true,
        reason,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('Community moderation API error:', msg);
      const isAuthErr = msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') || msg.includes('403');
      res.status(503).json({
        allowed: false,
        containsProfanity: false,
        isRelatedToCommunity: false,
        errorMessage: isAuthErr
          ? 'Gemini API key needs attention in Settings > Secrets before AI community moderation can run.'
          : 'Unable to verify post relevance right now. Please try again in a moment.',
      });
    }
  });

  // Server-side bulk JSON / CSV validation helper for Admin & Editor Dashboard
  app.post('/api/admin/validate-bulk', requireEditorial, (req, res) => {
    const format = req.body?.format === 'csv' ? 'csv' : 'json';
    const payload = typeof req.body?.payload === 'string' ? req.body.payload : '';
    const actor = {
      uid: typeof req.body?.actorUid === 'string' && req.body.actorUid ? req.body.actorUid : 'staff-import',
      email: typeof req.body?.actorEmail === 'string' && req.body.actorEmail ? req.body.actorEmail : 'editor@constitutionlaw.org',
      defaultStatus:
        req.body?.defaultStatus === 'published' || req.body?.defaultStatus === 'draft'
          ? req.body.defaultStatus
          : 'pending_review',
    } as const;

    if (!payload.trim()) {
      res.status(400).json({
        books: [],
        errors: ['Empty import payload.'],
        warnings: [],
        rowCount: 0,
      });
      return;
    }

    const result =
      format === 'csv'
        ? parseBulkBooksCsv(payload, actor)
        : parseBulkBooksJson(payload, actor);

    res.status(200).json(result);
  });

  // =========================================================================
  // UNIFIED "BOOKS & STRUCTURES" PLATFORM APIs (Single Source of Truth)
  // Serves Master Books, Multi-Language Editions, Constitutional Articles,
  // General Law Sections, Biography/General Topics, 1-to-1 Manual Audio
  // Uploads/Streaming, Glossary Metadata, Mobile Library Projection,
  // and Automatic Incremental Offline Delta-Sync.
  // =========================================================================

  const parseBookType = (raw: unknown): 'constitutional' | 'general_law' | 'biography' => {
    if (raw === 'general_law') return 'general_law';
    if (raw === 'biography') return 'biography';
    return 'constitutional';
  };

  // Authoritative unified mobile library projection built from Books & Structures
  app.get('/api/books-structures/mobile-library', async (req, res) => {
    try {
      const unifiedBooks = await booksStructuresStore.buildMobileLibraryBooks();
      // Merge with reference baseline books that have distinct IDs so existing reading plans keep working
      const seenIds = new Set(unifiedBooks.map((b) => b.id));
      const mergedBooks = [
        ...unifiedBooks,
        ...INITIAL_LAW_BOOKS.filter((b) => !seenIds.has(b.id)),
      ];
      const version = computeCatalogVersion(mergedBooks);
      const hash = crypto.createHash('sha256').update(version).digest('hex').slice(0, 16);
      const etag = `W/"${hash}"`;

      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('ETag', etag);

      if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      res.status(200).json({
        version,
        updatedAt: new Date().toISOString(),
        totalBooks: mergedBooks.length,
        books: mergedBooks,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load unified mobile library.',
      });
    }
  });

  // Serve authoritative PostgreSQL relational schema blueprint for Books & Structures (Staff only)
  app.get('/api/books-structures/schema', requireAnyStaff, async (_req, res) => {
    try {
      const schemaSql = await fs.readFile(path.resolve(__dirname, 'database', 'schema.sql'), 'utf-8');
      res.status(200).type('text/plain; charset=utf-8').send(schemaSql);
    } catch {
      res.status(404).json({ error: 'Relational SQL schema file not found.' });
    }
  });

  // List all Master Books with manually authored Language Editions
  app.get('/api/books-structures/master-books', async (_req, res) => {
    try {
      const masterBooks = await booksStructuresStore.listMasterBooks();
      res.status(200).json({ masterBooks });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load master books.' });
    }
  });

  // Resolve legal glossary terms powered by unified Books & Structures Master Book metadata
  app.get('/api/books-structures/glossary', async (req, res) => {
    try {
      const masterBookId =
        typeof req.query.masterBookId === 'string' ? req.query.masterBookId : undefined;
      const bookId = typeof req.query.bookId === 'string' ? req.query.bookId : undefined;
      const bookTitle = typeof req.query.bookTitle === 'string' ? req.query.bookTitle : undefined;
      const payload = await booksStructuresStore.getMasterBookGlossary({
        masterBookId,
        bookId,
        bookTitle,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load master book glossary metadata.',
      });
    }
  });

  // Add or update a legal glossary term on a Master Book
  app.post('/api/books-structures/master-books/:masterBookId/glossary', requireEditorial, async (req, res) => {
    try {
      const entry = await booksStructuresStore.upsertMasterBookGlossaryTerm(req.params.masterBookId, {
        term: String(req.body?.term ?? ''),
        aliases: Array.isArray(req.body?.aliases) ? req.body.aliases.map(String) : undefined,
        category: req.body?.category,
        simpleDefinition: String(req.body?.simpleDefinition ?? ''),
        legalContext:
          typeof req.body?.legalContext === 'string' ? req.body.legalContext : undefined,
        citation: typeof req.body?.citation === 'string' ? req.body.citation : undefined,
      });
      res.status(201).json({ entry });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save glossary term.',
      });
    }
  });

  // Create a new Master Book (Constitutional, General Law, or Biography / General)
  app.post('/api/books-structures/master-books', requireEditorial, async (req, res) => {
    try {
      const masterBook = await booksStructuresStore.createMasterBook({
        canonicalTitle: String(req.body?.canonicalTitle ?? ''),
        bookType: parseBookType(req.body?.bookType),
        jurisdiction: typeof req.body?.jurisdiction === 'string' ? req.body.jurisdiction : undefined,
        enactmentYear: typeof req.body?.enactmentYear === 'string' ? req.body.enactmentYear : undefined,
        coverTone: typeof req.body?.coverTone === 'string' ? req.body.coverTone : undefined,
        coverImageUrl: typeof req.body?.coverImageUrl === 'string' ? req.body.coverImageUrl : undefined,
      });
      res.status(201).json({ masterBook });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid master book input.' });
    }
  });

  // Soft-delete a Master Book and cascade sync tombstones to its editions/chapters/units
  app.delete('/api/books-structures/master-books/:masterBookId', requireAdmin, async (req, res) => {
    try {
      const result = await booksStructuresStore.softDeleteMasterBook(req.params.masterBookId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Master Book not found.' });
    }
  });

  // Create a Master Book + One or Multiple Language Editions + Initial Chapter + Initial Articles/Sections/Topics atomically
  app.post('/api/books-structures/master-books/bundle', requireEditorial, async (req, res) => {
    try {
      const result = await booksStructuresStore.createMasterBookBundle({
        canonicalTitle: String(req.body?.canonicalTitle ?? ''),
        bookType: parseBookType(req.body?.bookType),
        jurisdiction: typeof req.body?.jurisdiction === 'string' ? req.body.jurisdiction : undefined,
        enactmentYear:
          typeof req.body?.enactmentYear === 'string' ? req.body.enactmentYear : undefined,
        coverTone: typeof req.body?.coverTone === 'string' ? req.body.coverTone : undefined,
        edition: req.body?.edition,
        editions: Array.isArray(req.body?.editions) ? req.body.editions : undefined,
        chapter: req.body?.chapter,
        units: Array.isArray(req.body?.units) ? req.body.units : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Could not create book bundle.' });
    }
  });

  // Get full hierarchical tree for a specific Language Edition (Master Book + Siblings + Chapters + Units)
  app.get('/api/books-structures/editions/:editionId', async (req, res) => {
    try {
      const tree = await booksStructuresStore.getEditionTree(req.params.editionId);
      if (!tree) {
        res.status(404).json({ error: 'Language edition not found.' });
        return;
      }
      res.status(200).json(tree);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load edition.' });
    }
  });

  // Create a manually authored Language Edition under a Master Book
  app.post('/api/books-structures/master-books/:masterBookId/editions', requireEditorial, async (req, res) => {
    try {
      const edition = await booksStructuresStore.createEdition(req.params.masterBookId, {
        languageCode: String(req.body?.languageCode ?? ''),
        languageName: String(req.body?.languageName ?? ''),
        nativeLanguageName: String(req.body?.nativeLanguageName ?? ''),
        title: String(req.body?.title ?? ''),
        subtitle: typeof req.body?.subtitle === 'string' ? req.body.subtitle : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        narratorName: typeof req.body?.narratorName === 'string' ? req.body.narratorName : undefined,
        status: req.body?.status,
        descriptionAudioUrl:
          typeof req.body?.descriptionAudioUrl === 'string' ? req.body.descriptionAudioUrl : undefined,
      });
      res.status(201).json({ edition });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create edition.' });
    }
  });

  // Update Edition metadata / description audio (increments version_number)
  app.patch('/api/books-structures/editions/:editionId', requireEditorial, async (req, res) => {
    try {
      const edition = await booksStructuresStore.updateEdition(req.params.editionId, {
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        subtitle: typeof req.body?.subtitle === 'string' ? req.body.subtitle : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        descriptionAudioUrl:
          typeof req.body?.descriptionAudioUrl === 'string' ? req.body.descriptionAudioUrl : undefined,
        narratorName: typeof req.body?.narratorName === 'string' ? req.body.narratorName : undefined,
        status: req.body?.status,
      });
      res.status(200).json({ edition });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update edition.' });
    }
  });

  // Add a Chapter to a Language Edition (bumps edition version_number for Delta-Sync)
  app.post('/api/books-structures/editions/:editionId/chapters', requireEditorial, async (req, res) => {
    try {
      const chapter = await booksStructuresStore.createChapter(req.params.editionId, {
        chapterNumber: String(req.body?.chapterNumber ?? ''),
        title: String(req.body?.title ?? ''),
        overviewDefinition:
          typeof req.body?.overviewDefinition === 'string' ? req.body.overviewDefinition : undefined,
        overviewAudioUrl:
          typeof req.body?.overviewAudioUrl === 'string' ? req.body.overviewAudioUrl : undefined,
        estimatedMinutes:
          typeof req.body?.estimatedMinutes === 'number' ? req.body.estimatedMinutes : undefined,
      });
      res.status(201).json({ chapter });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create chapter.' });
    }
  });

  // Update a Chapter (bumps chapter & edition version_number)
  app.patch('/api/books-structures/chapters/:chapterId', requireEditorial, async (req, res) => {
    try {
      const chapter = await booksStructuresStore.updateChapter(req.params.chapterId, {
        chapterNumber: typeof req.body?.chapterNumber === 'string' ? req.body.chapterNumber : undefined,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        overviewDefinition:
          typeof req.body?.overviewDefinition === 'string' ? req.body.overviewDefinition : undefined,
        overviewAudioUrl:
          typeof req.body?.overviewAudioUrl === 'string' ? req.body.overviewAudioUrl : undefined,
        estimatedMinutes:
          typeof req.body?.estimatedMinutes === 'number' ? req.body.estimatedMinutes : undefined,
      });
      res.status(200).json({ chapter });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update chapter.' });
    }
  });

  // Soft-delete a Chapter (bumps version_number so offline devices remove it on Delta-Sync)
  app.delete('/api/books-structures/chapters/:chapterId', requireAdmin, async (req, res) => {
    try {
      const result = await booksStructuresStore.softDeleteChapter(req.params.chapterId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Chapter not found.' });
    }
  });

  // Add an Article (Constitutional), Section (General Law), or Topic (Biography/General) under a Chapter
  app.post('/api/books-structures/chapters/:chapterId/units', requireEditorial, async (req, res) => {
    try {
      const unit = await booksStructuresStore.createLegalUnit(req.params.chapterId, {
        unitNumber: String(req.body?.unitNumber ?? ''),
        title: String(req.body?.title ?? ''),
        definition: String(req.body?.definition ?? ''),
        purposeBackground:
          typeof req.body?.purposeBackground === 'string' ? req.body.purposeBackground : undefined,
        deepExplanation:
          typeof req.body?.deepExplanation === 'string' ? req.body.deepExplanation : undefined,
        practicalExamples:
          typeof req.body?.practicalExamples === 'string' ? req.body.practicalExamples : undefined,
        definitionAudioUrl:
          typeof req.body?.definitionAudioUrl === 'string' ? req.body.definitionAudioUrl : undefined,
        purposeAudioUrl:
          typeof req.body?.purposeAudioUrl === 'string' ? req.body.purposeAudioUrl : undefined,
        explanationAudioUrl:
          typeof req.body?.explanationAudioUrl === 'string' ? req.body.explanationAudioUrl : undefined,
        examplesAudioUrl:
          typeof req.body?.examplesAudioUrl === 'string' ? req.body.examplesAudioUrl : undefined,
        fullUnitAudioUrl:
          typeof req.body?.fullUnitAudioUrl === 'string' ? req.body.fullUnitAudioUrl : undefined,
        audioDurationSec:
          typeof req.body?.audioDurationSec === 'number' ? req.body.audioDurationSec : undefined,
      });
      res.status(201).json({ unit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create content unit.' });
    }
  });

  // Update an Article, Section, or Topic
  app.patch('/api/books-structures/units/:unitId', requireEditorial, async (req, res) => {
    try {
      const unit = await booksStructuresStore.updateLegalUnit(req.params.unitId, {
        unitNumber: typeof req.body?.unitNumber === 'string' ? req.body.unitNumber : undefined,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        definition: typeof req.body?.definition === 'string' ? req.body.definition : undefined,
        purposeBackground:
          typeof req.body?.purposeBackground === 'string' ? req.body.purposeBackground : undefined,
        deepExplanation:
          typeof req.body?.deepExplanation === 'string' ? req.body.deepExplanation : undefined,
        practicalExamples:
          typeof req.body?.practicalExamples === 'string' ? req.body.practicalExamples : undefined,
        definitionAudioUrl:
          typeof req.body?.definitionAudioUrl === 'string' ? req.body.definitionAudioUrl : undefined,
        purposeAudioUrl:
          typeof req.body?.purposeAudioUrl === 'string' ? req.body.purposeAudioUrl : undefined,
        explanationAudioUrl:
          typeof req.body?.explanationAudioUrl === 'string' ? req.body.explanationAudioUrl : undefined,
        examplesAudioUrl:
          typeof req.body?.examplesAudioUrl === 'string' ? req.body.examplesAudioUrl : undefined,
        fullUnitAudioUrl:
          typeof req.body?.fullUnitAudioUrl === 'string' ? req.body.fullUnitAudioUrl : undefined,
        audioDurationSec:
          typeof req.body?.audioDurationSec === 'number' ? req.body.audioDurationSec : undefined,
      });
      res.status(200).json({ unit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update content unit.' });
    }
  });

  // Soft-delete an Article, Section, or Topic
  app.delete('/api/books-structures/units/:unitId', requireAdmin, async (req, res) => {
    try {
      const result = await booksStructuresStore.softDeleteLegalUnit(req.params.unitId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Content unit not found.' });
    }
  });

  // Upload & bind a manual audio file 1-to-1 to a Book Overview, Chapter, or Article/Section/Topic block
  app.post('/api/books-structures/audio/upload', requireEditorial, mediaUploadLimiter, express.json({ limit: '15mb' }), prototypePollutionGuardMiddleware, async (req, res) => {
    try {
      const asset = await booksStructuresStore.saveUploadedAudio({
        entityType: req.body?.entityType,
        entityId: String(req.body?.entityId ?? ''),
        blockRole: req.body?.blockRole,
        originalFilename: String(req.body?.originalFilename ?? 'recording.wav'),
        mimeType: String(req.body?.mimeType ?? ''),
        base64Data: String(req.body?.base64Data ?? ''),
        durationSec: typeof req.body?.durationSec === 'number' ? req.body.durationSec : undefined,
        uploadedByUid: typeof req.body?.uploadedByUid === 'string' ? req.body.uploadedByUid : undefined,
      });
      res.status(201).json({ asset, audioUrl: asset.storageUrl });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Audio upload failed.' });
    }
  });

  // Stream uploaded or seeded manual block audio securely (internal app playback & offline prefetch)
  app.get('/api/books-structures/audio/:assetId', async (req, res) => {
    try {
      const file = await booksStructuresStore.readAudioAssetFile(req.params.assetId);
      if (!file) {
        res.status(404).json({ error: 'Audio asset not found.' });
        return;
      }
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', String(file.buffer.length));
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.status(200).send(file.buffer);
    } catch {
      res.status(500).json({ error: 'Unable to stream audio asset.' });
    }
  });

  // Mobile App Lightweight Version Manifest Endpoint (for local vs backend version comparison)
  app.get('/api/books-structures/sync/manifest', async (req, res) => {
    try {
      const rawParam = typeof req.query.editionIds === 'string' ? req.query.editionIds : '';
      const editionIds = rawParam
        ? rawParam
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean)
            .slice(0, 50)
        : undefined;
      const manifest = await booksStructuresStore.getVersionManifest(editionIds);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(manifest);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to load sync version manifest.',
      });
    }
  });

  // Unified single-table `content_nodes` endpoints (chapters, articles, sections, and topics)
  app.get('/api/books-structures/editions/:editionId/content-nodes', async (req, res) => {
    try {
      const includeDeleted = req.query.includeDeleted === 'true';
      const rawType = typeof req.query.nodeType === 'string' ? req.query.nodeType : undefined;
      const nodeType =
        rawType === 'chapter' || rawType === 'article' || rawType === 'section' || rawType === 'topic'
          ? rawType
          : undefined;
      const nodes = await booksStructuresStore.listContentNodes(req.params.editionId, {
        includeDeleted,
        nodeType,
      });
      res.status(200).json({ editionId: req.params.editionId, contentNodes: nodes });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load unified content nodes.',
      });
    }
  });

  app.post('/api/books-structures/editions/:editionId/content-nodes', requireEditorial, async (req, res) => {
    try {
      const rawType = req.body?.nodeType;
      const nodeType =
        rawType === 'chapter' || rawType === 'article' || rawType === 'section' || rawType === 'topic'
          ? rawType
          : 'article';
      const node = await booksStructuresStore.createContentNode(req.params.editionId, {
        nodeType,
        parentNodeId: typeof req.body?.parentNodeId === 'string' ? req.body.parentNodeId : null,
        nodeNumber: String(req.body?.nodeNumber ?? ''),
        title: String(req.body?.title ?? ''),
        definition: typeof req.body?.definition === 'string' ? req.body.definition : undefined,
        purposeBackground:
          typeof req.body?.purposeBackground === 'string' ? req.body.purposeBackground : undefined,
        deepExplanation:
          typeof req.body?.deepExplanation === 'string' ? req.body.deepExplanation : undefined,
        practicalExamples:
          typeof req.body?.practicalExamples === 'string' ? req.body.practicalExamples : undefined,
        estimatedMinutes:
          typeof req.body?.estimatedMinutes === 'number' ? req.body.estimatedMinutes : undefined,
        overviewAudioUrl:
          typeof req.body?.overviewAudioUrl === 'string' ? req.body.overviewAudioUrl : undefined,
        definitionAudioUrl:
          typeof req.body?.definitionAudioUrl === 'string' ? req.body.definitionAudioUrl : undefined,
        purposeAudioUrl:
          typeof req.body?.purposeAudioUrl === 'string' ? req.body.purposeAudioUrl : undefined,
        explanationAudioUrl:
          typeof req.body?.explanationAudioUrl === 'string' ? req.body.explanationAudioUrl : undefined,
        examplesAudioUrl:
          typeof req.body?.examplesAudioUrl === 'string' ? req.body.examplesAudioUrl : undefined,
        fullAudioUrl:
          typeof req.body?.fullAudioUrl === 'string' ? req.body.fullAudioUrl : undefined,
        audioDurationSec:
          typeof req.body?.audioDurationSec === 'number' ? req.body.audioDurationSec : undefined,
      });
      res.status(201).json({ contentNode: node });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not create content node.',
      });
    }
  });

  app.patch('/api/books-structures/content-nodes/:nodeId', requireEditorial, async (req, res) => {
    try {
      const node = await booksStructuresStore.updateContentNode(req.params.nodeId, {
        nodeNumber: typeof req.body?.nodeNumber === 'string' ? req.body.nodeNumber : undefined,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        definition: typeof req.body?.definition === 'string' ? req.body.definition : undefined,
        purposeBackground:
          typeof req.body?.purposeBackground === 'string' ? req.body.purposeBackground : undefined,
        deepExplanation:
          typeof req.body?.deepExplanation === 'string' ? req.body.deepExplanation : undefined,
        practicalExamples:
          typeof req.body?.practicalExamples === 'string' ? req.body.practicalExamples : undefined,
        estimatedMinutes:
          typeof req.body?.estimatedMinutes === 'number' ? req.body.estimatedMinutes : undefined,
        overviewAudioUrl:
          typeof req.body?.overviewAudioUrl === 'string' ? req.body.overviewAudioUrl : undefined,
        definitionAudioUrl:
          typeof req.body?.definitionAudioUrl === 'string' ? req.body.definitionAudioUrl : undefined,
        purposeAudioUrl:
          typeof req.body?.purposeAudioUrl === 'string' ? req.body.purposeAudioUrl : undefined,
        explanationAudioUrl:
          typeof req.body?.explanationAudioUrl === 'string' ? req.body.explanationAudioUrl : undefined,
        examplesAudioUrl:
          typeof req.body?.examplesAudioUrl === 'string' ? req.body.examplesAudioUrl : undefined,
        fullAudioUrl:
          typeof req.body?.fullAudioUrl === 'string' ? req.body.fullAudioUrl : undefined,
        audioDurationSec:
          typeof req.body?.audioDurationSec === 'number' ? req.body.audioDurationSec : undefined,
      });
      res.status(200).json({ contentNode: node });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not update content node.',
      });
    }
  });

  app.delete('/api/books-structures/content-nodes/:nodeId', requireAdmin, async (req, res) => {
    try {
      const result = await booksStructuresStore.softDeleteContentNode(req.params.nodeId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Content node not found.',
      });
    }
  });

  // Mobile App Incremental Delta-Sync Endpoint
  app.post('/api/books-structures/sync/delta', async (req, res) => {
    try {
      const payload = await booksStructuresStore.computeDeltaSync({
        downloadedEditions: Array.isArray(req.body?.downloadedEditions)
          ? req.body.downloadedEditions
          : [],
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delta-Sync failed.' });
    }
  });

  // =========================================================================
  // SUPABASE POSTGRESQL CMS & READER SYNC APIs (Replaces Firebase Firestore)
  // =========================================================================

  app.get('/api/supabase/health', (_req, res) => {
    res.status(200).json(getSupabaseRuntimeStatus());
  });

  app.get('/api/supabase/public-config', async (_req, res) => {
    await probeSupabaseReachability();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(getSupabasePublicConfig());
  });

  app.get('/api/supabase/cms/bootstrap', attachOptionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const payload = await supabaseDataService.getCmsBootstrap();
      const isVerifiedStaff = Boolean(req.authRole && req.authRole !== 'user');
      res.setHeader('Cache-Control', 'no-store');
      if (isVerifiedStaff) {
        res.status(200).json(payload);
        return;
      }
      // Redact private staff/user PII, support tickets, audit logs, and unpublished drafts for non-staff callers
      const callerUid = req.authUser?.uid;
      res.status(200).json({
        ...payload,
        cmsBooks: payload.cmsBooks.filter((b) => b.status === 'published'),
        communityPosts: payload.communityPosts.filter((p) => p.moderationStatus === 'approved'),
        userDirectory: [],
        staffRoles: [],
        supportTickets: callerUid
          ? payload.supportTickets.filter((t) => t.userId === callerUid)
          : [],
        auditLogs: [],
        sourcesRights: [],
        systemSettings: null,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load CMS data from Supabase.',
      });
    }
  });

  app.put('/api/supabase/cms/books/:bookId', requireEditorial, async (req, res) => {
    try {
      const bookId = req.params.bookId;
      if (!isValidRecordId(bookId) || !req.body?.book) {
        res.status(400).json({ error: 'Invalid CMS book payload.' });
        return;
      }
      const saved = await supabaseDataService.upsertCmsBook({ ...req.body.book, id: bookId });
      res.status(200).json({ book: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save CMS book.' });
    }
  });

  app.patch('/api/supabase/cms/books/:bookId/review', requireReviewer, async (req: AuthenticatedRequest, res) => {
    try {
      const bookId = req.params.bookId;
      if (!isValidRecordId(bookId)) {
        res.status(400).json({ error: 'Invalid book ID.' });
        return;
      }
      await supabaseDataService.reviewCmsBook(
        bookId,
        req.body?.status,
        req.authUser?.email || String(req.body?.reviewedByEmail ?? ''),
        String(req.body?.reviewNotes ?? '')
      );
      res.status(200).json({ updated: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update review status.' });
    }
  });

  app.delete('/api/supabase/cms/books/:bookId', requireAdmin, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.bookId)) {
        res.status(400).json({ error: 'Invalid book ID.' });
        return;
      }
      await supabaseDataService.deleteCmsBook(req.params.bookId);
      res.status(200).json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete book.' });
    }
  });

  app.put('/api/supabase/cms/content-audio/:audioId', requireEditorial, async (req, res) => {
    try {
      const audioId = req.params.audioId;
      if (!isValidRecordId(audioId) || !req.body?.record) {
        res.status(400).json({ error: 'Invalid audio metadata payload.' });
        return;
      }
      const saved = await supabaseDataService.upsertContentAudioMetadata({
        ...req.body.record,
        id: audioId,
      });
      res.status(200).json({ record: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save audio metadata.' });
    }
  });

  app.patch('/api/supabase/cms/content-audio/:audioId/status', requireReviewer, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.audioId)) {
        res.status(400).json({ error: 'Invalid audio ID.' });
        return;
      }
      await supabaseDataService.updateContentAudioStatus(req.params.audioId, req.body?.status);
      res.status(200).json({ updated: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update audio status.' });
    }
  });

  app.delete('/api/supabase/cms/content-audio/:audioId', requireAdmin, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.audioId)) {
        res.status(400).json({ error: 'Invalid audio ID.' });
        return;
      }
      await supabaseDataService.deleteContentAudioMetadata(req.params.audioId);
      res.status(200).json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete audio metadata.' });
    }
  });

  app.put('/api/supabase/cms/audio-tracks/:trackId', requireEditorial, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.trackId) || !req.body?.track) {
        res.status(400).json({ error: 'Invalid audio track payload.' });
        return;
      }
      const saved = await supabaseDataService.upsertAudioTrack({
        ...req.body.track,
        id: req.params.trackId,
      });
      res.status(200).json({ track: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save audio track.' });
    }
  });

  app.patch('/api/supabase/cms/audio-tracks/:trackId/status', requireReviewer, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.trackId)) {
        res.status(400).json({ error: 'Invalid track ID.' });
        return;
      }
      await supabaseDataService.updateAudioTrackStatus(req.params.trackId, req.body?.status);
      res.status(200).json({ updated: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update track status.' });
    }
  });

  app.put('/api/supabase/cms/users/:uid', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.uid) || !req.body?.entry) {
        res.status(400).json({ error: 'Invalid user directory payload.' });
        return;
      }
      const isAdmin = req.authRole === 'admin';
      const isSelf = req.authUser?.uid === req.params.uid;
      if (!isAdmin && !isSelf) {
        res.status(403).json({ error: 'Access denied. You can only register your own account.' });
        return;
      }
      await supabaseDataService.upsertUserDirectoryEntry({
        ...req.body.entry,
        uid: req.params.uid,
        // Prevent privilege escalation: non-admins can only register themselves with role 'user' and active status
        role: isAdmin ? req.body.entry.role : 'user',
        status: isAdmin ? req.body.entry.status : 'active',
        email: isAdmin ? req.body.entry.email : (req.authUser?.email || req.body.entry.email),
      });
      res.status(200).json({ saved: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save user directory entry.' });
    }
  });

  app.put('/api/supabase/cms/staff-roles/:uid', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.uid)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      await supabaseDataService.assignStaffRole({
        uid: req.params.uid,
        email: String(req.body?.email ?? ''),
        displayName: String(req.body?.displayName ?? ''),
        role: req.body?.role ?? 'user',
        assignedBy: req.authUser?.email || String(req.body?.assignedBy ?? 'admin'),
      });
      res.status(200).json({ saved: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to assign role.' });
    }
  });

  app.patch('/api/supabase/cms/users/:uid/status', requireSecurity, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.uid)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      await supabaseDataService.updateUserAccountStatus(req.params.uid, req.body?.status);
      res.status(200).json({ updated: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update account status.' });
    }
  });

  app.put('/api/supabase/cms/community-posts/:postId', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.postId) || !req.body?.post) {
        res.status(400).json({ error: 'Invalid community post payload.' });
        return;
      }
      const isStaff = Boolean(req.authRole && req.authRole !== 'user');
      const saved = await supabaseDataService.upsertCommunityPost({
        ...req.body.post,
        id: req.params.postId,
        authorId: isStaff ? (req.body.post.authorId ?? req.authUser!.uid) : req.authUser!.uid,
      });
      res.status(200).json({ post: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save community post.' });
    }
  });

  app.patch('/api/supabase/cms/community-posts/:postId/moderate', requireSecurity, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.postId)) {
        res.status(400).json({ error: 'Invalid post ID.' });
        return;
      }
      await supabaseDataService.moderateCommunityPost(req.params.postId, req.body?.moderationStatus);
      res.status(200).json({ updated: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to moderate post.' });
    }
  });

  app.put('/api/supabase/cms/support-tickets/:ticketId', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.ticketId) || !req.body?.ticket) {
        res.status(400).json({ error: 'Invalid support ticket payload.' });
        return;
      }
      const isStaff = Boolean(req.authRole && req.authRole !== 'user');
      const saved = await supabaseDataService.upsertSupportTicket({
        ...req.body.ticket,
        id: req.params.ticketId,
        userId: isStaff ? (req.body.ticket.userId ?? req.authUser!.uid) : req.authUser!.uid,
        userEmail: isStaff ? (req.body.ticket.userEmail ?? req.authUser!.email) : req.authUser!.email,
      });
      res.status(200).json({ ticket: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save support ticket.' });
    }
  });

  app.patch('/api/supabase/cms/support-tickets/:ticketId', requireSecurity, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.ticketId)) {
        res.status(400).json({ error: 'Invalid ticket ID.' });
        return;
      }
      await supabaseDataService.updateSupportTicket(req.params.ticketId, req.body ?? {});
      res.status(200).json({ updated: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update support ticket.' });
    }
  });

  app.post('/api/supabase/cms/audit-logs', requireAnyStaff, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.body?.entry || !isValidRecordId(String(req.body.entry.id ?? ''))) {
        res.status(400).json({ error: 'Invalid audit log payload.' });
        return;
      }
      await supabaseDataService.appendAuditLog({
        ...req.body.entry,
        actorUid: req.authUser?.uid ?? req.body.entry.actorUid,
        actorEmail: req.authUser?.email || req.body.entry.actorEmail,
      });
      res.status(201).json({ saved: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save audit log.' });
    }
  });

  app.put('/api/supabase/cms/sources-rights/:recordId', requireEditorial, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.recordId) || !req.body?.record) {
        res.status(400).json({ error: 'Invalid source/rights payload.' });
        return;
      }
      const saved = await supabaseDataService.upsertSourceRight({
        ...req.body.record,
        id: req.params.recordId,
      });
      res.status(200).json({ record: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save source record.' });
    }
  });

  app.put('/api/supabase/cms/system-settings', requireAdmin, async (req, res) => {
    try {
      if (!req.body?.settings) {
        res.status(400).json({ error: 'Invalid system settings payload.' });
        return;
      }
      const saved = await supabaseDataService.upsertSystemSettings(req.body.settings);
      res.status(200).json({ settings: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save system settings.' });
    }
  });

  // Reader Private Sync Endpoints (Replaces Firestore /users/{uid}/*) — Owner or Admin/Security only
  app.get('/api/supabase/user/:uid/state', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      const payload = await supabaseDataService.getUserCloudState(req.params.uid);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load reader cloud state.' });
    }
  });

  app.put('/api/supabase/user/:uid/profile', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      const profile = await supabaseDataService.upsertUserProfile(req.params.uid, req.body ?? {});
      res.status(200).json({ profile });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save reader profile.' });
    }
  });

  app.put('/api/supabase/user/:uid/notes/:noteId', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      const note = await supabaseDataService.upsertUserNote(req.params.uid, {
        id: req.params.noteId,
        clauseKey: String(req.body?.clauseKey ?? ''),
        bookId: String(req.body?.bookId ?? ''),
        chapterId: String(req.body?.chapterId ?? ''),
        clauseId: String(req.body?.clauseId ?? ''),
        content: String(req.body?.content ?? ''),
      });
      res.status(200).json({ note });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save note.' });
    }
  });

  app.delete('/api/supabase/user/:uid/notes/:noteId', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      await supabaseDataService.deleteUserNote(req.params.uid, req.params.noteId);
      res.status(200).json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete note.' });
    }
  });

  app.put('/api/supabase/user/:uid/annotations/:annId', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      await supabaseDataService.upsertUserAnnotation(req.params.uid, {
        id: req.params.annId,
        clauseKey: String(req.body?.clauseKey ?? ''),
        bookId: String(req.body?.bookId ?? ''),
        chapterId: String(req.body?.chapterId ?? ''),
        clauseId: String(req.body?.clauseId ?? ''),
        kind: req.body?.kind === 'bookmark' ? 'bookmark' : 'highlight',
        color: req.body?.color ?? 'none',
      });
      res.status(200).json({ saved: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save annotation.' });
    }
  });

  app.delete('/api/supabase/user/:uid/annotations/:annId', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      await supabaseDataService.deleteUserAnnotation(req.params.uid, req.params.annId);
      res.status(200).json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete annotation.' });
    }
  });

  app.post('/api/supabase/user/:uid/custom-books/:bookId', requireOwnerOrStaff('uid'), async (req, res) => {
    try {
      if (!req.body?.book) {
        res.status(400).json({ error: 'Book payload required.' });
        return;
      }
      const saved = await supabaseDataService.upsertUserCustomBook(req.params.uid, {
        ...req.body.book,
        id: req.params.bookId,
      });
      res.status(201).json({ book: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save custom book.' });
    }
  });

  // =========================================================================
  // DAILY CONSTITUTION SPOTLIGHT, VIDEO/AUDIO STREAMING & CMS NOTIFICATIONS
  // =========================================================================
  const PUBLIC_MEDIA_DIR = path.resolve(__dirname, 'public', 'media');
  app.use(
    '/media',
    express.static(PUBLIC_MEDIA_DIR, {
      acceptRanges: true,
      maxAge: '7d',
    })
  );

  // Mobile Studio Screen — Today's Auto-Rendered Spotlight
  app.get('/api/spotlights/today', async (_req, res) => {
    try {
      const payload = await spotlightStore.getTodaySpotlight(new Date());
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load today’s spotlight.',
      });
    }
  });

  // List all Daily Spotlights (CMS + Mobile history)
  app.get('/api/spotlights', async (_req, res) => {
    try {
      const spotlights = await spotlightStore.listSpotlights();
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ spotlights });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list daily spotlights.',
      });
    }
  });

  // Create or update a Daily Spotlight + ordered frames from CMS
  app.put('/api/spotlights/:spotlightId', requireEditorial, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.spotlightId)) {
        res.status(400).json({ error: 'Invalid spotlight ID.' });
        return;
      }
      const spotlight = await spotlightStore.upsertSpotlight({
        ...(req.body?.spotlight ?? req.body ?? {}),
        id: req.params.spotlightId,
      });
      res.status(200).json({ spotlight });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save daily spotlight.',
      });
    }
  });

  app.post('/api/spotlights', requireEditorial, async (req, res) => {
    try {
      const spotlight = await spotlightStore.upsertSpotlight(req.body?.spotlight ?? req.body ?? {});
      res.status(201).json({ spotlight });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create daily spotlight.',
      });
    }
  });

  app.delete('/api/spotlights/:spotlightId', requireAdmin, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.spotlightId)) {
        res.status(400).json({ error: 'Invalid spotlight ID.' });
        return;
      }
      const result = await spotlightStore.softDeleteSpotlight(req.params.spotlightId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Spotlight not found.',
      });
    }
  });

  // Upload Video, Audio, or Image for Spotlight Frames -> Supabase S3 ("Constitution Files")
  app.post('/api/spotlights/media/upload', requireEditorial, mediaUploadLimiter, express.json({ limit: '65mb' }), prototypePollutionGuardMiddleware, async (req, res) => {
    try {
      const uploaded = await spotlightStore.saveUploadedMedia({
        spotlightId: typeof req.body?.spotlightId === 'string' ? req.body.spotlightId : undefined,
        frameId: typeof req.body?.frameId === 'string' ? req.body.frameId : undefined,
        originalFilename: String(req.body?.originalFilename ?? 'spotlight-media.mp4'),
        mimeType: String(req.body?.mimeType ?? ''),
        base64Data: String(req.body?.base64Data ?? ''),
      });
      res.status(201).json(uploaded);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Media upload failed.',
      });
    }
  });

  // Stream uploaded or sample Spotlight Video/Audio with HTTP 206 Range support
  app.get('/api/spotlights/media/:assetId', async (req, res) => {
    try {
      const file = await spotlightStore.readMediaAsset(req.params.assetId);
      if (!file) {
        res.status(404).json({ error: 'Spotlight media asset not found.' });
        return;
      }

      const total = file.buffer.byteLength;
      const rangeHeader = req.headers.range;
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
          if (start >= 0 && start <= end && end < total) {
            const chunk = file.buffer.subarray(start, end + 1);
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
            res.setHeader('Content-Length', String(chunk.byteLength));
            res.send(chunk);
            return;
          }
        }
      }

      res.setHeader('Content-Length', String(total));
      res.status(200).send(file.buffer);
    } catch {
      res.status(500).json({ error: 'Unable to stream spotlight media asset.' });
    }
  });

  // CMS Notification Endpoints (12:00 AM Midnight & 06:00 AM Daily Spotlight Reminders)
  app.get('/api/cms/notifications', requireAnyStaff, async (_req, res) => {
    try {
      const notifications = await spotlightStore.listNotifications(new Date());
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ notifications });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load CMS notifications.',
      });
    }
  });

  app.post('/api/cms/notifications/trigger-daily', requireAnyStaff, async (req, res) => {
    try {
      const slot = req.body?.slot === '06:00' ? '06:00' : '00:00';
      const notification = await spotlightStore.triggerReminderNow(slot, new Date());
      res.status(201).json({ notification });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to trigger daily reminder.',
      });
    }
  });

  app.post('/api/cms/notifications/read-all', requireAnyStaff, async (_req, res) => {
    try {
      await spotlightStore.markAllNotificationsRead();
      res.status(200).json({ updated: true });
    } catch {
      res.status(500).json({ error: 'Failed to mark notifications read.' });
    }
  });

  app.post('/api/cms/notifications/:notifId/read', requireAnyStaff, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.notifId)) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }
      const notification = await spotlightStore.markNotificationRead(req.params.notifId);
      res.status(200).json({ notification });
    } catch {
      res.status(500).json({ error: 'Failed to mark notification read.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Dynamic Plans, 2-Level Categories & User Progress Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/plans/bootstrap', attachOptionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const isVerifiedStaff = Boolean(req.authRole && req.authRole !== 'user');
      const includeDrafts = isVerifiedStaff && req.query.includeDrafts === 'true';
      const payload = await plansStore.getBootstrap(includeDrafts);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load plans catalog.',
      });
    }
  });

  app.get('/api/plans/categories', async (req, res) => {
    try {
      const includeInactive = req.query.includeInactive !== 'false';
      const categories = await plansStore.listCategories(includeInactive);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ categories });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load plan categories.',
      });
    }
  });

  app.post('/api/plans/categories/reorder', requireEditorial, async (req, res) => {
    try {
      const orderedIds = Array.isArray(req.body?.orderedIds)
        ? req.body.orderedIds.map((v: unknown) => String(v))
        : [];
      const categories = await plansStore.reorderCategories(orderedIds);
      res.status(200).json({ categories });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to reorder categories.',
      });
    }
  });

  app.post('/api/plans/categories', requireEditorial, async (req, res) => {
    try {
      const category = await plansStore.upsertCategory(req.body?.category ?? req.body ?? {});
      res.status(201).json({ category });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create plan category.',
      });
    }
  });

  app.put('/api/plans/categories/:categoryId', requireEditorial, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.categoryId)) {
        res.status(400).json({ error: 'Invalid category ID.' });
        return;
      }
      const category = await plansStore.upsertCategory({
        ...(req.body?.category ?? req.body ?? {}),
        id: req.params.categoryId,
      });
      res.status(200).json({ category });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update plan category.',
      });
    }
  });

  app.delete('/api/plans/categories/:categoryId', requireAdmin, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.categoryId)) {
        res.status(400).json({ error: 'Invalid category ID.' });
        return;
      }
      const result = await plansStore.deleteCategory(req.params.categoryId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Category not found.',
      });
    }
  });

  app.post('/api/plans/media/upload', requireEditorial, mediaUploadLimiter, express.json({ limit: '65mb' }), prototypePollutionGuardMiddleware, async (req, res) => {
    try {
      const uploaded = await plansStore.saveUploadedMedia({
        planId: typeof req.body?.planId === 'string' ? req.body.planId : undefined,
        originalFilename: String(req.body?.originalFilename ?? 'plan-media.mp4'),
        mimeType: String(req.body?.mimeType ?? ''),
        base64Data: String(req.body?.base64Data ?? ''),
      });
      res.status(201).json(uploaded);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Plan media upload failed.',
      });
    }
  });

  app.get('/api/plans/media/:assetId', async (req, res) => {
    try {
      const file = await plansStore.readMediaAsset(req.params.assetId);
      if (!file) {
        res.status(404).json({ error: 'Plan media asset not found.' });
        return;
      }
      const total = file.buffer.byteLength;
      const rangeHeader = req.headers.range;
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
          if (start >= 0 && start <= end && end < total) {
            const chunk = file.buffer.subarray(start, end + 1);
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
            res.setHeader('Content-Length', String(chunk.byteLength));
            res.send(chunk);
            return;
          }
        }
      }

      res.setHeader('Content-Length', String(total));
      res.status(200).send(file.buffer);
    } catch {
      res.status(500).json({ error: 'Unable to stream plan media asset.' });
    }
  });

  app.get('/api/plans/user/:userId/state', requireOwnerOrStaff('userId'), async (req, res) => {
    try {
      const state = await plansStore.getUserPlanState(req.params.userId);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load user plan state.',
      });
    }
  });

  app.post('/api/plans/user/:userId/subscribe', requireOwnerOrStaff('userId'), async (req, res) => {
    try {
      const subscription = await plansStore.upsertSubscription({
        userId: req.params.userId,
        planId: String(req.body?.planId ?? ''),
        studyMode: req.body?.studyMode === 'group' ? 'group' : req.body?.studyMode === 'solo' ? 'solo' : undefined,
        visibleToFriends:
          typeof req.body?.visibleToFriends === 'boolean' ? req.body.visibleToFriends : undefined,
        isSaved: typeof req.body?.isSaved === 'boolean' ? req.body.isSaved : undefined,
        status: req.body?.status === 'completed' ? 'completed' : req.body?.status === 'active' ? 'active' : undefined,
        rating: typeof req.body?.rating === 'number' ? req.body.rating : undefined,
        reviewText: typeof req.body?.reviewText === 'string' ? req.body.reviewText : undefined,
      });
      res.status(200).json({ subscription });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update plan subscription.',
      });
    }
  });

  app.post('/api/plans/user/:userId/progress', requireOwnerOrStaff('userId'), async (req, res) => {
    try {
      const progress = await plansStore.setPlanItemProgress({
        userId: req.params.userId,
        planId: String(req.body?.planId ?? ''),
        planDayId: String(req.body?.planDayId ?? ''),
        planDayItemId: String(req.body?.planDayItemId ?? ''),
        isCompleted: Boolean(req.body?.isCompleted ?? true),
      });
      res.status(200).json({ progress });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update plan item progress.',
      });
    }
  });

  app.get('/api/plans', attachOptionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const isVerifiedStaff = Boolean(req.authRole && req.authRole !== 'user');
      const includeDrafts = isVerifiedStaff && req.query.includeDrafts !== 'false';
      const plans = await plansStore.listPlans(includeDrafts);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ plans });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list plans.',
      });
    }
  });

  app.get('/api/plans/:planId', async (req, res) => {
    try {
      if (!isValidRecordId(req.params.planId)) {
        res.status(400).json({ error: 'Invalid plan ID.' });
        return;
      }
      const plan = await plansStore.getPlanById(req.params.planId);
      if (!plan) {
        res.status(404).json({ error: 'Plan not found.' });
        return;
      }
      res.status(200).json({ plan });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load plan.',
      });
    }
  });

  app.post('/api/plans', requireEditorial, async (req, res) => {
    try {
      const plan = await plansStore.upsertPlan(req.body?.plan ?? req.body ?? {});
      res.status(201).json({ plan });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create plan.',
      });
    }
  });

  app.put('/api/plans/:planId', requireEditorial, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.planId)) {
        res.status(400).json({ error: 'Invalid plan ID.' });
        return;
      }
      const plan = await plansStore.upsertPlan({
        ...(req.body?.plan ?? req.body ?? {}),
        id: req.params.planId,
      });
      res.status(200).json({ plan });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save plan.',
      });
    }
  });

  app.patch('/api/plans/:planId/review', requireReviewer, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isValidRecordId(req.params.planId)) {
        res.status(400).json({ error: 'Invalid plan ID.' });
        return;
      }
      const plan = await plansStore.reviewPlan(req.params.planId, {
        status: req.body?.status,
        reviewNotes: req.body?.reviewNotes,
        reviewedByEmail: req.authUser?.email || req.body?.reviewedByEmail,
      });
      res.status(200).json({ plan });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to review plan.',
      });
    }
  });

  app.delete('/api/plans/:planId', requireAdmin, async (req, res) => {
    try {
      if (!isValidRecordId(req.params.planId)) {
        res.status(400).json({ error: 'Invalid plan ID.' });
        return;
      }
      const result = await plansStore.deletePlan(req.params.planId);
      res.status(200).json(result);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Plan not found.',
      });
    }
  });

  // OpenRouter Server-Side Proxy (uses process.env.OPENROUTER_API_KEY)
  app.get('/api/openrouter/status', (_req, res) => {
    res.status(200).json(getOpenRouterStatus());
  });

  app.post('/api/openrouter/chat', aiQuotaLimiter, async (req, res) => {
    const validated = validateOpenRouterChatPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const originHeader =
      typeof req.headers.origin === 'string'
        ? req.headers.origin
        : typeof req.headers.referer === 'string'
          ? req.headers.referer
          : undefined;
    const result = await callOpenRouterChat(validated.value, originHeader);
    res.status(result.status).json(result.body);
  });

  // OpenRouter Live Voice Search (grounds spoken reply in real in-app books, articles, sections & case laws)
  app.post('/api/openrouter/voice-search', aiQuotaLimiter, async (req, res) => {
    const validated = validateOpenRouterVoiceSearchPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const originHeader =
      typeof req.headers.origin === 'string'
        ? req.headers.origin
        : typeof req.headers.referer === 'string'
          ? req.headers.referer
          : undefined;
    const result = await callOpenRouterVoiceSearch(validated.value, originHeader);
    res.status(result.status).json(result.body);
  });

  // Direct in-app search API for Live Voice Mode & instant lookups
  app.get('/api/app-search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
    const limitRaw = Number(req.query.limit ?? 8);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(20, limitRaw)) : 8;
    const results = await searchAllAppContentOnServer(query || 'available books', limit);
    res.status(200).json({ query, results });
  });

  // Gemini 3.5 Transcribe Server-Side Audio Transcription (uses process.env.GEMINI_API_KEY)
  app.post('/api/gemini/transcribe', aiQuotaLimiter, async (req, res) => {
    const validated = validateTranscribePayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const result = await transcribeAudioWithGemini(validated.value);
    res.status(result.status).json(result.body);
  });

  // Strict JSON 404 for unknown /api/* routes (including removed legacy /api/ott/* and /api/tts)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      error: 'API route not found. All catalog, audio, delta-sync, and Supabase endpoints are served under /api/books-structures/* and /api/supabase/*.',
    });
  });

  // Frontend Vite middleware in dev OR built static assets in prod
  if (!isProduction) {
    // Serve a zero-WebSocket /@vite/client shim when HMR is disabled so the browser
    // never attempts an unreachable HMR WebSocket connection in the Cloud Run iframe.
    app.get('/@vite/client', (_req, res) => {
      res.status(200).type('application/javascript').send(`
export class ErrorOverlay extends HTMLElement {}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function updateStyle(id, content) {
  let style = document.querySelector('style[data-vite-dev-id="' + CSS.escape(id) + '"]');
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = document.querySelector('style[data-vite-dev-id="' + CSS.escape(id) + '"]');
  if (style) style.remove();
}
export function injectQuery(url) {
  return url;
}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', async (_req, res) => {
      try {
        const html = await fs.readFile(path.join(distDir, 'index.html'), 'utf-8');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch {
        res.status(404).send('App build not found.');
      }
    });
  }

  // Evaluate Today's Spotlight Auto-Render & 12:00 AM / 06:00 AM CMS Notification Schedule on boot and every 60s
  void spotlightStore.ensureDailyScheduleEvaluated(new Date()).catch(() => {});
  setInterval(() => {
    void spotlightStore.ensureDailyScheduleEvaluated(new Date()).catch(() => {});
  }, 60_000).unref();

  const server = http.createServer(app);
  attachGeminiLiveWebSocketServer(server);

  server.listen(PORT, HOST, () => {
    console.log(`The Constitution & Law full-stack server running at http://${HOST}:${PORT}`);
  });
}

void startServer();
