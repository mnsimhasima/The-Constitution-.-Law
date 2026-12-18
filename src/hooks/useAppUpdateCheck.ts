import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNativeCapacitorRuntime, resolveBackendUrl } from '../lib/nativeApiBridge';
import type { NotificationItem } from '../types/library';
import {
  CURRENT_APK_FILENAME,
  CURRENT_APP_VERSION,
  CURRENT_APP_VERSION_CODE,
  CURRENT_RELEASE_HIGHLIGHTS,
  CURRENT_RELEASE_SUMMARY,
  CURRENT_RELEASE_TITLE,
  isReleaseNewerThanInstalled,
  isSafeApkDownloadUrl,
  type AppReleaseManifest,
  type InstalledAppVersionInfo,
} from '../utils/appRelease';

interface AppUpdaterPluginInterface {
  getInstalledAppInfo(): Promise<{
    versionName: string;
    versionCode: number;
    packageName: string;
  }>;
  downloadAndInstallUpdate(options: {
    url: string;
    fileName: string;
    version: string;
  }): Promise<{
    installerLaunched: boolean;
    needsUnknownSourcesPermission: boolean;
    bytesDownloaded: number;
  }>;
  openInstallDownloadedApk(): Promise<{
    installerLaunched: boolean;
    needsUnknownSourcesPermission: boolean;
  }>;
  addListener(
    eventName: 'updateDownloadProgress',
    listenerFunc: (event: {
      progress: number;
      bytesDownloaded: number;
      totalBytes: number;
      status: 'starting' | 'downloading' | 'ready' | 'error';
    }) => void
  ): Promise<PluginListenerHandle>;
}

const AppUpdaterNative = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');

const DISMISSED_BANNER_STORAGE_KEY = 'constitution_law_dismissed_update_version';

function buildLocalFallbackManifest(): AppReleaseManifest {
  return {
    version: CURRENT_APP_VERSION,
    versionCode: CURRENT_APP_VERSION_CODE,
    apkFilename: CURRENT_APK_FILENAME,
    title: CURRENT_RELEASE_TITLE,
    summary: CURRENT_RELEASE_SUMMARY,
    highlights: [...CURRENT_RELEASE_HIGHLIGHTS],
    publishedAt: new Date().toISOString(),
    downloadPath: '/api/android/apk',
    bundlePath: '/api/android/apk-bundle',
    apkAvailable: true,
    byteSize: null,
  };
}

export interface UseAppUpdateCheckResult {
  installedInfo: InstalledAppVersionInfo;
  latestRelease: AppReleaseManifest;
  isUpdateAvailable: boolean;
  isChecking: boolean;
  isDownloading: boolean;
  downloadProgress: number | null;
  needsInstallPermission: boolean;
  updateError: string | null;
  updateStatusMessage: string | null;
  showUpdateBanner: boolean;
  isUpdateModalOpen: boolean;
  updateNotificationItem: NotificationItem | null;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
  dismissUpdateBanner: () => void;
  checkForUpdates: (options?: { manual?: boolean }) => Promise<void>;
  downloadAndInstallUpdate: () => Promise<void>;
  resumePendingInstall: () => Promise<void>;
}

