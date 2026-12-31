// Where to go after signing in. A signed-out visitor who opens a shared link
// is sent to the login page; the link waits in this window's sessionStorage,
// which survives the trip to GitHub and back, and is opened once signed in.

const KEY = "githut.return_path";

/**
 * A same-origin path to return to, or null for anything else: another site,
 * a protocol-relative or script URL, the login page or an API endpoint.
 */
export function safeReturnPath(value: string | null | undefined, origin: string): string | null {
  // Browsers read `//host` and `/\host` as another site.
  if (!value || !/^\/(?![/\\])/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const path = `${url.pathname}${url.search}${url.hash}`;
  // `/a/..//host` collapses to `//host`.
  if (path.startsWith("//")) return null;
  if (path === "/" || /^\/(?:login|api)(?:[/?#]|$)/i.test(path)) return null;
  return path;
}

/** Remember the page a signed-out visitor asked for. The login page keeps the last one. */
export function rememberReturnPath(): void {
  const { pathname, search, hash, origin } = window.location;
  const path = safeReturnPath(`${pathname}${search}${hash}`, origin);
  try {
    if (path) sessionStorage.setItem(KEY, path);
    else if (pathname !== "/login") sessionStorage.removeItem(KEY);
  } catch {
    // Without storage, signing in lands on the Inbox.
  }
}

export function peekReturnPath(): string | null {
  try {
    return safeReturnPath(sessionStorage.getItem(KEY), window.location.origin);
  } catch {
    return null;
  }
}

export function takeReturnPath(): string | null {
  const path = peekReturnPath();
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
  return path;
}
