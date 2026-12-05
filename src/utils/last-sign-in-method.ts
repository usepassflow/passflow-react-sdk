export type LastSignInMethod = 'google' | 'other';

const storageKey = (appId: string) => `passflow_last_sign_in_method_${appId}`;
const serverCookieName = (appId: string) => `passflow_last_method_${appId}`;

const asLastSignInMethod = (value: string | null | undefined): LastSignInMethod | null =>
  value === 'google' || value === 'other' ? value : null;

export const lastSignInMethodOf = (provider: string | undefined): LastSignInMethod =>
  provider === 'google' ? 'google' : 'other';

/** The method this browser last signed in with for the app, or `null` when unknown or storage is unavailable. */
export const readLastSignInMethod = (appId: string | undefined): LastSignInMethod | null => {
  if (!appId) return null;
  try {
    return asLastSignInMethod(window.localStorage.getItem(storageKey(appId)));
  } catch {
    return null;
  }
};

const expireServerCookie = (appId: string): void => {
  try {
    // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is async and missing in Firefox and Safari.
    document.cookie = `${serverCookieName(appId)}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {
    // No document: nothing to expire.
  }
};

const readServerCookie = (appId: string): string | null => {
  try {
    const prefix = `${serverCookieName(appId)}=`;
    const entry = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
  } catch {
    return null;
  }
};

const writeLastSignInMethod = (appId: string, method: LastSignInMethod): void => {
  try {
    window.localStorage.setItem(storageKey(appId), method);
  } catch {
    // Storage unavailable: the method is not remembered.
  }
};

/** Writes the key and expires the server's cookie. No app id: nothing. Storage errors are ignored. */
export const recordLastSignInMethod = (appId: string | undefined, method: LastSignInMethod): void => {
  if (!appId) return;
  writeLastSignInMethod(appId, method);
  expireServerCookie(appId);
};

/** `passflow_last_method_<appId>` = google|other → written to the key; the cookie is expired either way. */
export const adoptServerLastSignInMethod = (appId: string | undefined): void => {
  if (!appId) return;
  const method = asLastSignInMethod(readServerCookie(appId));
  if (method) writeLastSignInMethod(appId, method);
  expireServerCookie(appId);
};