export function useAppUpdateCheck(enabled = true): UseAppUpdateCheckResult {
  const isNative = isNativeCapacitorRuntime();

  const [installedInfo, setInstalledInfo] = useState<InstalledAppVersionInfo>({
    version: CURRENT_APP_VERSION,
    versionCode: CURRENT_APP_VERSION_CODE,
    isNative,
  });
  const [latestRelease, setLatestRelease] = useState<AppReleaseManifest>(buildLocalFallbackManifest);
  const [isChecking, setIsChecking] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [needsInstallPermission, setNeedsInstallPermission] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => {
    try {
      return window.localStorage.getItem(DISMISSED_BANNER_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [notificationRead, setNotificationRead] = useState(false);

  const installedRef = useRef(installedInfo);
  installedRef.current = installedInfo;
  const needsPermissionRef = useRef(needsInstallPermission);
  needsPermissionRef.current = needsInstallPermission;

  // Read real installed Android APK versionName/versionCode via native PackageManager
  const readInstalledVersion = useCallback(async (): Promise<InstalledAppVersionInfo> => {
    if (!isNative) {
      return {
        version: CURRENT_APP_VERSION,
        versionCode: CURRENT_APP_VERSION_CODE,
        isNative: false,
      };
    }

    try {
      const nativeInfo = await AppUpdaterNative.getInstalledAppInfo();
      const resolved: InstalledAppVersionInfo = {
        version: nativeInfo.versionName || CURRENT_APP_VERSION,
        versionCode: Number(nativeInfo.versionCode) || CURRENT_APP_VERSION_CODE,
        isNative: true,
      };
      setInstalledInfo(resolved);
      installedRef.current = resolved;
      return resolved;
    } catch {
      return installedRef.current;
    }
  }, [isNative]);

  const checkForUpdates = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!enabled) return;
      setIsChecking(true);
      if (options?.manual) {
        setUpdateError(null);
        setUpdateStatusMessage(null);
      }

      try {
        const currentInstalled = await readInstalledVersion();
        const res = await fetch('/api/app/latest-release', { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`Could not check for updates (HTTP ${res.status})`);
        }
        const data = (await res.json()) as Partial<AppReleaseManifest>;
        if (!data.version) {
          throw new Error('Invalid release manifest from server.');
        }

        const manifest: AppReleaseManifest = {
          version: data.version,
          versionCode: Number(data.versionCode ?? 0),
          apkFilename: data.apkFilename || `The-Constitution-and-Law-v${data.version}.apk`,
          title: data.title || CURRENT_RELEASE_TITLE,
          summary: data.summary || CURRENT_RELEASE_SUMMARY,
          highlights:
            Array.isArray(data.highlights) && data.highlights.length > 0
              ? data.highlights.map(String)
              : [...CURRENT_RELEASE_HIGHLIGHTS],
          publishedAt: data.publishedAt || new Date().toISOString(),
          downloadPath: data.downloadPath || '/api/android/apk',
          bundlePath: data.bundlePath || '/api/android/apk-bundle',
          apkAvailable: data.apkAvailable !== false,
          byteSize: typeof data.byteSize === 'number' ? data.byteSize : null,
        };

        setLatestRelease(manifest);

        const newer = isReleaseNewerThanInstalled(currentInstalled, manifest);
        if (newer) {
          setNotificationRead(false);
          if (options?.manual) {
            setIsUpdateModalOpen(true);
            setUpdateStatusMessage(`New update v${manifest.version} is ready to install.`);
          }
        } else if (options?.manual) {
          setUpdateStatusMessage(
            `You are running the latest version (v${currentInstalled.version}).`
          );
        }
      } catch (err) {
        if (options?.manual) {
          setUpdateError(
            err instanceof Error ? err.message : 'Unable to check for updates right now.'
          );
        }
      } finally {
        setIsChecking(false);
      }
    },
    [enabled, readInstalledVersion]
  );

  // Automatic startup check + foreground resume check (so installed APKs always notify promptly)
  useEffect(() => {
    if (!enabled) return;
    void checkForUpdates();

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        if (needsPermissionRef.current && Capacitor.isNativePlatform()) {
          void AppUpdaterNative.openInstallDownloadedApk()
            .then((res) => {
              if (res.installerLaunched) {
                setNeedsInstallPermission(false);
                setUpdateStatusMessage('Android installer opened — tap Update to finish.');
              }
            })
            .catch(() => {
              // User can still tap "Install Downloaded APK" manually
            });
        }
        void checkForUpdates();
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [enabled, checkForUpdates]);

  const isUpdateAvailable = useMemo(
    () => isReleaseNewerThanInstalled(installedInfo, latestRelease) && latestRelease.apkAvailable,
    [installedInfo, latestRelease]
  );

  const showUpdateBanner = isUpdateAvailable && dismissedVersion !== latestRelease.version;

  const dismissUpdateBanner = useCallback(() => {
    setDismissedVersion(latestRelease.version);
    try {
      window.localStorage.setItem(DISMISSED_BANNER_STORAGE_KEY, latestRelease.version);
    } catch {
      // Ignore storage failures
    }
  }, [latestRelease.version]);

  const openUpdateModal = useCallback(() => {
    setNotificationRead(true);
    setUpdateError(null);
    setIsUpdateModalOpen(true);
  }, []);

  const closeUpdateModal = useCallback(() => {
    setIsUpdateModalOpen(false);
  }, []);

  const downloadAndInstallUpdate = useCallback(async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setUpdateError(null);
    setUpdateStatusMessage(null);
    setNeedsInstallPermission(false);
    setDownloadProgress(0);

    // Path 1: Native Android APK direct download + system package installer launch
    if (Capacitor.isNativePlatform()) {
      let progressListener: PluginListenerHandle | null = null;
      try {
        const nativeUrl = resolveBackendUrl(latestRelease.downloadPath || '/api/android/apk');
        if (!isSafeApkDownloadUrl(nativeUrl)) {
          throw new Error('Invalid secure update URL.');
        }

        progressListener = await AppUpdaterNative.addListener('updateDownloadProgress', (evt) => {
          if (typeof evt.progress === 'number' && evt.progress >= 0) {
            setDownloadProgress(evt.progress);
          }
        });

        const result = await AppUpdaterNative.downloadAndInstallUpdate({
          url: nativeUrl,
          fileName: latestRelease.apkFilename,
          version: latestRelease.version,
        });

        setDownloadProgress(100);
        if (result.needsUnknownSourcesPermission) {
          setNeedsInstallPermission(true);
          setUpdateStatusMessage(
            'Allow "Install unknown apps" for The Constitution & Law in Android Settings, then return here to finish updating.'
          );
        } else {
          setUpdateStatusMessage(
            `Update v${latestRelease.version} downloaded! Tap Install / Update on the Android prompt.`
          );
        }
      } catch (err) {
        setUpdateError(
          err instanceof Error ? err.message : 'Unable to download and install APK update.'
        );
      } finally {
        if (progressListener) {
          await progressListener.remove().catch(() => {});
        }
        setIsDownloading(false);
      }
      return;
    }

    // Path 2: Web browser APK download via octet-stream Blob (bypasses proxy navigation blocks)
    try {
      const bundlePath = latestRelease.bundlePath || '/api/android/apk-bundle';
      if (!isSafeApkDownloadUrl(bundlePath)) {
        throw new Error('Invalid APK bundle download endpoint.');
      }

      const res = await fetch(bundlePath, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Download failed (HTTP ${res.status})`);
      }

      const contentLengthHeader = res.headers.get('content-length');
      const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : 0;

      let buffer: ArrayBuffer;
      if (res.body && totalBytes > 0) {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            setDownloadProgress(Math.min(99, Math.round((received / totalBytes) * 100)));
          }
        }

        const merged = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        buffer = merged.buffer;
      } else {
        buffer = await res.arrayBuffer();
      }

      setDownloadProgress(100);
      const apkBlob = new Blob([buffer], {
        type: 'application/vnd.android.package-archive',
      });
      const blobUrl = URL.createObjectURL(apkBlob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = latestRelease.apkFilename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      setUpdateStatusMessage(
        `APK v${latestRelease.version} downloaded (${latestRelease.apkFilename}). Open it on your Android device to install.`
      );
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Unable to download APK right now.');
    } finally {
      setIsDownloading(false);
    }
  }, [isDownloading, latestRelease]);

  const resumePendingInstall = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    setUpdateError(null);
    try {
      const res = await AppUpdaterNative.openInstallDownloadedApk();
      if (res.installerLaunched) {
        setNeedsInstallPermission(false);
        setUpdateStatusMessage('Android installer opened — tap Update to finish.');
      }
    } catch (err) {
      setUpdateError(
        err instanceof Error ? err.message : 'Could not open downloaded APK installer.'
      );
    }
  }, []);

  const updateNotificationItem: NotificationItem | null = useMemo(() => {
    if (!isUpdateAvailable) return null;
    return {
      id: `app-update-${latestRelease.version}`,
      title: `New App Update v${latestRelease.version} Available`,
      body: `${latestRelease.title} — Tap to view new features and update directly in-app.`,
      timeLabel: 'New',
      unread: !notificationRead,
      actionKind: 'app_update',
    };
  }, [isUpdateAvailable, latestRelease.title, latestRelease.version, notificationRead]);

  return {
    installedInfo,
    latestRelease,
    isUpdateAvailable,
    isChecking,
    isDownloading,
    downloadProgress,
    needsInstallPermission,
    updateError,
    updateStatusMessage,
    showUpdateBanner,
    isUpdateModalOpen,
    updateNotificationItem,
    openUpdateModal,
    closeUpdateModal,
    dismissUpdateBanner,
    checkForUpdates,
    downloadAndInstallUpdate,
    resumePendingInstall,
  };
}
