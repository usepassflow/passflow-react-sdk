import type { AntiBotTokenContext } from '@passflow/core';
import type { AntiBotGetToken, AntiBotVendor } from '@/components/ui/anti-bot';

/** A vendor widget to render: its provider and public site key. */
export type VendorCheck = { provider: AntiBotVendor; siteKey: string };

/**
 * Answers core's token requests with the widgets the screens have mounted. One host per Passflow instance.
 *
 * A request for a check with no mounted widget becomes the forced check: every `useAntiBot` renders it, and the
 * request is answered once that widget reports its token source. A forced check stays until the instance is
 * replaced; the widget it keeps mounted is invisible, or the reCAPTCHA badge, and the next request for it answers at
 * once. A widget whose script failed to load never reports, so its requests fail until the page is reloaded.
 */
export type AntiBotHost = {
  /** The function given to core's `setAntiBotTokenProvider`. */
  tokenFor: (context: AntiBotTokenContext) => Promise<string>;
  /** A mounted widget reports its token source. */
  register: (check: VendorCheck, getToken: AntiBotGetToken) => void;
  /** A widget that reported `getToken` went away. */
  unregister: (check: VendorCheck, getToken: AntiBotGetToken) => void;
  /** The check core asked for that had no widget. */
  forced: () => VendorCheck | undefined;
  subscribe: (listener: () => void) => () => void;
};

/** How long a request waits for some screen to mount the widget it asks for. */
export const FORCED_CHECK_MOUNT_TIMEOUT_MS = 10_000;

const keyOf = (check: VendorCheck) => `${check.provider}:${check.siteKey}`;

const createAntiBotHost = (): AntiBotHost => {
  // Every mounted widget of a key, the newest last; the newest answers.
  const widgets = new Map<string, AntiBotGetToken[]>();
  const waiters = new Map<string, Array<(getToken: AntiBotGetToken) => void>>();
  const listeners = new Set<() => void>();
  let forced: VendorCheck | undefined;

  const newestWidget = (key: string) => widgets.get(key)?.at(-1);

  const force = (check: VendorCheck) => {
    if (forced && keyOf(forced) === keyOf(check)) return;
    forced = check;
    for (const listener of listeners) listener();
  };

  const waitForWidget = (key: string) =>
    new Promise<AntiBotGetToken>((resolve, reject) => {
      const answer = (getToken: AntiBotGetToken) => {
        clearTimeout(timer);
        resolve(getToken);
      };
      const timer = setTimeout(() => {
        waiters.set(
          key,
          (waiters.get(key) ?? []).filter((waiter) => waiter !== answer),
        );
        reject(new Error('No anti-bot widget was shown'));
      }, FORCED_CHECK_MOUNT_TIMEOUT_MS);
      waiters.set(key, [...(waiters.get(key) ?? []), answer]);
    });

  return {
    tokenFor: async ({ provider, siteKey }) => {
      if (!provider || !siteKey) throw new Error('No anti-bot site key');
      const check = { provider, siteKey };
      const key = keyOf(check);
      const mounted = newestWidget(key);
      if (mounted) return mounted();
      force(check);
      const getToken = await waitForWidget(key);
      return getToken();
    },
    register: (check, getToken) => {
      const key = keyOf(check);
      widgets.set(key, [...(widgets.get(key) ?? []), getToken]);
      const waiting = waiters.get(key) ?? [];
      waiters.delete(key);
      for (const answer of waiting) answer(getToken);
    },
    unregister: (check, getToken) => {
      const key = keyOf(check);
      const remaining = (widgets.get(key) ?? []).filter((mounted) => mounted !== getToken);
      if (remaining.length > 0) widgets.set(key, remaining);
      else widgets.delete(key);
    },
    forced: () => forced,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const hosts = new WeakMap<object, AntiBotHost>();

/** The host of this Passflow instance (any object that stands for one in tests). */
export const antiBotHostFor = (passflow: object): AntiBotHost => {
  let host = hosts.get(passflow);
  if (!host) {
    host = createAntiBotHost();
    hosts.set(passflow, host);
  }
  return host;
};
