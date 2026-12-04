/**
 * In-memory Admin Bearer token bridge for same-origin `/api/*` requests.
 * Keeps the session token strictly in JS memory (never written to localStorage
 * or sessionStorage) and automatically attaches `Authorization: Bearer <token>`
 * to same-origin `/api/*` requests unless an Authorization header (such as a
 * member OPAC token) is already explicitly provided.
 *
 * Uses `Object.defineProperty` with safe fallback so environments where
 * `window.fetch` is defined via a getter-only descriptor never throw.
 */

let activeAdminToken: string | null = null;
let bridgeInstalled = false;

export function setActiveAdminFetchToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  activeAdminToken = clean.length > 0 ? clean : null;
}

export function getActiveAdminFetchToken(): string | null {
  return activeAdminToken;
}

function isSameOriginApiUrl(input: RequestInfo | URL): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (!rawUrl) return false;
    if (rawUrl.startsWith('/api/')) return true;
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

export function installAdminFetchBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined') {
    return;
  }
  const currentFetch = typeof window.fetch === 'function' ? window.fetch : null;
  if (!currentFetch) {
    return;
  }
  bridgeInstalled = true;
  const nativeFetch = currentFetch.bind(window);

  const wrappedFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const token = activeAdminToken;
    if (!token || !isSameOriginApiUrl(input)) {
      return nativeFetch(input, init);
    }

    const existingHeaders = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    if (existingHeaders.has('Authorization')) {
      return nativeFetch(input, init);
    }

    existingHeaders.set('Authorization', `Bearer ${token}`);
    if (input instanceof Request && !init) {
      return nativeFetch(new Request(input, { headers: existingHeaders }));
    }
    return nativeFetch(input, { ...init, headers: existingHeaders });
  };

  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!desc || desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        configurable: true,
        writable: true,
        enumerable: desc ? desc.enumerable : true,
        value: wrappedFetch,
      });
      return;
    }
    if (desc.writable) {
      window.fetch = wrappedFetch;
    }
  } catch {
    // Environment locks window.fetch as non-configurable; server-side HttpOnly
    // session cookie fallback continues to authenticate same-origin /api/* calls.
  }
}
