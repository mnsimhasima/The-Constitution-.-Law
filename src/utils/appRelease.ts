/**
 * Single source of truth for Android APK release metadata, version comparison,
 * and automatic in-app update notification helpers.
 * Shared across the Express server (/api/app/latest-release) and client app.
 */

export const CURRENT_APP_VERSION = '2.1.0';
export const CURRENT_APP_VERSION_CODE = 7;
export const CURRENT_APK_FILENAME = `The-Constitution-and-Law-v${CURRENT_APP_VERSION}.apk`;

export const CURRENT_RELEASE_TITLE =
  'Constitutional AI Voice, Live Waveform & Direct In-App Updates';

export const CURRENT_RELEASE_SUMMARY =
  'New floating AI assistant with Gemini-style live listening waveform, character-by-character chat replies, Live Voice search, and automatic direct in-app APK updates.';

export const CURRENT_RELEASE_HIGHLIGHTS: readonly string[] = [
  'Floating Constitutional AI assistant orb with Gemini-inspired live listening waveform & pulse animations',
  'Live Voice Chat (OpenRouter Voice & Gemini Live) with instant Read & Listen library results',
  'Real-time character-by-character typewriter chat replies with smart follow-up suggestions',
  'Automatic in-app update notifications with one-tap APK download & direct mobile installation',
  'Unified voice-enabled search bar on Plans & Library plus edge-to-edge dynamic Android system bars',
];

export interface AppReleaseManifest {
  version: string;
  versionCode: number;
  apkFilename: string;
  title: string;
  summary: string;
  highlights: string[];
  publishedAt: string;
  downloadPath: string;
  bundlePath: string;
  apkAvailable: boolean;
  byteSize: number | null;
}

export interface InstalledAppVersionInfo {
  version: string;
  versionCode: number;
  isNative: boolean;
}

/**
 * Compares two semantic version strings (e.g. "2.0.5" vs "2.1.0").
 * Returns -1 if a < b, 0 if a === b, and 1 if a > b.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const parse = (v: string): [number, number, number] => {
    const clean = v.trim().replace(/^v/i, '').split('-')[0] ?? '0.0.0';
    const parts = clean.split('.').map((p) => {
      const n = Number.parseInt(p, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };

  const [aMaj, aMin, aPatch] = parse(a);
  const [bMaj, bMin, bPatch] = parse(b);

  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPatch !== bPatch) return aPatch > bPatch ? 1 : -1;
  return 0;
}

/**
 * Determines whether a server release is strictly newer than the currently installed build.
 * Checks integer `versionCode` first when both are positive, then falls back to semantic version.
 */
export function isReleaseNewerThanInstalled(
  installed: { version: string; versionCode?: number },
  latest: { version: string; versionCode?: number }
): boolean {
  const instCode = installed.versionCode ?? 0;
  const latestCode = latest.versionCode ?? 0;

  if (instCode > 0 && latestCode > 0 && latestCode !== instCode) {
    return latestCode > instCode;
  }

  return compareSemver(latest.version, installed.version) === 1;
}

/**
 * Formats an APK size in bytes into a human-friendly MB/KB label.
 */
export function formatApkByteSize(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return 'Ready to download';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const TRUSTED_APK_HOST_SUFFIXES = ['.run.app', '.supabase.co', '.constitutionlaw.org'];

/**
 * Validates that an update download URL is strictly a same-origin `/api/android/` path
 * OR an HTTPS URL hosted on a trusted release domain before handing it off to browser fetch
 * or the Android native installer plugin.
 */
export function isSafeApkDownloadUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('..')) return false;
  if (trimmed.startsWith('/api/android/')) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();
    // Reject raw IPv4/IPv6 literals or localhost targets
    if (!hostname || hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(':')) {
      return false;
    }
    return TRUSTED_APK_HOST_SUFFIXES.some(
      (suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length
    );
  } catch {
    return false;
  }
}
