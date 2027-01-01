import { generateKeyPairSync, sign, webcrypto } from 'node:crypto';
import type { Passflow } from '@passflow/core';
import { act, cleanup, render } from '@testing-library/react';
import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import React, { type PropsWithChildren, useContext, useEffect } from 'react';
import { vi } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { NavigationContext } from '@/context';
import { useAppSettings, useNavigation, usePassflow } from '@/hooks';
import {
  appSettingsFixture,
  passflowSettingsFixture,
  stubBrowserApis,
} from '../../../../../tests/unit/support/passflow-fixtures';

export const slotKey = 'passflow_federated_pkce';
export const target = 'https://app.example.com/after-signin';
export const appId = 'non-default-pkce-app';
export const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
export const jwt = (claims: Record<string, unknown>) =>
  [
    btoa(JSON.stringify({ alg: 'none', typ: 'JWT' })).replace(/=+$/, ''),
    btoa(JSON.stringify({ sub: 'federated-test-user', exp: 4102444800, ...claims })).replace(/=+$/, ''),
    'signature',
  ].join('.');
export const authTokens = () => ({
  access_token: jwt({ type: 'access', scopes: ['openid', 'email'] }),
  refresh_token: jwt({ type: 'refresh' }),
  id_token: jwt({ type: 'id_token', email: 'federated@example.com' }),
  token_type: 'Bearer',
  expires_in: 3600,
});
export const factorAnswer = () => ({
  requires_2fa: true,
  tfa_token: jwt({ type: 'tfa', challenge_id: 'federated-factor' }),
  challenge_id: 'federated-factor',
});
export const writeSlot = () => {
  const value = JSON.stringify({
    verifier: 'test-verifier-' + 'v'.repeat(43),
    scopes: ['openid', 'email'],
    expiresAt: Date.now() + 600_000,
  });
  sessionStorage.setItem(slotKey, value);
  return value;
};
export type HttpRequest = { path: string; method: string; body: Record<string, unknown>; headers?: Record<string, string> };
export type HttpReply = { data: unknown; status?: number };
// JSON bodies, and the form bodies core's OIDC token call sends.
const parseBody = (raw: string): Record<string, unknown> => {
  try {
    return JSON.parse(raw);
  } catch {
    return Object.fromEntries(new URLSearchParams(raw));
  }
};
export type Network = ReturnType<typeof installLandingEnvironment>;

