const DEVICE_PAGE_PATH = '/oidc/device';

/** Whether this is the device verification page, under any gateway prefix. */
export const isDevicePagePath = (pathname: string): boolean => /\/oidc\/device\/*$/.test(pathname);

/**
 * The path the device page sends its requests under: its own, so they keep a gateway's prefix. A path that starts with
 * `//` would name another host, so it gives the root path, as does a page mounted elsewhere.
 */
export const devicePageBase = (pathname = ''): string =>
  isDevicePagePath(pathname) && !pathname.startsWith('//') ? pathname.replace(/\/+$/, '') : DEVICE_PAGE_PATH;
