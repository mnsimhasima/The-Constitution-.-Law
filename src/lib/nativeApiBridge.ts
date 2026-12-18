import { Capacitor } from '@capacitor/core';

const DEFAULT_NATIVE_API_ORIGIN =
  'https://ais-pre-23e5d63ichap2ss45ln7br-1010262055688.asia-east1.run.app';

function readConfiguredApiBaseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const configured = (env?.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
    if (configured && configured.startsWith('https://')) {
      return configured;
    }
  } catch {
    // ignore
  }
  return '';
}

export function isNativeCapacitorRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativeApiBaseUrl(): string {
  // Standard web browsers always talk to their own origin directly.
  if (!isNativeCapacitorRuntime()) {
    return '';
  }
  return readConfiguredApiBaseUrl() || DEFAULT_NATIVE_API_ORIGIN;
}

export function resolveBackendUrl(inputUrl: string): string {
  if (!inputUrl.startsWith('/api/')) return inputUrl;
  const base = getNativeApiBaseUrl();
  return base ? `${base}${inputUrl}` : inputUrl;
}

let installed = false;

/**
 * When running inside a packaged Capacitor Android/iOS APK (where assets are served locally
 * from `https://localhost` for offline-first playback), safely wraps `window.fetch` via
 * `Object.defineProperty` to route relative `/api/*` requests to the live backend origin.
 * Leaves standard browser web origins completely untouched.
 */
export function installNativeApiBridge(): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  const base = getNativeApiBaseUrl();
  if (!base) return;

  installed = true;
  const originalFetch = window.fetch.bind(window);
  const patchedFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      return originalFetch(`${base}${input}`, init);
    }
    if (
      input instanceof URL &&
      input.origin === window.location.origin &&
      input.pathname.startsWith('/api/')
    ) {
      return originalFetch(`${base}${input.pathname}${input.search}`, init);
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      try {
        const parsed = new URL(input.url);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
          const rewritten = new Request(`${base}${parsed.pathname}${parsed.search}`, input);
          return originalFetch(rewritten, init);
        }
      } catch {
        // ignore URL parse error
      }
    }
    return originalFetch(input, init);
  };

  try {
    Object.defineProperty(window, 'fetch', {
      value: patchedFetch,
      writable: true,
      configurable: true,
    });
  } catch {
    // Never crash startup if the runtime freezes window.fetch
  }
}
