import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  CmsBook,
  ContentAudioMetadataRecord,
  DailySpotlightRecord,
  ModerationCommunityPost,
  PlanCategoryRecord,
  PlanDayItemRecord,
  PlanDayRecord,
  PlansBootstrapPayload,
  SpotlightFrameRecord,
  StudyPlanRecord,
} from '../types/backend';
import type {
  ContentNode,
  ContentNodeType,
  OttAudioAsset,
  OttAudioBlockRole,
  OttAudioEntityType,
  OttBookEdition,
  OttMasterBook,
  OttMasterBookWithEditions,
} from '../types/ott';
import { sanitizeContentAudioMetadataRecord } from '../utils/contentAudioMetadata';
import {
  type UploadedContentAudioResult,
  uploadAudioFileForContentNode,
} from '../utils/contentAudioUploadClient';

export const SUPABASE_AUDIO_BUCKET = 'Constitution Files';

export interface SupabaseStorageFileOptions {
  cacheControl?: string;
  contentType?: string;
  upsert?: boolean;
}

export interface SupabaseStorageUploadResult {
  data: {
    id?: string;
    path: string;
    fullPath: string;
    publicUrl: string;
    bucket: string;
  } | null;
  error: { message: string } | null;
}

let cachedBrowserClient: SupabaseClient | null = null;
let cachedSignature = '';
let runtimeOverrideConfig: { url: string; anonKey: string; audioBucket?: string } | null = null;
let inflightConfigFetch: Promise<SupabaseClient | null> | null = null;
let browserSupabaseUnreachableUntil = 0;
let configFetchedUnavailableUntil = 0;

const BROWSER_SUPABASE_TIMEOUT_MS = 3500;
const BROWSER_SUPABASE_COOLDOWN_MS = 120_000;

function isBrowserSupabaseUnavailable(): boolean {
  return browserSupabaseUnreachableUntil > Date.now();
}

function markBrowserSupabaseUnreachable(): void {
  browserSupabaseUnreachableUntil = Date.now() + BROWSER_SUPABASE_COOLDOWN_MS;
}

const resilientBrowserSupabaseFetch: typeof fetch = async (input, init) => {
  if (isBrowserSupabaseUnavailable()) {
    throw new Error('Supabase browser endpoint temporarily unavailable');
  }
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), BROWSER_SUPABASE_TIMEOUT_MS);
  try {
    const res = await fetch(input, { ...init, signal: controller.signal });
    browserSupabaseUnreachableUntil = 0;
    return res;
  } catch (err) {
    markBrowserSupabaseUnreachable();
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

function readViteEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.[key] ?? '').trim();
  } catch {
    return '';
  }
}

export function setSupabaseBrowserConfig(
  config: { url: string; anonKey: string; audioBucket?: string } | null
): void {
  browserSupabaseUnreachableUntil = 0;
  configFetchedUnavailableUntil = 0;
  if (!config || !config.url.trim() || !config.anonKey.trim()) {
    runtimeOverrideConfig = null;
    cachedBrowserClient = null;
    cachedSignature = '';
    return;
  }
  runtimeOverrideConfig = {
    url: config.url.trim(),
    anonKey: config.anonKey.trim(),
    audioBucket: config.audioBucket?.trim() || undefined,
  };
}

export function getSupabaseAudioBucket(): string {
  return (
    runtimeOverrideConfig?.audioBucket ||
    readViteEnv('VITE_SUPABASE_S3_BUCKET') ||
    SUPABASE_AUDIO_BUCKET
  );
}

export function getSupabaseBrowserConfig(): { url: string; anonKey: string } {
  const envUrl = readViteEnv('VITE_SUPABASE_URL');
  const envAnonKey =
    readViteEnv('VITE_SUPABASE_ANON_KEY') || readViteEnv('VITE_SUPABASE_PUBLISHABLE_KEY');
  const url = envUrl || runtimeOverrideConfig?.url || '';
  const anonKey = envAnonKey || runtimeOverrideConfig?.anonKey || '';
  return { url, anonKey };
}

export function isSupabaseBrowserConfigured(): boolean {
  if (isBrowserSupabaseUnavailable()) return false;
  const { url, anonKey } = getSupabaseBrowserConfig();
  return Boolean(url && anonKey && url.startsWith('https://'));
}

