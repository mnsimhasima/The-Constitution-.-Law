import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { formatApkByteSize, type AppReleaseManifest, type InstalledAppVersionInfo } from '../utils/appRelease';

interface AppUpdateBannerProps {
  visible: boolean;
  latestRelease: AppReleaseManifest;
  onOpenUpdateModal: () => void;
  onDismiss: () => void;
}

/**
 * Non-intrusive top update notification bar shown automatically when a newer
 * Android APK release is published on the server.
 */
export function AppUpdateNotificationBanner({
  visible,
  latestRelease,
  onOpenUpdateModal,
  onDismiss,
}: AppUpdateBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="app-update-notification-banner"
      className="fixed inset-x-3 z-[65] mx-auto max-w-xl overflow-hidden rounded-2xl border border-blue-400/35 bg-gradient-to-r from-[#0B1224] via-[#132349] to-[#1D4ED8] px-4 py-3 text-white shadow-[0_18px_42px_rgba(12,18,36,0.42)]"
      style={{ top: 'calc(0.75rem + var(--safe-top, 0px))' }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-sky-200 ring-1 ring-white/25">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-bold text-white sm:text-sm">
              New Update Available · v{latestRelease.version}
            </p>
            <p className="truncate text-[11px] text-blue-100/85">
              {latestRelease.title}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="update-banner-action-btn"
            onClick={onOpenUpdateModal}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-bold text-[#0C1222] shadow-sm transition hover:bg-blue-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>Update</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss update notification"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-blue-100/80 transition hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface AppUpdateModalProps {
  isOpen: boolean;
  installedInfo: InstalledAppVersionInfo;
  latestRelease: AppReleaseManifest;
  isUpdateAvailable: boolean;
  isChecking: boolean;
  isDownloading: boolean;
  downloadProgress: number | null;
  needsInstallPermission: boolean;
  updateError: string | null;
  updateStatusMessage: string | null;
  onClose: () => void;
  onCheckForUpdates: () => Promise<void>;
  onDownloadAndInstall: () => Promise<void>;
  onResumePendingInstall: () => Promise<void>;
}

/**
 * Full release notes & direct in-app APK updater modal.
 * Lets mobile users view newly added features and install the updated APK directly.
 */
export function AppUpdateModal({
  isOpen,
  installedInfo,
  latestRelease,
  isUpdateAvailable,
  isChecking,
  isDownloading,
  downloadProgress,
  needsInstallPermission,
  updateError,
  updateStatusMessage,
  onClose,
  onCheckForUpdates,
  onDownloadAndInstall,
  onResumePendingInstall,
}: AppUpdateModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#090B10]/75 p-4 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-update-modal-title"
        data-testid="app-update-modal"
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-[#111622] dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-[#0B1224] via-[#132247] to-[#1D4ED8] px-5 py-4 text-white dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
              <Smartphone className="h-5 w-5 text-sky-200" />
            </span>
            <div>
              <p className="text-[11px] font-semibold text-blue-100/85">
                {isUpdateAvailable ? 'New Version Ready' : 'Android Mobile Edition'}
              </p>
              <h2
                id="app-update-modal-title"
                className="font-display text-base font-bold text-white sm:text-lg"
              >
                The Constitution &amp; Law · v{latestRelease.version}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close app update dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-blue-100/80 transition hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Version comparison strip (unboxed editorial metadata) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span>Installed: v{installedInfo.version}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                Latest: v{latestRelease.version}
              </span>
            </div>
            <span className="font-mono text-[11px] tabular-nums">
              {formatApkByteSize(latestRelease.byteSize)}
            </span>
          </div>

          <div>
            <p className="font-display text-sm font-bold text-slate-950 dark:text-white">
              {latestRelease.title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {latestRelease.summary}
            </p>
          </div>

          {/* Newly Added Features List */}
          <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-[#0B0F19]">
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              What&apos;s New in v{latestRelease.version}
            </p>
            <ul className="space-y-2">
              {latestRelease.highlights.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB] dark:text-sky-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Live Download Progress */}
          {isDownloading && (
            <div
              data-testid="app-update-progress"
              className="space-y-1.5 rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5 dark:border-blue-500/30 dark:bg-blue-500/10"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-blue-900 dark:text-blue-200">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
                  <span>Downloading v{latestRelease.version}…</span>
                </span>
                <span className="font-mono tabular-nums">
                  {downloadProgress !== null ? `${downloadProgress}%` : '…'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#2563EB] transition-all duration-200"
                  style={{ width: `${Math.max(6, downloadProgress ?? 12)}%` }}
                />
              </div>
            </div>
          )}

          {/* Status Message */}
          {updateStatusMessage && (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{updateStatusMessage}</span>
            </div>
          )}

          {/* Error Alert */}
          {updateError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{updateError}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            disabled={isChecking || isDownloading}
            onClick={() => void onCheckForUpdates()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-[#161D2C] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? 'Checking…' : 'Check Again'}</span>
          </button>

          <div className="flex items-center gap-2">
            {needsInstallPermission ? (
              <button
                type="button"
                onClick={() => void onResumePendingInstall()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Install Downloaded APK</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="app-update-download-btn"
                disabled={isDownloading}
                onClick={() => void onDownloadAndInstall()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2563EB] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#1D4ED8] disabled:opacity-60 cursor-pointer"
              >
                {isDownloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>
                  {isDownloading
                    ? 'Downloading…'
                    : installedInfo.isNative
                      ? isUpdateAvailable
                        ? `Update to v${latestRelease.version}`
                        : `Reinstall APK v${latestRelease.version}`
                      : `Download APK v${latestRelease.version}`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