export function installLandingEnvironment(options: { pathname?: string; search?: string } = {}) {
  localStorage.clear();
  sessionStorage.clear();
  stubBrowserApis();
  vi.stubGlobal('crypto', webcrypto);
  window.history.replaceState(
    null,
    '',
    (options.pathname ?? '/auth/signin') +
      (options.search ?? '?code=landing-code&user_state=state&appid=' + appId + '&redirectto=' + encodeURIComponent(target)),
  );

  const requests: HttpRequest[] = [];
  const forwards: string[] = [];
  let reloads = 0;
  const nativeLocation = window.location;
  const locationDescriptor = Object.getOwnPropertyDescriptor(window, 'location')!;
  // Navigation is a browser boundary: capture destinations rather than mocking SDK methods.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      get href() {
        return nativeLocation.href;
      },
      set href(value: string) {
        forwards.push(String(value));
      },
      get origin() {
        return nativeLocation.origin;
      },
      get pathname() {
        return nativeLocation.pathname;
      },
      get search() {
        return nativeLocation.search;
      },
      get hash() {
        return nativeLocation.hash;
      },
      get host() {
        return nativeLocation.host;
      },
      get hostname() {
        return nativeLocation.hostname;
      },
      get protocol() {
        return nativeLocation.protocol;
      },
      assign: (value: string) => {
        forwards.push(String(value));
      },
      replace: (value: string) => {
        forwards.push(String(value));
      },
      reload: () => {
        reloads += 1;
      },
      toString: () => nativeLocation.href,
    },
  });

  const settings = deferred<HttpReply>();
  const exchange = deferred<HttpReply>();
  const settingsData = { ...appSettingsFixture, id: appId, pkce_enabled: true, defaults: { redirect: target } };
  // A test's own answers win over the defaults below. A promise holds the answer back until the test settles it.
  const endpoints = new Map<string, HttpReply | Promise<HttpReply> | ((request: HttpRequest) => HttpReply)>();
  const originalAdapter = axios.defaults.adapter;
  const reply = async (request: HttpRequest): Promise<HttpReply> => {
    requests.push(request);
    if (endpoints.has(request.path)) {
      const answer = endpoints.get(request.path)!;
      return typeof answer === 'function' ? answer(request) : answer;
    }
    if (request.path === '/app/settings') return settings.promise;
    if (request.path === '/auth/pkce_exchange') return exchange.promise;
    if (request.path === '/auth/redirect/check') return { data: { redirect_url: request.body.redirect_url } };
    if (request.path === '/settings') return { data: passflowSettingsFixture };
    if (request.path === '/settings/password') return { data: passflowSettingsFixture.password_policy };
    if (/session/.test(request.path)) return { data: { valid: true } };
    throw new Error('Unstubbed HTTP boundary: ' + request.method + ' ' + request.path);
  };
  axios.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const url = new URL(config.url ?? '/', config.baseURL ?? 'https://auth.example.com');
    const body = typeof config.data === 'string' ? parseBody(config.data) : (config.data ?? {});
    const headers = Object.fromEntries(
      Object.entries(config.headers?.toJSON?.() ?? config.headers ?? {}).map(([name, value]) => [
        name.toLowerCase(),
        String(value),
      ]),
    );
    const result = await reply({ path: url.pathname, method: config.method ?? 'get', body, headers });
    const response: AxiosResponse = {
      data: result.data,
      status: result.status ?? 200,
      statusText: '',
      headers: { 'content-type': 'application/json' },
      config,
    };
    if (response.status >= 400) throw new AxiosError('HTTP failure', 'ERR_BAD_RESPONSE', config, undefined, response);
    return response;
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      nativeLocation.origin,
    );
    const result = await reply({
      path: url.pathname,
      method: init?.method ?? 'get',
      body: typeof init?.body === 'string' ? parseBody(init.body) : {},
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(JSON.stringify(result.data), {
      status: result.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  return {
    requests,
    forwards,
    get reloads() {
      return reloads;
    },
    endpoints,
    settings,
    exchange,
    settingsData,
    async releaseSettings(data: unknown = settingsData, status = 200) {
      await act(async () => {
        settings.resolve({ data, status });
      });
    },
    async releaseExchange(data: unknown = authTokens(), status = 200) {
      await act(async () => {
        exchange.resolve({ data, status });
      });
    },
    restore() {
      cleanup();
      axios.defaults.adapter = originalAdapter;
      Object.defineProperty(window, 'location', locationDescriptor);
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      localStorage.clear();
      sessionStorage.clear();
      window.history.replaceState(null, '', '/');
    },
  };
}

export type Observed = {
  current?: Passflow;
  outcome?: 'signed-in' | 'failed';
  settingsReady: boolean;
  navigations: Array<{ to: string; search?: string; replace?: boolean }>;
};
export const makeObserved = (): Observed => ({ settingsReady: false, navigations: [] });

// Public context/hook probes only. No store inspection, constructors spied on or manually emitted auth events.
export function LandingProbe({ observed, factorPath }: { observed: Observed; factorPath?: string }) {
  const passflow = usePassflow();
  const navigation = useNavigation();
  const { appSettings } = useAppSettings();
  observed.current = passflow;
  observed.outcome = useContext(NavigationContext).federatedLandingOutcome;
  observed.settingsReady = !!appSettings;
  useEffect(() => {
    if (factorPath) navigation.setTwoFactorVerifyPath?.(factorPath);
  }, [factorPath, navigation.setTwoFactorVerifyPath]);
  return null;
}

export function LandingTree({
  observed,
  mode = 'login-page',
  flow = true,
  factorPath,
  successRedirect = target,
  hosted,
  children,
}: PropsWithChildren<{
  observed: Observed;
  mode?: 'app' | 'login-page';
  flow?: boolean;
  factorPath?: string;
  successRedirect?: string | null;
  /** The page is the hosted login page. */
  hosted?: true;
}>) {
  return (
    <PassflowProvider
      appId={appId}
      url='https://auth.example.com'
      parseQueryParams
      navigate={(destination) => {
        observed.navigations.push(destination);
      }}
      signInRequired={false}
      hostedSession={hosted}
    >
      <LandingProbe observed={observed} factorPath={factorPath} />
      {flow && <PassflowFlow federatedLanding={mode} redirectUrl={successRedirect ?? undefined} />}
      {children}
    </PassflowProvider>
  );
}

export function renderLanding(props: React.ComponentProps<typeof LandingTree>, strict = false) {
  const tree = <LandingTree {...props} />;
  return render(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree);
}

// Tokens the server signs, for landings core verifies against the published keys.
const ISSUER = 'https://auth.example.com';
const KEY_ID = 'landing-test-key';
const serverKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
export const signedJwt = (claims: Record<string, unknown>) => {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: KEY_ID })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'landing-test-user', iss: ISSUER, aud: [appId], exp: 4102444800, ...claims }),
  ).toString('base64url');
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), {
    key: serverKey.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${header}.${payload}.${signature.toString('base64url')}`;
};
export const installServerKeys = (network: Network) => {
  network.endpoints.set('/.well-known/openid-configuration', { data: { issuer: ISSUER } });
  network.endpoints.set('/.well-known/jwks.json', {
    data: { keys: [{ ...serverKey.publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'ES256', use: 'sig' }] },
  });
};

// The slot core keeps for an SDK-mode sign-in started in this tab. No `openid`, so the answer needs no ID token.
export const oidcSlotKey = 'passflow_oidc_pkce';
export const writeOidcSlot = ({ state, expired = false }: { state: string; expired?: boolean }) =>
  sessionStorage.setItem(
    oidcSlotKey,
    JSON.stringify({
      verifier: `test-verifier-${'v'.repeat(43)}`,
      state,
      clientId: appId,
      redirectUri: `${window.location.origin}/auth/signin`,
      scopes: ['email'],
      expiresAt: expired ? Date.now() - 1000 : Date.now() + 600_000,
    }),
  );

type AxiosAnswer = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;

/**
 * Sends core's requests through `XMLHttpRequest`, as axios does in a browser, and answers them from the stubbed
 * endpoints. The stubbed transport skips XHR, so without this nothing that patches XHR sees a request. Call it
 * after the environment is installed and before the provider renders.
 */
export function sendAxiosThroughXhr() {
  const answer = axios.defaults.adapter as AxiosAnswer;
  class AnsweredXhr extends EventTarget {
    status = 0;
    responseText = '';
    config?: InternalAxiosRequestConfig;
    settle?: { resolve: (response: AxiosResponse) => void; reject: (reason: unknown) => void };
    open(_method: string, _url: string) {}
    send(body?: string) {
      if (!this.config || !this.settle) throw new Error('XHR sent outside the axios transport');
      const { resolve, reject } = this.settle;
      void answer({ ...this.config, data: body }).then((response) => {
        this.status = response.status;
        this.responseText = JSON.stringify(response.data);
        this.dispatchEvent(new Event('load'));
        resolve(response);
      }, reject);
    }
  }
  vi.stubGlobal('XMLHttpRequest', AnsweredXhr);
  axios.defaults.adapter = (config) =>
    new Promise<AxiosResponse>((resolve, reject) => {
      const xhr = new AnsweredXhr();
      xhr.config = config;
      xhr.settle = { resolve, reject };
      xhr.open((config.method ?? 'get').toUpperCase(), new URL(config.url ?? '/', config.baseURL).href);
      xhr.send(config.data);
    });
}
