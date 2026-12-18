import { useCallback, useEffect, useRef, useState } from 'react';
import { INITIAL_LAW_BOOKS } from '../data/booksData';
import type { LawBook } from '../types/library';
import type {
  OttDeltaSyncRequest,
  OttDeltaSyncResponse,
  OttEditionDetailTree,
  OttEditionVersionDiff,
  OttSyncEditionChangeSummary,
  OttVersionManifestResponse,
} from '../types/ott';
import {
  computeCatalogVersion,
  loadCachedBookIndexFromStorage,
  mergeBookIndex,
  saveCachedBookIndexToStorage,
  type CachedBookIndex,
  type StorageLike,
} from '../utils/bookIndexSync';
import {
  compareLocalWithRemoteManifest,
  formatSyncReportSummary,
  type OttDeltaSyncReport,
  type OttSyncStatus,
  type OttSyncTrigger,
} from '../utils/ottDeltaSyncService';
import {
  applyDeltaResultToOfflineVault,
  collectEditionAudioUrls,
  downloadEditionToOfflineVault,
  getOttOfflineVaultStore,
  removeEditionFromOfflineVault,
  type OfflineEditionPackage,
  type OttOfflineVaultStore,
} from '../utils/ottOfflineVault';

export interface MobileSyncUpdateNotice {
  message: string;
  report: OttDeltaSyncReport;
  focusEditionId?: string;
  focusMasterBookId?: string;
}

export interface MobileBackgroundSyncController {
  offlinePackages: OfflineEditionPackage[];
  isOnline: boolean;
  isSyncing: boolean;
  syncStatus: OttSyncStatus;
  lastSyncReport: OttDeltaSyncReport | null;
  syncNotice: MobileSyncUpdateNotice | null;
  syncRevision: number;
  lastCatalogVersion: string | null;
  missingDownloadedCount: number;
  syncNow: (trigger?: OttSyncTrigger) => Promise<OttDeltaSyncReport | null>;
  downloadEdition: (
    tree: OttEditionDetailTree,
    chapterIds?: string[],
    onProgress?: (completed: number, total: number) => void
  ) => Promise<OfflineEditionPackage>;
  removeOfflineEdition: (editionId: string) => Promise<void>;
  refreshOfflinePackages: () => Promise<OfflineEditionPackage[]>;
  dismissSyncNotice: () => void;
}

export interface LocalEditionVerificationItem {
  editionId: string;
  pkg: OfflineEditionPackage;
  diff: OttEditionVersionDiff;
  missingAudioUrls: string[];
  needsDeltaApi: boolean;
  needsAudioRecovery: boolean;
}

export interface DeltaSyncVerificationPlan {
  manifestResponse: OttVersionManifestResponse | null;
  verifications: LocalEditionVerificationItem[];
  stalePackages: OfflineEditionPackage[];
  audioRecoveryPackages: Array<{ pkg: OfflineEditionPackage; missingAudioUrls: string[] }>;
  missingTrackedEditionIds: string[];
  upToDateEditionCount: number;
}

export interface MobileLibraryCatalogResponse {
  version?: string;
  updatedAt?: string;
  etag?: string | null;
  notModified?: boolean;
  books: LawBook[];
}

export interface MobileDeltaSyncCycleOptions {
  trigger: OttSyncTrigger;
  vault?: OttOfflineVaultStore;
  storage?: StorageLike | null;
  fallbackBooks?: LawBook[];
  trackedEditionIds?: string[];
  signal?: AbortSignal;
  now?: () => number;
  fetchMobileLibrary?: (opts: {
    etag: string | null;
    signal?: AbortSignal;
  }) => Promise<MobileLibraryCatalogResponse>;
  fetchVersionManifest?: (
    editionIds: string[],
    signal?: AbortSignal
  ) => Promise<OttVersionManifestResponse>;
  postDeltaSync?: (
    request: OttDeltaSyncRequest,
    signal?: AbortSignal
  ) => Promise<OttDeltaSyncResponse>;
  fetchEditionTree?: (
    editionId: string,
    signal?: AbortSignal
  ) => Promise<OttEditionDetailTree | null>;
  fetchAudioBlob?: (audioUrl: string, signal?: AbortSignal) => Promise<Blob>;
}

export interface MobileDeltaSyncCycleResult {
  report: OttDeltaSyncReport;
  packages: OfflineEditionPackage[];
  catalogIndex: CachedBookIndex | null;
  catalogChanged: boolean;
  missingTrackedCount: number;
}

