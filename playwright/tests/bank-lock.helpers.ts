import type { Locator, Page } from '@playwright/test';
import { expect } from '../fixture';
import { requestId, tenantId } from '../../src/test/bank-lock-fixtures';
import { appOrigin, jwt } from './email-verification.helpers';
import { corsHeaders } from './enrollment-contract.helpers';
import { setupPasswordless } from './passwordless-approval.helpers';
import { type Answer, err, mockRoute } from './push-runtime.helpers';

export const requestsPath = `/user/bank-lock/tenants/${tenantId}/requests`;
export const requestPath = `${requestsPath}/${requestId}`;
export const keysPath = '/user/bank-lock/keys';
export const requestUrl = `${appOrigin}/bank-lock?tenant_id=${tenantId}&request_id=${requestId}`;
export const keysUrl = `${appOrigin}/bank-lock/keys`;
export const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
export const requestRegion = (page: Page) => page.getByTestId('bank-lock-request');
export const keysRegion = (page: Page) => page.getByTestId('bank-lock-keys');
export const dialog = (page: Page) => page.getByTestId('upgrade-dialog');

type Reply = Answer | (() => Promise<Answer>);

/** `signedIn` may carry claims for the access token, such as a second factor: the default session has one factor. */
export async function bankLockApi(
  page: Page,
  replies: Record<string, Reply[]> = {},
  signedIn: boolean | Record<string, unknown> = true,
) {
  await page.context().route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== appOrigin,
    (route) => route.abort(),
  );
  await setupPasswordless(page, { pkce: false });

  if (signedIn) {
    await page.addInitScript(
      ({ access, refresh, id }) => {
        localStorage.setItem('access', access);
        localStorage.setItem('refresh', refresh);
        localStorage.setItem('id_token', id);
      },
      {
        access: jwt({
          type: 'access',
          aud: ['test_app_id'],
          acr: '1',
          scopes: ['openid', 'email'],
          ...(signedIn === true ? {} : signedIn),
        }),
        refresh: jwt({ type: 'refresh' }),
        id: jwt({ type: 'id_token', email: 'user@example.test' }),
      },
    );
  }

  const traffic: { route: string; body: unknown }[] = [];
  const answers = new Map(Object.entries(replies).map(([route, queue]) => [route, [...queue]]));
  await page.route((url) => url.pathname.includes('/user/bank-lock/'), async (route) => {
    const request = route.request();
    const method = request.method();
    const headers = {
      ...corsHeaders,
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
      'access-control-expose-headers': 'WWW-Authenticate, retry-after',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const path = new URL(request.url()).pathname;
    const key = `${method} ${path.slice(path.indexOf('/user/bank-lock/'))}`;
    traffic.push({ route: key, body: request.postDataJSON() });
    const reply = answers.get(key)?.shift();
    if (!reply) return route.fulfill({ status: 400, headers, json: { error: { id: 'unmocked', status: 400 } } });
    const answer = typeof reply === 'function' ? await reply() : reply;
    await route.fulfill({ ...answer, headers: { ...headers, ...answer.headers } });
  });
  return { traffic, routes: () => traffic.map(({ route }) => route) };
}

export const stepUpReply = (status: 401 | 403, id: string): Answer => ({
  ...err(status, id),
  headers: {
    'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2"' + (status === 403 ? ', max_age=600' : ''),
  },
});

export async function mockTotpCommit(page: Page) {
  const now = Math.floor(Date.now() / 1000);
  return mockRoute(page, '/auth/refresh', 'POST', () => ({
    json: {
      access_token: jwt({ type: 'access', scopes: ['openid', 'email'], acr: '2', auth_time: now }),
      refresh_token: jwt({ type: 'refresh', iat: now }),
    },
  }));
}

export async function submitTotp(page: Page) {
  const prompt = dialog(page);
  const alternatives = prompt.getByTestId('upgrade-dialog-alternatives');
  if (await alternatives.isVisible()) {
    await alternatives.click();
    await prompt.getByTestId('upgrade-dialog-factor-totp').click();
  }
  await prompt.getByTestId('upgrade-dialog-code').fill('123456');
  await prompt.getByTestId('upgrade-dialog-submit').click();
}

export async function cancelUpgrade(page: Page) {
  await button(dialog(page), 'Cancel').click();
  await expect(dialog(page)).toBeHidden();
}
