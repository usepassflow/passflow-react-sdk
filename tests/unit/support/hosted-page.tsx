import { Passflow } from '@passflow/core';
import type { ComponentProps, PropsWithChildren } from 'react';
import { afterEach, expect, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import {
  appId,
  type HttpReply,
  installLandingEnvironment,
  type Network,
} from '@/components/provider/__tests__/support/federated-harness';

export const infoPath = '/auth/session/info';
export const accountApp = 'account-app';
export const credentials = { email: 'reader@example.test', password: 'test-password' };
export const accepted = { data: { hosted_session: true, sign_in_method: 'password' } };
export const failure = (status: number, id = 'error.server') => ({
  status,
  data: { error: { id, status, message: 'Please check again.', location: '', time: '' } },
});
export const signedOut = failure(401, 'error.api.hosted_session.required');
export const person = (sub = 'reader', acr = '1', app: string | null = accountApp) => ({
  data: {
    sub, acr, amr: ['pwd'], methods: ['password'], auth_time: Math.floor(Date.now() / 1000),
    expires_at: Math.floor(Date.now() / 1000) + 3600, ...(app ? { app_id: app } : {}),
  },
});
export const calls = (net: Network, path: string) => net.requests.filter((request) => request.path === path);
export const settings = (net: Network) => ({ ...net.settingsData, pkce_enabled: false });
export const rebuiltSettings = (net: Network) => ({
  ...settings(net),
  defaults: { scopes: ['openid', 'email', 'offline'] },
});

export const provider = (props: Partial<ComponentProps<typeof PassflowProvider>> = {}) =>
  function Provider({ children }: PropsWithChildren) {
    return (
      <PassflowProvider url={window.location.origin} appId={appId} parseQueryParams hostedSession {...props}>
        {children}
      </PassflowProvider>
    );
  };

let restore: (() => void) | undefined;
afterEach(() => {
  try {
    restore?.();
  } finally {
    restore = undefined;
  }
});

export function openPage(
  pathname = '/web/signin',
  search = '',
  info: HttpReply | Promise<HttpReply> = person(),
  hosted: boolean | 'reject-auth-redirect' = true,
) {
  const net = installLandingEnvironment({ pathname, search });
  net.endpoints.set(infoPath, info);
  // Keep the real core. These are public operations that reject in cookie mode.
  const forbidden = hosted
    ? (['setTokens', 'refreshToken', 'logOut', 'reset', 'federatedAuthWithPopup', 'authRedirect'] as const)
    : [];
  const audit = forbidden
    .filter((name) => !(hosted === 'reject-auth-redirect' && name === 'authRedirect'))
    .map((name) => ({ name, operation: vi.spyOn(Passflow.prototype, name) }));
  restore = () => {
    try {
      expect(audit.filter(({ operation }) => operation.mock.calls.length).map(({ name }) => name)).toEqual([]);
      if (hosted) {
        for (const path of ['/user/logout', '/auth/refresh', '/oidc/token']) expect(calls(net, path)).toEqual([]);
      }
    } finally {
      net.restore();
    }
  };
  return net;
}