async function defaultFetchMobileLibrary(opts: {
  etag: string | null;
  signal?: AbortSignal;
}): Promise<MobileLibraryCatalogResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.etag) {
    headers['If-None-Match'] = opts.etag;
  }
  const res = await fetch('/api/books-structures/mobile-library', {
    method: 'GET',
    headers,
    cache: 'no-cache',
    signal: opts.signal,
  });
  const nextEtag = res.headers.get('ETag') ?? opts.etag ?? null;
  if (res.status === 304) {
    return { notModified: true, etag: nextEtag, books: [] };
  }
  if (!res.ok) {
    throw new Error(`Mobile library API failed with HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    version?: string;
    updatedAt?: string;
    books?: LawBook[];
  };
  return {
    version: json.version,
    updatedAt: json.updatedAt,
    etag: nextEtag,
    notModified: false,
    books: Array.isArray(json.books) ? json.books : [],
  };
}

async function defaultFetchVersionManifest(
  editionIds: string[],
  signal?: AbortSignal
): Promise<OttVersionManifestResponse> {
  const qs = encodeURIComponent(editionIds.join(','));
  const res = await fetch(`/api/books-structures/sync/manifest?editionIds=${qs}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  });
  if (!res.ok) {
    throw new Error(`Version manifest API failed with HTTP ${res.status}`);
  }
  return (await res.json()) as OttVersionManifestResponse;
}

async function defaultPostDeltaSync(
  request: OttDeltaSyncRequest,
  signal?: AbortSignal
): Promise<OttDeltaSyncResponse> {
  const res = await fetch('/api/books-structures/sync/delta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!res.ok) {
    throw new Error(`Delta-Sync API failed with HTTP ${res.status}`);
  }
  return (await res.json()) as OttDeltaSyncResponse;
}

async function defaultFetchEditionTree(
  editionId: string,
  signal?: AbortSignal
): Promise<OttEditionDetailTree | null> {
  const res = await fetch(`/api/books-structures/editions/${encodeURIComponent(editionId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Edition detail API failed with HTTP ${res.status}`);
  }
  return (await res.json()) as OttEditionDetailTree;
}

async function defaultFetchAudioBlob(audioUrl: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(audioUrl, signal ? { signal } : undefined);
  if (!res.ok) {
    throw new Error(`Audio download failed (${res.status}) for ${audioUrl}`);
  }
  return res.blob();
}

/**
 * Verifies locally cached offline packages and tracked edition IDs against the backend
 * `/api/books-structures/sync/manifest` endpoint AND inspects IndexedDB audio storage
 * to detect newer versions, missing chapters/units, or missing audio blobs.
 */
export async function verifyLocalContentVersions(params: {
  localPackages: readonly OfflineEditionPackage[];
  vault: OttOfflineVaultStore;
  trackedEditionIds?: readonly string[];
  fetchVersionManifest?: (
    editionIds: string[],
    signal?: AbortSignal
  ) => Promise<OttVersionManifestResponse>;
  signal?: AbortSignal;
}): Promise<DeltaSyncVerificationPlan> {
  const localById = new Map(params.localPackages.map((pkg) => [pkg.editionId, pkg]));
  const trackedSet = new Set(
    (params.trackedEditionIds ?? []).map((id) => id.trim()).filter(Boolean)
  );
  const missingTrackedEditionIds = Array.from(trackedSet).filter((id) => !localById.has(id));

  if (params.localPackages.length === 0) {
    return {
      manifestResponse: null,
      verifications: [],
      stalePackages: [],
      audioRecoveryPackages: [],
      missingTrackedEditionIds,
      upToDateEditionCount: 0,
    };
  }

  const fetchManifest = params.fetchVersionManifest ?? defaultFetchVersionManifest;
  const manifestResponse = await fetchManifest(
    params.localPackages.map((p) => p.editionId),
    params.signal
  );

  const diffs = compareLocalWithRemoteManifest(params.localPackages, manifestResponse.editions);
  const diffByEditionId = new Map(diffs.map((d) => [d.editionId, d]));

  const verifications: LocalEditionVerificationItem[] = [];
  const stalePackages: OfflineEditionPackage[] = [];
  const audioRecoveryPackages: Array<{ pkg: OfflineEditionPackage; missingAudioUrls: string[] }> = [];
  let upToDateEditionCount = 0;

  for (const pkg of params.localPackages) {
    const diff = diffByEditionId.get(pkg.editionId);
    if (!diff) continue;

    // Verify all 1-to-1 bound audio files exist in local IndexedDB storage
    const missingAudioUrls: string[] = [];
    if (!diff.editionDeleted) {
      const expectedAudioUrls = collectEditionAudioUrls(pkg.edition, pkg.chapters, pkg.units);
      for (const audioUrl of expectedAudioUrls) {
        if (params.signal?.aborted) break;
        const cachedBlob = await params.vault.getAudioBlob(audioUrl).catch(() => null);
        if (!cachedBlob) {
          missingAudioUrls.push(audioUrl);
        }
      }
    }

    const needsDeltaApi = diff.needsSync;
    const needsAudioRecovery = !needsDeltaApi && missingAudioUrls.length > 0;

    verifications.push({
      editionId: pkg.editionId,
      pkg,
      diff,
      missingAudioUrls,
      needsDeltaApi,
      needsAudioRecovery,
    });

    if (needsDeltaApi) {
      stalePackages.push(pkg);
    } else if (needsAudioRecovery) {
      audioRecoveryPackages.push({ pkg, missingAudioUrls });
    } else {
      upToDateEditionCount += 1;
    }
  }

  return {
    manifestResponse,
    verifications,
    stalePackages,
    audioRecoveryPackages,
    missingTrackedEditionIds,
    upToDateEditionCount,
  };
}

