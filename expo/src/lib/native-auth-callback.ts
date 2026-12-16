type NativeAuthCallback =
  | { kind: 'code'; code: string }
  | { kind: 'error' }
  | { kind: 'none' };

export function matchesNativeAuthRedirect(actual: URL, expected: URL) {
  if (actual.protocol !== expected.protocol || actual.username || actual.password) return false;
  if (actual.protocol === 'classio:' && !actual.port && !expected.port) {
    return (actual.host + actual.pathname).replace(/^\//, '') ===
      (expected.host + expected.pathname).replace(/^\//, '');
  }
  return actual.host === expected.host && actual.pathname === expected.pathname;
}

export function readNativeAuthCallback(url: string | null, redirectTo: string): NativeAuthCallback {
  if (!url) return { kind: 'none' };
  try {
    const actual = new URL(url);
    const expected = new URL(redirectTo);
    if (!matchesNativeAuthRedirect(actual, expected)) return { kind: 'none' };
    if (actual.searchParams.has('error') || new URLSearchParams(actual.hash.slice(1)).has('error')) return { kind: 'error' };
    const code = actual.searchParams.get('code');
    return code ? { kind: 'code', code } : { kind: 'none' };
  } catch {
    return { kind: 'none' };
  }
}

let lastExchange: { code: string; result: Promise<string | null> } | undefined;

export function exchangeNativeAuthCode(code: string, exchange: (code: string) => Promise<string | null>) {
  // Android can deliver the same callback to the browser session and the router.
  if (lastExchange?.code !== code) {
    const result = exchange(code);
    lastExchange = { code, result };
  }
  return lastExchange.result;
}