/**
 * Initializes and returns the browser-safe `@supabase/supabase-js` client using
 * public `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` or runtime public config
 * hydrated from `/api/supabase/public-config` (protected by RLS).
 * Private `service_role` and S3 secret keys stay strictly on the server.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (isBrowserSupabaseUnavailable()) {
    return null;
  }
  const { url, anonKey } = getSupabaseBrowserConfig();
  if (!url || !anonKey || !url.startsWith('https://')) {
    return null;
  }
  const sig = `${url}|${anonKey.slice(0, 12)}|${anonKey.length}`;
  if (cachedBrowserClient && cachedSignature === sig) {
    return cachedBrowserClient;
  }
  cachedBrowserClient = createClient(url, anonKey, {
    global: {
      fetch: resilientBrowserSupabaseFetch,
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedSignature = sig;
  return cachedBrowserClient;
}

let serverReachabilityCheckedUntil = 0;

/**
 * Hydrates public Supabase browser credentials asynchronously from `/api/supabase/public-config`
 * (and verifies reachability before issuing direct PostgREST queries so offline/sandboxed
 * environments seamlessly use the Express `/api/*` endpoints without console network errors).
 */
export async function initSupabaseBrowserClient(): Promise<SupabaseClient | null> {
  if (isBrowserSupabaseUnavailable() || configFetchedUnavailableUntil > Date.now()) {
    return null;
  }
  const existing = getSupabaseBrowserClient();
  if (existing && (runtimeOverrideConfig || serverReachabilityCheckedUntil > Date.now())) {
    return existing;
  }
  if (typeof fetch !== 'function' || typeof window === 'undefined') {
    return existing;
  }

  if (!inflightConfigFetch) {
    inflightConfigFetch = (async () => {
      try {
        const res = await fetch('/api/supabase/public-config', { cache: 'no-store' });
        if (!res.ok) {
          configFetchedUnavailableUntil = Date.now() + BROWSER_SUPABASE_COOLDOWN_MS;
          return null;
        }
        const json = (await res.json()) as {
          configured?: boolean;
          url?: string;
          anonKey?: string;
          audioBucket?: string;
        };
        if (json.configured && json.url && json.anonKey) {
          serverReachabilityCheckedUntil = Date.now() + BROWSER_SUPABASE_COOLDOWN_MS;
          setSupabaseBrowserConfig({
            url: json.url,
            anonKey: json.anonKey,
            audioBucket: json.audioBucket,
          });
          return getSupabaseBrowserClient();
        }
        markBrowserSupabaseUnreachable();
        configFetchedUnavailableUntil = Date.now() + BROWSER_SUPABASE_COOLDOWN_MS;
        return null;
      } catch {
        markBrowserSupabaseUnreachable();
        configFetchedUnavailableUntil = Date.now() + BROWSER_SUPABASE_COOLDOWN_MS;
        return null;
      } finally {
        inflightConfigFetch = null;
      }
    })();
  }
  return inflightConfigFetch;
}