/**
 * Executes a full startup / network-reconnect Delta-Sync cycle:
 * 1. Verifies the unified mobile library index ETag against `/api/books-structures/mobile-library`
 *    and persists any newer or newly added books locally.
 * 2. Compares locally stored editions/chapters/units & audio blobs against `/api/books-structures/sync/manifest`.
 * 3. Downloads missing tracked editions, applies incremental deltas via `/api/books-structures/sync/delta`,
 *    and recovers any missing 1-to-1 audio files into local IndexedDB storage.
 */
export async function runMobileDeltaSyncCycle(
  options: MobileDeltaSyncCycleOptions
): Promise<MobileDeltaSyncCycleResult> {
  const vault = options.vault ?? getOttOfflineVaultStore();
  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const fallbackBooks = options.fallbackBooks ?? INITIAL_LAW_BOOKS;
  const now = options.now ?? (() => Date.now());
  const fetchLibrary = options.fetchMobileLibrary ?? defaultFetchMobileLibrary;
  const fetchManifest = options.fetchVersionManifest ?? defaultFetchVersionManifest;
  const postDelta = options.postDeltaSync ?? defaultPostDeltaSync;
  const fetchTree = options.fetchEditionTree ?? defaultFetchEditionTree;
  const fetchBlob = options.fetchAudioBlob ?? defaultFetchAudioBlob;
  const signal = options.signal;

  // Step 1: Verify unified catalog index metadata & cache updates in localStorage
  let catalogIndex: CachedBookIndex | null = null;
  let catalogChanged = false;
  if (storage) {
    const currentIndex = loadCachedBookIndexFromStorage(storage, fallbackBooks);
    try {
      const remoteCatalog = await fetchLibrary({ etag: currentIndex.etag, signal });
      const syncedAtIso = new Date(now()).toISOString();
      if (remoteCatalog.notModified) {
        catalogIndex = {
          ...currentIndex,
          lastSyncedAt: syncedAtIso,
          etag: remoteCatalog.etag ?? currentIndex.etag,
        };
        saveCachedBookIndexToStorage(catalogIndex, storage);
      } else if (remoteCatalog.books.length > 0) {
        const diff = mergeBookIndex(currentIndex.books, remoteCatalog.books);
        catalogChanged = diff.hasChanges;
        catalogIndex = {
          books: diff.books,
          version: remoteCatalog.version?.trim() || computeCatalogVersion(diff.books),
          lastSyncedAt: syncedAtIso,
          etag: remoteCatalog.etag ?? currentIndex.etag,
        };
        saveCachedBookIndexToStorage(catalogIndex, storage);
      } else {
        catalogIndex = currentIndex;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      catalogIndex = currentIndex;
    }
  }

  const localPackages = await vault.listPackages();
  if (signal?.aborted) {
    throw new DOMException('Delta-Sync aborted', 'AbortError');
  }

  // Step 2: Verify local versions & missing audio/tracked editions
  const plan = await verifyLocalContentVersions({
    localPackages,
    vault,
    trackedEditionIds: options.trackedEditionIds,
    fetchVersionManifest: fetchManifest,
    signal,
  });
  if (signal?.aborted) {
    throw new DOMException('Delta-Sync aborted', 'AbortError');
  }

  const syncedAt =
    plan.manifestResponse?.serverTime || new Date(now()).toISOString();

  let addedChaptersCount = 0;
  let updatedChaptersCount = 0;
  let deletedChaptersCount = 0;
  let addedUnitsCount = 0;
  let updatedUnitsCount = 0;
  let deletedUnitsCount = 0;
  let prefetchedAudioCount = 0;
  let prunedAudioCount = 0;
  const updatedEditionTitles: string[] = [];
  const editionChanges: OttSyncEditionChangeSummary[] = [];

  // Step 3: Download any tracked editions missing completely from local storage
  for (const missingEditionId of plan.missingTrackedEditionIds) {
    if (signal?.aborted) break;
    const tree = await fetchTree(missingEditionId, signal);
    if (!tree || signal?.aborted) continue;

    const beforeUrls = collectEditionAudioUrls(
      tree.edition,
      tree.chapters,
      tree.chapters.flatMap((c) => c.units)
    );
    const pkg = await downloadEditionToOfflineVault({
      tree,
      vault,
      fetchAudioBlob: (audioUrl) => fetchBlob(audioUrl, signal),
    });

    const editionTitleLabel = tree.edition.languageName
      ? `${tree.edition.title} (${tree.edition.languageName})`
      : tree.edition.title;
    updatedEditionTitles.push(editionTitleLabel);
    addedChaptersCount += pkg.chapters.length;
    addedUnitsCount += pkg.units.length;
    prefetchedAudioCount += beforeUrls.length;

    editionChanges.push({
      editionId: pkg.editionId,
      masterBookId: pkg.masterBook.id,
      editionTitle: pkg.edition.title,
      languageName: pkg.edition.languageName,
      previousEditionVersion: 0,
      latestEditionVersion: pkg.edition.versionNumber,
      editionDeleted: false,
      addedChapters: pkg.chapters.map((c) => ({
        id: c.id,
        chapterNumber: c.chapterNumber,
        title: c.title,
        versionNumber: c.versionNumber,
      })),
      updatedChapters: [],
      deletedChapterIds: [],
      addedUnits: pkg.units.map((u) => ({
        id: u.id,
        chapterId: u.chapterId,
        unitNumber: u.unitNumber,
        title: u.title,
        versionNumber: u.versionNumber,
      })),
      updatedUnits: [],
      deletedUnitIds: [],
      prefetchedAudioCount: beforeUrls.length,
    });
  }

  // Step 4: Apply incremental deltas ONLY for stale editions
  const packageById = new Map(localPackages.map((p) => [p.editionId, p]));
  if (plan.stalePackages.length > 0 && !signal?.aborted) {
    const reqPayload: OttDeltaSyncRequest = {
      downloadedEditions: plan.stalePackages.map((pkg) => ({
        editionId: pkg.editionId,
        editionVersion: pkg.manifest.editionVersion,
        chapterVersions: pkg.manifest.chapterVersions,
        unitVersions: pkg.manifest.unitVersions,
      })),
    };

    const deltaResponse = await postDelta(reqPayload, signal);
    if (signal?.aborted) {
      throw new DOMException('Delta-Sync aborted', 'AbortError');
    }

    addedChaptersCount += deltaResponse.totalAddedChapters;
    updatedChaptersCount += deltaResponse.totalUpdatedChapters;
    addedUnitsCount += deltaResponse.totalAddedUnits;
    updatedUnitsCount += deltaResponse.totalUpdatedUnits;

    for (const delta of deltaResponse.results) {
      if (delta.upToDate) continue;
      const prevPkg = packageById.get(delta.editionId);
      const applied = await applyDeltaResultToOfflineVault({
        delta,
        vault,
        fetchAudioBlob: fetchBlob,
        signal,
      });

      prefetchedAudioCount += applied.prefetchedAudioCount;
      prunedAudioCount += applied.prunedAudioCount;
      deletedChaptersCount += delta.deletedChapterIds.length;
      deletedUnitsCount += delta.deletedUnitIds.length;

      if (delta.editionTitle) {
        updatedEditionTitles.push(
          delta.languageName
            ? `${delta.editionTitle} (${delta.languageName})`
            : delta.editionTitle
        );
      }

      editionChanges.push({
        editionId: delta.editionId,
        masterBookId: delta.masterBookId || prevPkg?.masterBook.id || '',
        editionTitle: delta.editionTitle || prevPkg?.edition.title || 'Edition',
        languageName: delta.languageName || prevPkg?.edition.languageName || '',
        previousEditionVersion: prevPkg?.manifest.editionVersion ?? 0,
        latestEditionVersion: delta.latestEditionVersion,
        editionDeleted: delta.editionDeleted,
        addedChapters: delta.addedChapters.map((c) => ({
          id: c.id,
          chapterNumber: c.chapterNumber,
          title: c.title,
          versionNumber: c.versionNumber,
        })),
        updatedChapters: delta.updatedChapters.map((c) => ({
          id: c.id,
          chapterNumber: c.chapterNumber,
          title: c.title,
          versionNumber: c.versionNumber,
        })),
        deletedChapterIds: delta.deletedChapterIds,
        addedUnits: delta.addedUnits.map((u) => ({
          id: u.id,
          chapterId: u.chapterId,
          unitNumber: u.unitNumber,
          title: u.title,
          versionNumber: u.versionNumber,
        })),
        updatedUnits: delta.updatedUnits.map((u) => ({
          id: u.id,
          chapterId: u.chapterId,
          unitNumber: u.unitNumber,
          title: u.title,
          versionNumber: u.versionNumber,
        })),
        deletedUnitIds: delta.deletedUnitIds,
        prefetchedAudioCount: applied.prefetchedAudioCount,
      });
    }
  }

  // Step 5: Recover any missing audio blobs for editions whose text versions already matched
  for (const recovery of plan.audioRecoveryPackages) {
    if (signal?.aborted) break;
    let recoveredHere = 0;
    for (const audioUrl of recovery.missingAudioUrls) {
      if (signal?.aborted) break;
      try {
        const blob = await fetchBlob(audioUrl, signal);
        if (signal?.aborted) break;
        await vault.putAudioBlob({
          audioUrl,
          editionId: recovery.pkg.editionId,
          mimeType: blob.type || 'audio/wav',
          byteSize: blob.size,
          blob,
          savedAt: syncedAt,
        });
        recoveredHere += 1;
        prefetchedAudioCount += 1;
      } catch {
        // Keep recovery resilient across transient single-file failures
      }
    }

    if (recoveredHere > 0) {
      const expectedUrls = collectEditionAudioUrls(
        recovery.pkg.edition,
        recovery.pkg.chapters,
        recovery.pkg.units
      );
      let totalAudioBytes = 0;
      for (const u of expectedUrls) {
        const rec = await vault.getAudioBlob(u).catch(() => null);
        if (rec) totalAudioBytes += rec.byteSize;
      }
      await vault.savePackage({
        ...recovery.pkg,
        manifest: {
          ...recovery.pkg.manifest,
          lastSyncedAt: syncedAt,
          totalAudioBytes,
        },
      });
      updatedEditionTitles.push(
        recovery.pkg.edition.languageName
          ? `${recovery.pkg.edition.title} (${recovery.pkg.edition.languageName})`
          : recovery.pkg.edition.title
      );
      editionChanges.push({
        editionId: recovery.pkg.editionId,
        masterBookId: recovery.pkg.masterBook.id,
        editionTitle: recovery.pkg.edition.title,
        languageName: recovery.pkg.edition.languageName,
        previousEditionVersion: recovery.pkg.manifest.editionVersion,
        latestEditionVersion: recovery.pkg.manifest.editionVersion,
        editionDeleted: false,
        addedChapters: [],
        updatedChapters: [],
        deletedChapterIds: [],
        addedUnits: [],
        updatedUnits: [],
        deletedUnitIds: [],
        prefetchedAudioCount: recoveredHere,
      });
    }
  }

  // Refresh lastSyncedAt timestamp on already-current packages when nothing changed
  const upToDateIds = new Set(
    plan.verifications
      .filter((v) => !v.needsDeltaApi && !v.needsAudioRecovery)
      .map((v) => v.editionId)
  );
  for (const pkg of localPackages) {
    if (!upToDateIds.has(pkg.editionId)) continue;
    await vault.savePackage({
      ...pkg,
      manifest: {
        ...pkg.manifest,
        lastSyncedAt: syncedAt,
      },
    });
  }

  const finalPackages = await vault.listPackages();
  const hasChanges =
    addedChaptersCount > 0 ||
    updatedChaptersCount > 0 ||
    deletedChaptersCount > 0 ||
    addedUnitsCount > 0 ||
    updatedUnitsCount > 0 ||
    deletedUnitsCount > 0 ||
    prefetchedAudioCount > 0 ||
    prunedAudioCount > 0 ||
    updatedEditionTitles.length > 0;

  const report: OttDeltaSyncReport = {
    syncedAt,
    trigger: options.trigger,
    checkedEditions: localPackages.length + plan.missingTrackedEditionIds.length,
    skippedUpToDateEditions: plan.upToDateEditionCount,
    updatedEditionTitles,
    addedChaptersCount,
    updatedChaptersCount,
    deletedChaptersCount,
    addedUnitsCount,
    updatedUnitsCount,
    deletedUnitsCount,
    prefetchedAudioCount,
    prunedAudioCount,
    editionChanges,
    hasChanges,
  };

  return {
    report,
    packages: finalPackages,
    catalogIndex,
    catalogChanged,
    missingTrackedCount: plan.missingTrackedEditionIds.length,
  };
}

/**
 * React hook orchestrating automatic startup and reconnect Delta-Sync against the
 * unified Books & Structures API (`/api/books-structures/*`), storing downloaded text,
 * version manifests, and manual audio blobs securely inside IndexedDB and localStorage.
 */
export function useMobileBackgroundSync(options?: {
  enabled?: boolean;
  trackedEditionIds?: string[];
  onUpdatesDownloaded?: (report: OttDeltaSyncReport, summaryText: string) => void;
}): MobileBackgroundSyncController {
  const enabled = options?.enabled ?? true;
  const trackedEditionIds = options?.trackedEditionIds;
  const trackedKey = (trackedEditionIds ?? []).join(',');

  const onUpdatesDownloadedRef = useRef(options?.onUpdatesDownloaded);
  onUpdatesDownloadedRef.current = options?.onUpdatesDownloaded;
  const trackedEditionIdsRef = useRef(trackedEditionIds);
  trackedEditionIdsRef.current = trackedEditionIds;

  const [offlinePackages, setOfflinePackages] = useState<OfflineEditionPackage[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<OttSyncStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
  );
  const [lastSyncReport, setLastSyncReport] = useState<OttDeltaSyncReport | null>(null);
  const [syncNotice, setSyncNotice] = useState<MobileSyncUpdateNotice | null>(null);
  const [syncRevision, setSyncRevision] = useState<number>(0);
  const [lastCatalogVersion, setLastCatalogVersion] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return loadCachedBookIndexFromStorage(window.localStorage, INITIAL_LAW_BOOKS).version;
    } catch {
      return null;
    }
  });
  const [missingDownloadedCount, setMissingDownloadedCount] = useState<number>(0);

  const inFlightRef = useRef<Promise<OttDeltaSyncReport | null> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptsRef = useRef<number>(0);
  const lastAttemptMsRef = useRef<number>(0);
  const onlineRef = useRef<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const mountedRef = useRef<boolean>(true);

  const refreshOfflinePackages = useCallback(async () => {
    try {
      const pkgs = await getOttOfflineVaultStore().listPackages();
      if (mountedRef.current) {
        setOfflinePackages(pkgs);
      }
      return pkgs;
    } catch {
      return [];
    }
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const abortInFlight = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const executeDeltaSync = useCallback(
    async (trigger: OttSyncTrigger = 'manual'): Promise<OttDeltaSyncReport | null> => {
      if (!enabled || !mountedRef.current) return null;
      if (!onlineRef.current) {
        setSyncStatus('offline');
        return null;
      }
      if (inFlightRef.current) {
        return inFlightRef.current;
      }

      clearRetryTimer();
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      abortControllerRef.current = controller;
      lastAttemptMsRef.current = Date.now();
      setSyncStatus('comparing');

      const task = (async (): Promise<OttDeltaSyncReport | null> => {
        try {
          const result = await runMobileDeltaSyncCycle({
            trigger,
            trackedEditionIds: trackedEditionIdsRef.current,
            signal: controller?.signal,
          });

          if (!mountedRef.current || !onlineRef.current || controller?.signal.aborted) {
            return null;
          }

          retryAttemptsRef.current = 0;
          setOfflinePackages(result.packages);
          setLastSyncReport(result.report);
          setMissingDownloadedCount(result.missingTrackedCount);
          if (result.catalogIndex) {
            setLastCatalogVersion(result.catalogIndex.version);
          }
          setSyncStatus('synced');

          if (result.report.hasChanges || result.catalogChanged) {
            setSyncRevision((prev) => prev + 1);
          }

          if (result.report.hasChanges) {
            const summaryText = formatSyncReportSummary(result.report);
            const firstChanged = result.report.editionChanges.find((c) => !c.editionDeleted);
            setSyncNotice({
              message: summaryText,
              report: result.report,
              focusEditionId: firstChanged?.editionId,
              focusMasterBookId: firstChanged?.masterBookId,
            });
            onUpdatesDownloadedRef.current?.(result.report, summaryText);
          } else if (trigger === 'manual' && result.report.checkedEditions > 0) {
            setSyncNotice({
              message: formatSyncReportSummary(result.report),
              report: result.report,
            });
          }

          return result.report;
        } catch {
          if (!mountedRef.current || !onlineRef.current || controller?.signal.aborted) {
            return null;
          }
          setSyncStatus('error');

          if (retryAttemptsRef.current < 2) {
            const delay = 1_500 * Math.pow(2, retryAttemptsRef.current);
            retryAttemptsRef.current += 1;
            clearRetryTimer();
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              if (mountedRef.current && onlineRef.current) {
                void executeDeltaSync(trigger);
              }
            }, delay);
          }
          return null;
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          inFlightRef.current = null;
        }
      })();

      inFlightRef.current = task;
      return task;
    },
    [clearRetryTimer, enabled]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) return;

    const initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    onlineRef.current = initialOnline;
    setIsOnline(initialOnline);
    setSyncStatus(initialOnline ? 'idle' : 'offline');

    const handleOnline = () => {
      const wasOffline = !onlineRef.current;
      onlineRef.current = true;
      retryAttemptsRef.current = 0;
      clearRetryTimer();
      if (mountedRef.current) {
        setIsOnline(true);
      }
      void executeDeltaSync(wasOffline ? 'online-return' : 'manual');
    };

    const handleOffline = () => {
      onlineRef.current = false;
      retryAttemptsRef.current = 0;
      clearRetryTimer();
      abortInFlight();
      if (mountedRef.current) {
        setIsOnline(false);
        setSyncStatus('offline');
      }
    };

    const handleVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        onlineRef.current &&
        Date.now() - lastAttemptMsRef.current >= 30_000
      ) {
        void executeDeltaSync('visibility');
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Hydrate IndexedDB packages immediately on startup and verify versions if online
    void (async () => {
      await refreshOfflinePackages();
      if (mountedRef.current && initialOnline) {
        await executeDeltaSync('startup');
      }
    })();

    return () => {
      mountedRef.current = false;
      clearRetryTimer();
      abortInFlight();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [abortInFlight, clearRetryTimer, enabled, executeDeltaSync, refreshOfflinePackages, trackedKey]);

  const syncNow = useCallback(
    async (trigger: OttSyncTrigger = 'manual') => executeDeltaSync(trigger),
    [executeDeltaSync]
  );

  const downloadEdition = useCallback(
    async (
      tree: OttEditionDetailTree,
      chapterIds?: string[],
      onProgress?: (completed: number, total: number) => void
    ) => {
      const pkg = await downloadEditionToOfflineVault({
        tree,
        chapterIds,
        onProgress,
      });
      await refreshOfflinePackages();
      return pkg;
    },
    [refreshOfflinePackages]
  );

  const removeOfflineEdition = useCallback(
    async (editionId: string) => {
      await removeEditionFromOfflineVault(editionId);
      await refreshOfflinePackages();
    },
    [refreshOfflinePackages]
  );

  const dismissSyncNotice = useCallback(() => {
    setSyncNotice(null);
  }, []);

  const isSyncing = syncStatus === 'comparing' || syncStatus === 'downloading';

  return {
    offlinePackages,
    isOnline,
    isSyncing,
    syncStatus,
    lastSyncReport,
    syncNotice,
    syncRevision,
    lastCatalogVersion,
    missingDownloadedCount,
    syncNow,
    downloadEdition,
    removeOfflineEdition,
    refreshOfflinePackages,
    dismissSyncNotice,
  };
}
