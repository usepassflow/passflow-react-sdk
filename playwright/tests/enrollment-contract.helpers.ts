import type { Page, Route } from '@playwright/test';
import { expect } from '../fixture';
import { jwt } from './email-verification.helpers';
import { appOrigin, errorBody, fillCredentials, setupPasswordless } from './passwordless-approval.helpers';

export { appOrigin };
export const statePath = '/auth/2fa/enrollment';
export const factorPaths = {
  challenge: '/v2/auth/2fa/challenge',
  alternative: '/v2/auth/2fa/alternative',
  passkey: '/v2/auth/2fa/verify',
  totp: '/auth/2fa/verify',
  recovery: '/auth/2fa/recovery',
} as const;

export const factorChallenge = (fields: Record<string, unknown> = {}) => ({
  challenge_id: 'first-factor-challenge',
  method: 'totp',
  suggested_method: 'totp',
  alternative_methods: ['recovery_codes'],
  expires_at: new Date(Date.now() + 300_000).toISOString(),
  ...fields,
});
export const overCopy = 'Your sign-in has ended. Sign in again.';
export const rateCopy = 'Too many attempts. Sign in again later.';
export const unavailableCopy =
  'Two-factor authentication cannot be set up for your account here. Contact your administrator.';

// These ids identify the sign-in screens.
export const screen = (page: Page, id: string) => page.getByTestId('two-factor-' + id);
export const corsHeaders = {
  'access-control-allow-origin': appOrigin,
  'access-control-allow-credentials': 'true',
  // Let core read the mocked retry-after: 0 rather than taking its 7s GET backoff.
  'access-control-expose-headers': 'retry-after',
  'access-control-allow-headers': 'authorization, content-type, x-csrf-token',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

export async function onState(page: Page, respond: (route: Route) => Promise<void>) {
  await page.route('**/auth/2fa/enrollment', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    await respond(route);
  });
}

export async function onFactorPost(page: Page, path: string, respond: (route: Route) => Promise<void>) {
  await page.route((url) => url.pathname === path, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      const requestedHeaders = route.request().headers()['access-control-request-headers'];
      await route.fulfill({ status: 204, headers: {
        ...corsHeaders,
        'access-control-allow-headers': requestedHeaders ?? corsHeaders['access-control-allow-headers'],
      } });
      return;
    }
    expect(route.request().method()).toBe('POST');
    await respond(route);
  });
}

export async function chooseRecoveryMethod(page: Page) {
  await page.getByRole('button', { name: 'Use another way', exact: true }).click();
  await page.getByRole('list', { name: 'Other ways to sign in' })
    .getByRole('button', { name: /^Recovery code\b/i }).click();
}

export async function failState(route: Route, id: string, status: number) {
  await route.fulfill({
    status,
    headers: corsHeaders,
    json: errorBody(id, 'Private translated diagnostic', status, statePath),
  });
}

export async function installEnrollmentBoundary(page: Page, digits = 6) {
  await setupPasswordless(page, { pkce: false });
  const requests: Array<{ method: string; path: string }> = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/auth/2fa/')) requests.push({ method: request.method(), path });
  });
  // Deny all unconfigured factor endpoints instead of falling through to a live API.
  await page.route('**/auth/2fa/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    await failState(route, 'error.not.implemented', 501);
  });
  await onFactorPost(page, factorPaths.challenge, (route) => route.fulfill({
    headers: corsHeaders,
    json: factorChallenge({ totp_digits: digits }),
  }));
  await onFactorPost(page, factorPaths.alternative, (route) => route.fulfill({
    headers: corsHeaders,
    json: factorChallenge({ challenge_id: 'recovery-factor-challenge', method: 'recovery_codes', alternative_methods: ['totp'] }),
  }));
  const tfaToken = jwt({ type: 'tfa', challenge_id: 'enrollment-contract-factor' });
  await page.route('**/auth/login', (route) => route.fulfill({
    headers: corsHeaders,
    json: { requires_2fa: true, tfa_token: tfaToken, challenge_id: 'enrollment-contract-factor', totp_digits: digits },
  }));
  return { requests, tfaToken };
}

export async function signInToFactor(page: Page, search = '') {
  await page.goto(appOrigin + '/web/signin' + search);
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/two-factor-verify');
}

export function expectReadOnly(requests: Array<{ method: string; path: string }>, count: number) {
  // External HTTP behavior, not calls to a hook/core mock.
  expect(requests.filter((request) => request.method !== 'OPTIONS')).toEqual(
    Array.from({ length: count }, () => ({ method: 'GET', path: statePath })),
  );
}