export function mapMasterBookRow(row: Record<string, unknown>): OttMasterBook {
  return {
    id: String(row.id ?? ''),
    slug: String(row.slug ?? ''),
    bookType:
      row.book_type === 'general_law' || row.book_type === 'biography'
        ? row.book_type
        : 'constitutional',
    canonicalTitle: String(row.canonical_title ?? ''),
    jurisdiction: String(row.jurisdiction ?? 'Republic of India'),
    enactmentYear: String(row.enactment_year ?? '1950'),
    coverImageUrl: typeof row.cover_image_url === 'string' ? row.cover_image_url : undefined,
    coverTone:
      row.cover_tone === 'sapphire' ||
      row.cover_tone === 'slate' ||
      row.cover_tone === 'emerald' ||
      row.cover_tone === 'amber' ||
      row.cover_tone === 'obsidian'
        ? row.cover_tone
        : 'cobalt',
    glossaryTerms: Array.isArray(row.glossary_json) ? row.glossary_json : [],
    versionNumber: Number(row.version_number ?? 1),
    isDeleted: Boolean(row.is_deleted),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function mapBookEditionRow(row: Record<string, unknown>): OttBookEdition {
  const descriptionAudio =
    typeof row.description_audio_url === 'string' && row.description_audio_url
      ? row.description_audio_url
      : typeof row.audio_url === 'string' && row.audio_url
        ? row.audio_url
        : undefined;
  return {
    id: String(row.id ?? ''),
    masterBookId: String(row.master_book_id ?? ''),
    languageCode: String(row.language_code ?? 'en'),
    languageName: String(row.language_name ?? 'English'),
    nativeLanguageName: String(row.native_language_name ?? 'English'),
    title: String(row.title ?? ''),
    subtitle: String(row.subtitle ?? ''),
    description: String(row.description ?? ''),
    descriptionAudioUrl: descriptionAudio,
    coverImageUrl:
      typeof row.cover_image_url === 'string' && row.cover_image_url
        ? row.cover_image_url
        : undefined,
    narratorName: String(row.narrator_name ?? ''),
    status:
      row.status === 'draft' || row.status === 'in_review' || row.status === 'archived'
        ? row.status
        : 'published',
    versionNumber: Number(row.version_number ?? 1),
    isDeleted: Boolean(row.is_deleted),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function mapContentNodeRow(row: Record<string, unknown>): ContentNode {
  const rawType = row.node_type;
  const nodeType: ContentNodeType =
    rawType === 'chapter' || rawType === 'section' || rawType === 'topic' ? rawType : 'article';
  const primaryAudioUrl =
    typeof row.audio_url === 'string' && row.audio_url ? row.audio_url : undefined;
  return {
    id: String(row.id ?? ''),
    editionId: String(row.edition_id ?? ''),
    parentNodeId:
      typeof row.parent_node_id === 'string' && row.parent_node_id ? row.parent_node_id : null,
    nodeType,
    nodeOrder: Number(row.node_order ?? 1),
    nodeNumber: String(row.node_number ?? ''),
    title: String(row.title ?? ''),
    definition: String(row.definition ?? ''),
    purposeBackground: String(row.purpose_background ?? ''),
    deepExplanation: String(row.deep_explanation ?? ''),
    practicalExamples: String(row.practical_examples ?? ''),
    estimatedMinutes: Number(row.estimated_minutes ?? 5),
    overviewAudioUrl:
      typeof row.overview_audio_url === 'string' && row.overview_audio_url
        ? row.overview_audio_url
        : nodeType === 'chapter'
          ? primaryAudioUrl
          : undefined,
    definitionAudioUrl:
      typeof row.definition_audio_url === 'string' && row.definition_audio_url
        ? row.definition_audio_url
        : undefined,
    purposeAudioUrl:
      typeof row.purpose_audio_url === 'string' && row.purpose_audio_url
        ? row.purpose_audio_url
        : undefined,
    explanationAudioUrl:
      typeof row.explanation_audio_url === 'string' && row.explanation_audio_url
        ? row.explanation_audio_url
        : undefined,
    examplesAudioUrl:
      typeof row.examples_audio_url === 'string' && row.examples_audio_url
        ? row.examples_audio_url
        : undefined,
    fullAudioUrl:
      typeof row.full_audio_url === 'string' && row.full_audio_url
        ? row.full_audio_url
        : nodeType !== 'chapter'
          ? primaryAudioUrl
          : undefined,
    audioDurationSec: Number(row.audio_duration_sec ?? 0),
    versionNumber: Number(row.version_number ?? 1),
    isDeleted: Boolean(row.is_deleted),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function mapAudioAssetRow(row: Record<string, unknown>): OttAudioAsset {
  return {
    id: String(row.id ?? ''),
    entityType: (row.entity_type as OttAudioEntityType) || 'legal_unit',
    entityId: String(row.entity_id ?? ''),
    blockRole: (row.block_role as OttAudioBlockRole) || 'unit_full',
    originalFilename: String(row.original_filename ?? row.file_name ?? ''),
    s3Bucket: typeof row.s3_bucket === 'string' && row.s3_bucket ? row.s3_bucket : undefined,
    s3Key: typeof row.s3_key === 'string' && row.s3_key ? row.s3_key : undefined,
    storageUrl: String(row.storage_url ?? row.audio_url ?? ''),
    publicUrl: typeof row.public_url === 'string' && row.public_url ? row.public_url : undefined,
    mimeType: String(row.mime_type ?? 'audio/wav'),
    byteSize: Number(row.byte_size ?? 0),
    durationSec: Number(row.duration_sec ?? 0),
    sha256Checksum: String(row.sha256_checksum ?? ''),
    uploadedByUid: String(row.uploaded_by_uid ?? 'cms-admin'),
    createdAt: String(row.created_at ?? ''),
  };
}

/**
 * Fetches Master Books via Supabase PostgREST (`master_books`) when browser credentials
 * are configured, falling back seamlessly to `/api/books-structures/master-books`.
 */
export async function fetchMasterBooksFromSupabase(): Promise<OttMasterBook[]> {
  const client = await initSupabaseBrowserClient();
  if (client) {
    const { data, error } = await client
      .from('master_books')
      .select('*')
      .eq('is_deleted', false)
      .order('created_at', { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => mapMasterBookRow(row as Record<string, unknown>));
    }
  }

  const res = await fetch('/api/books-structures/master-books', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch master books (${res.status}).`);
  }
  const json = (await res.json()) as { masterBooks?: OttMasterBookWithEditions[] };
  return Array.isArray(json.masterBooks) ? json.masterBooks : [];
}

/**
 * Fetches Book Editions via Supabase PostgREST (`book_editions`), optionally filtered by
 * `master_book_id`, falling back to `/api/books-structures/master-books`.
 */
export async function fetchBookEditionsFromSupabase(
  masterBookId?: string
): Promise<OttBookEdition[]> {
  const client = await initSupabaseBrowserClient();
  if (client) {
    let query = client
      .from('book_editions')
      .select('*')
      .eq('is_deleted', false)
      .order('created_at', { ascending: true });
    if (masterBookId) {
      query = query.eq('master_book_id', masterBookId);
    }
    const { data, error } = await query;
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => mapBookEditionRow(row as Record<string, unknown>));
    }
  }

  const res = await fetch('/api/books-structures/master-books', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch book editions (${res.status}).`);
  }
  const json = (await res.json()) as { masterBooks?: OttMasterBookWithEditions[] };
  const allEditions = (json.masterBooks ?? []).flatMap((mb) => mb.editions ?? []);
  return masterBookId
    ? allEditions.filter((ed) => ed.masterBookId === masterBookId)
    : allEditions;
}

/**
 * Fetches unified `content_nodes` (chapters, articles, sections, topics) for an edition
 * via Supabase PostgREST, falling back to `/api/books-structures/editions/:editionId/content-nodes`.
 */
export async function fetchContentNodesFromSupabase(
  editionId: string,
  options?: { nodeType?: ContentNodeType; includeDeleted?: boolean }
): Promise<ContentNode[]> {
  const client = await initSupabaseBrowserClient();
  if (client) {
    let query = client
      .from('content_nodes')
      .select('*')
      .eq('edition_id', editionId)
      .order('node_order', { ascending: true });
    if (!options?.includeDeleted) {
      query = query.eq('is_deleted', false);
    }
    if (options?.nodeType) {
      query = query.eq('node_type', options.nodeType);
    }
    const { data, error } = await query;
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => mapContentNodeRow(row as Record<string, unknown>));
    }
  }

  const params = new URLSearchParams();
  if (options?.includeDeleted) params.set('includeDeleted', 'true');
  if (options?.nodeType) params.set('nodeType', options.nodeType);
  const qs = params.toString();
  const res = await fetch(
    `/api/books-structures/editions/${encodeURIComponent(editionId)}/content-nodes${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch content nodes (${res.status}).`);
  }
  const json = (await res.json()) as { contentNodes?: ContentNode[] };
  return Array.isArray(json.contentNodes) ? json.contentNodes : [];
}

/**
 * Fetches bound S3 audio asset records via Supabase PostgREST (`audio_assets`).
 */
export async function fetchAudioAssetsFromSupabase(
  entityId?: string
): Promise<OttAudioAsset[]> {
  const client = await initSupabaseBrowserClient();
  if (client) {
    let query = client
      .from('audio_assets')
      .select('*')
      .eq('is_deleted', false)
      .order('created_at', { ascending: false });
    if (entityId) {
      query = query.eq('entity_id', entityId);
    }
    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      return data.map((row) => mapAudioAssetRow(row as Record<string, unknown>));
    }
  }
  return [];
}

/**
 * Queries public CMS collections (`cms_books`, `content_audio_metadata`, `community_posts`)
 * directly via the Supabase PostgREST client (RLS-protected public read policies).
 */
export async function fetchPublicCmsCatalogViaPostgrest(): Promise<{
  cmsBooks: CmsBook[];
  contentAudioMetadata: ContentAudioMetadataRecord[];
  communityPosts: ModerationCommunityPost[];
} | null> {
  const client = await initSupabaseBrowserClient();
  if (!client) return null;

  try {
    const [booksRes, audioMetaRes, postsRes] = await Promise.all([
      client.from('cms_books').select('*').order('updated_at', { ascending: false }),
      client.from('content_audio_metadata').select('*').order('updated_at', { ascending: false }),
      client.from('community_posts').select('*').order('created_at', { ascending: false }),
    ]);

    const cmsBooks: CmsBook[] = Array.isArray(booksRes.data)
      ? booksRes.data.map((r) => ({
          id: String(r.id ?? ''),
          shortTitle: String(r.short_title ?? ''),
          title: (r.title ?? { en: '' }) as CmsBook['title'],
          subtitle: (r.subtitle ?? { en: '' }) as CmsBook['subtitle'],
          jurisdiction: String(r.jurisdiction ?? 'Republic of India'),
          year: String(r.year ?? '1950'),
          category: (r.category ?? 'constitutions') as CmsBook['category'],
          coverTone: (r.cover_tone ?? 'cobalt') as CmsBook['coverTone'],
          coverImage: typeof r.cover_image === 'string' && r.cover_image ? r.cover_image : undefined,
          status: (r.status ?? 'published') as CmsBook['status'],
          sourceAttribution: String(r.source_attribution ?? ''),
          rightsLicense: String(r.rights_license ?? ''),
          chapters: Array.isArray(r.chapters) ? (r.chapters as CmsBook['chapters']) : [],
          createdByUid: String(r.created_by_uid ?? 'seed-admin'),
          createdByEmail: String(r.created_by_email ?? ''),
          reviewedByEmail: String(r.reviewed_by_email ?? ''),
          reviewNotes: String(r.review_notes ?? ''),
          createdAt: String(r.created_at ?? ''),
          updatedAt: String(r.updated_at ?? ''),
        }))
      : [];

    const contentAudioMetadata: ContentAudioMetadataRecord[] = Array.isArray(audioMetaRes.data)
      ? audioMetaRes.data.map((r) =>
          sanitizeContentAudioMetadataRecord({
            id: String(r.id ?? ''),
            contentSource: r.content_source as ContentAudioMetadataRecord['contentSource'],
            bookId: String(r.book_id ?? ''),
            bookTitle: String(r.book_title ?? ''),
            editionId: String(r.edition_id ?? ''),
            chapterId: String(r.chapter_id ?? ''),
            chapterTitle: String(r.chapter_title ?? ''),
            contentNodeId: String(r.content_node_id ?? ''),
            contentNodeType: r.content_node_type as ContentAudioMetadataRecord['contentNodeType'],
            contentNodeNumber: String(r.content_node_number ?? ''),
            contentNodeTitle: String(r.content_node_title ?? ''),
            blockRole: r.block_role as ContentAudioMetadataRecord['blockRole'],
            language: r.language as ContentAudioMetadataRecord['language'],
            narrator: String(r.narrator ?? 'Studio Narrator'),
            fileName: String(r.file_name ?? 'audio.wav'),
            mimeType: String(r.mime_type ?? 'audio/wav'),
            byteSize: Number(r.byte_size ?? 0),
            durationSec: Number(r.duration_sec ?? 0),
            durationLabel: String(r.duration_label ?? '00:00'),
            audioUrl: String(r.audio_url ?? ''),
            assetId: String(r.asset_id ?? ''),
            sha256Checksum: String(r.sha256_checksum ?? ''),
            status: (r.status ?? 'published') as ContentAudioMetadataRecord['status'],
            uploadedByUid: String(r.uploaded_by_uid ?? 'cms-admin'),
            uploadedByEmail: String(r.uploaded_by_email ?? ''),
            createdAt: String(r.created_at ?? ''),
            updatedAt: String(r.updated_at ?? ''),
            supabaseSynced: true,
          })
        )
      : [];

    const communityPosts: ModerationCommunityPost[] = Array.isArray(postsRes.data)
      ? postsRes.data.map((r) => ({
          id: String(r.id ?? ''),
          authorId: String(r.author_id ?? ''),
          authorName: String(r.author_name ?? ''),
          authorHandle: String(r.author_handle ?? ''),
          authorInitials: String(r.author_initials ?? 'U'),
          authorTone: String(r.author_tone ?? 'bg-blue-600'),
          tag: String(r.tag ?? ''),
          content: String(r.content ?? ''),
          bookId: String(r.book_id ?? ''),
          chapterId: String(r.chapter_id ?? ''),
          likesCount: Number(r.likes_count ?? 0),
          moderationStatus: (r.moderation_status ?? 'approved') as ModerationCommunityPost['moderationStatus'],
          createdAt: String(r.created_at ?? ''),
          updatedAt: String(r.updated_at ?? ''),
        }))
      : [];

    return { cmsBooks, contentAudioMetadata, communityPosts };
  } catch {
    return null;
  }
}

/**
 * Sanitizes a Supabase Storage object path to prevent directory traversal (`..`)
 * and normalize leading slashes.
 */
export function sanitizeSupabaseStoragePath(objectPath: string): string {
  return objectPath
    .replace(/\.\.+/g, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .trim();
}

/**
 * Uploads a manual audio file to Supabase S3 ("Constitution Files" bucket) via the server-side
 * authenticated S3 endpoint (`/api/books-structures/audio/upload`), binding the resulting
 * audio URL 1-to-1 to the target content node and storing metadata in `audio_assets`.
 */
export async function uploadAudioFileToSupabaseS3(params: {
  file: File;
  entityType: OttAudioEntityType;
  entityId: string;
  blockRole: OttAudioBlockRole;
  uploadedByUid?: string;
}): Promise<UploadedContentAudioResult> {
  return uploadAudioFileForContentNode(params);
}

/**
 * Direct Supabase Storage API upload helper aligned with `@supabase/storage-js`
 * `storage.from(bucket).upload(path, fileBody, fileOptions)` and `getPublicUrl(path)` signatures.
 */
export async function uploadAudioToSupabaseStorageBucket(params: {
  file: File | Blob | ArrayBuffer;
  objectPath: string;
  bucket?: string;
  fileOptions?: SupabaseStorageFileOptions;
}): Promise<SupabaseStorageUploadResult> {
  const client = await initSupabaseBrowserClient();
  if (!client) {
    return { data: null, error: { message: 'Supabase browser client is not configured.' } };
  }
  const bucket = params.bucket ?? getSupabaseAudioBucket();
  const safePath = sanitizeSupabaseStoragePath(params.objectPath);
  if (!safePath) {
    return { data: null, error: { message: 'Invalid storage object path.' } };
  }

  const detectedMime =
    typeof Blob !== 'undefined' && params.file instanceof Blob && params.file.type
      ? params.file.type
      : 'audio/wav';

  const fileOptions: SupabaseStorageFileOptions = {
    cacheControl: params.fileOptions?.cacheControl ?? '31536000',
    contentType: params.fileOptions?.contentType ?? detectedMime,
    upsert: params.fileOptions?.upsert ?? true,
  };

  const { data, error } = await client.storage
    .from(bucket)
    .upload(safePath, params.file, fileOptions);

  if (error || !data) {
    return {
      data: null,
      error: { message: error?.message || 'Supabase Storage upload failed.' },
    };
  }

  const { data: pub } = client.storage.from(bucket).getPublicUrl(data.path);
  return {
    data: {
      id: data.id,
      path: data.path,
      fullPath: data.fullPath ?? `${bucket}/${data.path}`,
      publicUrl: pub.publicUrl,
      bucket,
    },
    error: null,
  };
}

/**
 * Fetches published Daily Constitution Spotlights and ordered frames via Supabase PostgREST
 * (`daily_spotlights` & `spotlight_frames`), falling back seamlessly to `/api/spotlights`.
 */
export async function fetchDailySpotlightsFromSupabase(): Promise<DailySpotlightRecord[]> {
  const client = await initSupabaseBrowserClient();
  if (client) {
    try {
      const [spotsRes, framesRes] = await Promise.all([
        client
          .from('daily_spotlights')
          .select('*')
          .eq('is_deleted', false)
          .order('spotlight_date', { ascending: false }),
        client
          .from('spotlight_frames')
          .select('*')
          .eq('is_deleted', false)
          .order('frame_order', { ascending: true }),
      ]);

      if (!spotsRes.error && Array.isArray(spotsRes.data) && spotsRes.data.length > 0) {
        const framesBySpot = new Map<string, SpotlightFrameRecord[]>();
        for (const r of framesRes.data ?? []) {
          const spotId = String(r.spotlight_id ?? '');
          const list = framesBySpot.get(spotId) ?? [];
          list.push({
            id: String(r.id ?? ''),
            spotlightId: spotId,
            frameOrder: Number(r.frame_order ?? 1),
            frameType: (r.frame_type ?? 'custom') as SpotlightFrameRecord['frameType'],
            kicker: String(r.kicker ?? ''),
            title: String(r.title ?? ''),
            bodyText: String(r.body_text ?? ''),
            actionDoNow: String(r.action_do_now ?? ''),
            actionCanDo: String(r.action_can_do ?? ''),
            actionWillDo: String(r.action_will_do ?? ''),
            currentContext: String(r.current_context ?? ''),
            mediaUrl: typeof r.media_url === 'string' ? r.media_url : '',
            mediaMimeType: String(r.media_mime_type ?? ''),
            audioUrl: typeof r.audio_url === 'string' ? r.audio_url : '',
            durationSec: Number(r.duration_sec ?? 0),
            versionNumber: Number(r.version_number ?? 1),
            isDeleted: Boolean(r.is_deleted),
            createdAt: String(r.created_at ?? ''),
            updatedAt: String(r.updated_at ?? ''),
          });
          framesBySpot.set(spotId, list);
        }

        return spotsRes.data.map((r) => ({
          id: String(r.id ?? ''),
          spotlightDate: String(r.spotlight_date ?? '').slice(0, 10),
          title: String(r.title ?? ''),
          subtitle: String(r.subtitle ?? ''),
          articleNumber: String(r.article_number ?? ''),
          bookId: String(r.book_id ?? 'constitution-india'),
          chapterId: String(r.chapter_id ?? 'ind-preamble-rights'),
          clauseId: String(r.clause_id ?? 'ind-art-21'),
          coverImageUrl: typeof r.cover_image_url === 'string' ? r.cover_image_url : undefined,
          status: (r.status ?? 'published') as DailySpotlightRecord['status'],
          autoRenderDaily: Boolean(r.auto_render_daily),
          notifyTimeMidnight: Boolean(r.notify_time_midnight),
          notifyTimeMorning: Boolean(r.notify_time_morning),
          versionNumber: Number(r.version_number ?? 1),
          isDeleted: Boolean(r.is_deleted),
          createdByEmail: String(r.created_by_email ?? ''),
          createdAt: String(r.created_at ?? ''),
          updatedAt: String(r.updated_at ?? ''),
          frames: (framesBySpot.get(String(r.id ?? '')) ?? []).sort(
            (a, b) => a.frameOrder - b.frameOrder
          ),
        }));
      }
    } catch {
      // Fallback to server API if PostgREST tables are not yet migrated
    }
  }

  const res = await fetch('/api/spotlights', { cache: 'no-store' });
  if (!res.ok) return [];
  const json = (await res.json()) as { spotlights?: DailySpotlightRecord[] };
  return Array.isArray(json.spotlights) ? json.spotlights : [];
}

/**
 * Fetches dynamic 2-level Plan Categories and published Plans (with Days & Items)
 * via Supabase PostgREST, falling back seamlessly to `/api/plans/bootstrap`.
 */
export async function fetchPlanCatalogFromSupabase(
  includeDrafts = false
): Promise<PlansBootstrapPayload> {
  if (!includeDrafts) {
    const client = await initSupabaseBrowserClient();
    if (client) {
      try {
        const [catsRes, plansRes, daysRes, itemsRes] = await Promise.all([
          client
            .from('plan_categories')
            .select('*')
            .eq('is_deleted', false)
            .eq('is_active', true)
            .order('display_order', { ascending: true }),
          client
            .from('plans')
            .select('*')
            .eq('is_deleted', false)
            .eq('status', 'published')
            .order('featured_rank', { ascending: true }),
          client
            .from('plan_days')
            .select('*')
            .eq('is_deleted', false)
            .order('day_number', { ascending: true }),
          client
            .from('plan_day_items')
            .select('*')
            .eq('is_deleted', false)
            .order('item_order', { ascending: true }),
        ]);

        if (!catsRes.error && !plansRes.error && Array.isArray(plansRes.data) && plansRes.data.length > 0) {
          const categories: PlanCategoryRecord[] = (catsRes.data ?? []).map((r) => ({
            id: String(r.id ?? ''),
            parentId: typeof r.parent_id === 'string' && r.parent_id ? r.parent_id : null,
            name: String(r.name ?? ''),
            slug: String(r.slug ?? ''),
            description: String(r.description ?? ''),
            colorToken: (r.color_token ?? 'cobalt') as PlanCategoryRecord['colorToken'],
            iconName: String(r.icon_name ?? 'book'),
            coverImageUrl: typeof r.cover_image_url === 'string' ? r.cover_image_url : undefined,
            displayOrder: Number(r.display_order ?? 1),
            isActive: Boolean(r.is_active),
            versionNumber: Number(r.version_number ?? 1),
            isDeleted: Boolean(r.is_deleted),
            createdAt: String(r.created_at ?? ''),
            updatedAt: String(r.updated_at ?? ''),
          }));

          const itemsByDay = new Map<string, PlanDayItemRecord[]>();
          for (const ir of itemsRes.data ?? []) {
            const list = itemsByDay.get(String(ir.plan_day_id ?? '')) ?? [];
            list.push({
              id: String(ir.id ?? ''),
              planDayId: String(ir.plan_day_id ?? ''),
              planId: String(ir.plan_id ?? ''),
              itemOrder: Number(ir.item_order ?? 1),
              itemType: (ir.item_type ?? 'constitution_article') as PlanDayItemRecord['itemType'],
              title: String(ir.title ?? ''),
              subtitle: String(ir.subtitle ?? ''),
              bookId: String(ir.book_id ?? ''),
              chapterId: String(ir.chapter_id ?? ''),
              clauseId: String(ir.clause_id ?? ''),
              articleRef: String(ir.article_ref ?? ''),
              caseName: String(ir.case_name ?? ''),
              legalSections: String(ir.legal_sections ?? ''),
              previousContext: String(ir.previous_context ?? ''),
              legalIssues: String(ir.legal_issues ?? ''),
              resolution: String(ir.resolution ?? ''),
              readingText: String(ir.reading_text ?? ''),
              videoUrl: typeof ir.video_url === 'string' && ir.video_url ? ir.video_url : undefined,
              audioUrl: typeof ir.audio_url === 'string' && ir.audio_url ? ir.audio_url : undefined,
              durationMinutes: Number(ir.duration_minutes ?? 3),
              isDeleted: Boolean(ir.is_deleted),
              createdAt: String(ir.created_at ?? ''),
              updatedAt: String(ir.updated_at ?? ''),
            });
            itemsByDay.set(String(ir.plan_day_id ?? ''), list);
          }

          const daysByPlan = new Map<string, PlanDayRecord[]>();
          for (const dr of daysRes.data ?? []) {
            const dayId = String(dr.id ?? '');
            const list = daysByPlan.get(String(dr.plan_id ?? '')) ?? [];
            list.push({
              id: dayId,
              planId: String(dr.plan_id ?? ''),
              dayNumber: Number(dr.day_number ?? 1),
              title: String(dr.title ?? ''),
              subtitle: String(dr.subtitle ?? ''),
              commentaryText: String(dr.commentary_text ?? ''),
              explanationVideoUrl:
                typeof dr.explanation_video_url === 'string' && dr.explanation_video_url
                  ? dr.explanation_video_url
                  : undefined,
              videoDurationSec: Number(dr.video_duration_sec ?? 0),
              audioUrl: typeof dr.audio_url === 'string' && dr.audio_url ? dr.audio_url : undefined,
              authorNote: String(dr.author_note ?? ''),
              estimatedMinutes: Number(dr.estimated_minutes ?? 5),
              versionNumber: Number(dr.version_number ?? 1),
              isDeleted: Boolean(dr.is_deleted),
              createdAt: String(dr.created_at ?? ''),
              updatedAt: String(dr.updated_at ?? ''),
              items: (itemsByDay.get(dayId) ?? []).sort((a, b) => a.itemOrder - b.itemOrder),
            });
            daysByPlan.set(String(dr.plan_id ?? ''), list);
          }

          const plans: StudyPlanRecord[] = plansRes.data.map((pr) => ({
            id: String(pr.id ?? ''),
            slug: String(pr.slug ?? ''),
            title: String(pr.title ?? ''),
            subtitle: String(pr.subtitle ?? ''),
            description: String(pr.description ?? ''),
            categoryIds: Array.isArray(pr.category_ids) ? (pr.category_ids as string[]) : [],
            subCategoryIds: Array.isArray(pr.sub_category_ids)
              ? (pr.sub_category_ids as string[])
              : [],
            durationDays: Number(pr.duration_days ?? 1),
            coverImageUrl:
              typeof pr.cover_image_url === 'string' && pr.cover_image_url
                ? pr.cover_image_url
                : undefined,
            introVideoUrl:
              typeof pr.intro_video_url === 'string' && pr.intro_video_url
                ? pr.intro_video_url
                : undefined,
            hasVideo: Boolean(pr.has_video),
            hasAudio: Boolean(pr.has_audio),
            authorName: String(pr.author_name ?? ''),
            authorRole: String(pr.author_role ?? ''),
            authorBio: String(pr.author_bio ?? ''),
            featuredRank: Number(pr.featured_rank ?? 0),
            completionCount: Number(pr.completion_count ?? 0),
            status: (pr.status ?? 'published') as StudyPlanRecord['status'],
            reviewNotes: String(pr.review_notes ?? ''),
            reviewedByEmail: String(pr.reviewed_by_email ?? ''),
            createdByUid: String(pr.created_by_uid ?? 'seed-admin'),
            createdByEmail: String(pr.created_by_email ?? ''),
            versionNumber: Number(pr.version_number ?? 1),
            isDeleted: Boolean(pr.is_deleted),
            createdAt: String(pr.created_at ?? ''),
            updatedAt: String(pr.updated_at ?? ''),
            days: (daysByPlan.get(String(pr.id ?? '')) ?? []).sort(
              (a, b) => a.dayNumber - b.dayNumber
            ),
          }));

          return { categories, plans };
        }
      } catch {
        // Fallback to server bootstrap endpoint
      }
    }
  }

  const res = await fetch(
    `/api/plans/bootstrap${includeDrafts ? '?includeDrafts=true' : ''}`,
    { cache: 'no-store' }
  );
  if (!res.ok) {
    return { categories: [], plans: [] };
  }
  const json = (await res.json()) as Partial<PlansBootstrapPayload>;
  return {
    categories: Array.isArray(json.categories) ? json.categories : [],
    plans: Array.isArray(json.plans) ? json.plans : [],
  };
}

