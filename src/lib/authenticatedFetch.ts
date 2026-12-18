import { auth } from '../firebase.ts';
import { getNativeApiBaseUrl } from './nativeApiBridge.ts';

let authFetchInstalled = false;

/**
 * In-memory-only CMS session token (never persisted to localStorage or sessionStorage).
 * Cleared automatically on sign-out or page reload.
 */
let activeCmsSessionToken: string | null = null;

export function setCmsSessionToken(token: string | null): void {
  activeCmsSessionToken = token && token.trim() ? token.trim() : null;
}

export function getCmsSessionToken(): string | null {
  return activeCmsSessionToken;
}

export function clearCmsSessionToken(): void {
  activeCmsSessionToken = null;
}

/**
 * Determines whether a fetch target URL belongs to this app's own `/api/*` backend
 * (same-origin on web or configured live backend origin inside the Capacitor APK).
 * Prevents session tokens from ever being sent to third-party origins.
 */
export function isFirstPartyApiRequest(input: RequestInfo | URL): boolean {
  const nativeBase = getNativeApiBaseUrl();

  let rawUrl = '';
  if (typeof input === 'string') {
    rawUrl = input;
  } else if (input instanceof URL) {
    rawUrl = input.href;
  } else if (typeof Request !== 'undefined' && input instanceof Request) {
    rawUrl = input.url;
  }

  if (!rawUrl) return false;
  if (rawUrl.startsWith('/api/')) return true;

  try {
    const parsed = new URL(
      rawUrl,
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
    );
    if (!parsed.pathname.startsWith('/api/')) return false;
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return true;
    }
    if (nativeBase) {
      const nativeParsed = new URL(nativeBase);
      if (parsed.origin === nativeParsed.origin) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Wraps `window.fetch` so authenticated CMS staff (in-memory session Bearer token)
 * or signed-in Firebase users automatically include `Authorization: Bearer <token>`
 * on every first-party `/api/*` request.
 */
export function installAuthenticatedApiFetch(): void {
  if (authFetchInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  authFetchInstalled = true;

  const baseFetch = window.fetch.bind(window);
  const authenticatedFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    if (!isFirstPartyApiRequest(input)) {
      return baseFetch(input, init);
    }

    const existingHeaders = new Headers(
      init?.headers ??
        (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
    );

    if (!existingHeaders.has('Authorization')) {
      if (activeCmsSessionToken) {
        existingHeaders.set('Authorization', `Bearer ${activeCmsSessionToken}`);
      } else if (auth.currentUser) {
        try {
          const idToken = await auth.currentUser.getIdToken();
          if (idToken) {
            existingHeaders.set('Authorization', `Bearer ${idToken}`);
          }
        } catch {
          // Fallback cleanly if Firebase token refresh temporarily fails offline
        }
      }
    }

    if (typeof Request !== 'undefined' && input instanceof Request) {
      const nextRequest = new Request(input, { ...init, headers: existingHeaders });
      return baseFetch(nextRequest);
    }

    return baseFetch(input, { ...init, headers: existingHeaders });
  };

  try {
    Object.defineProperty(window, 'fetch', {
      value: authenticatedFetch,
      writable: true,
      configurable: true,
    });
  } catch {
    // Never crash startup if runtime freezes window.fetch
  }
}
