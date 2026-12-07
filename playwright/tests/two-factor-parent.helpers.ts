import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import {
  corsHeaders,
  factorChallenge,
  factorPaths,
  installEnrollmentBoundary,
  onFactorPost,
  onState,
  screen,
  signInToFactor,
} from './enrollment-contract.helpers';
import { errorBody } from './passwordless-approval.helpers';
import { publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

export const parent = 'parent-2fa';
export const callback = 'https://rp.example.test/callback';

type Landing = { method: string; url: string; body: string | null };

export async function mockHostedParent(page: Page) {
  await page.route('**/oidc/requests/**', (route) =>
    route.fulfill({ headers: corsHeaders, json: { request_id: parent, redirect_uri: callback, state: 'rp-state' } }),
  );
  await page.route('**/auth/session/exchange', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: corsHeaders })
      : route.fulfill({
          status: 401,
          headers: corsHeaders,
          json: errorBody('error.session.none', 'No hosted session', 401, '/auth/session/exchange'),
        }),
  );
  const landings: Landing[] = [];
  await page.route(`${callback}**`, async (route) => {
    landings.push({ method: route.request().method(), url: route.request().url(), body: route.request().postData() });
    await route.fulfill({ contentType: 'text/html', body: '<h1>Relying party</h1>' });
  });
  return landings;
}

export const underParent = async (
  page: Page,
  path: typeof factorPaths.totp | typeof factorPaths.recovery | typeof factorPaths.passkey,
  answer: unknown,
) => {
  const usingPasskey = path === factorPaths.passkey;
  await installEnrollmentBoundary(page);
  if (usingPasskey) {
    await stubPasskey(page);
    await onFactorPost(page, factorPaths.challenge, (route) =>
      route.fulfill({
        headers: corsHeaders,
        json: factorChallenge({ method: 'passkey', suggested_method: 'passkey', webauthn_options: publicKeyOptions }),
      }),
    );
  }
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'verify', totp_digits: 6 } }));
  const landings = await mockHostedParent(page);
  const factorBodies: Array<Record<string, unknown>> = [];
  await onFactorPost(page, path, async (route) => {
    factorBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ headers: corsHeaders, json: answer });
  });
  await signInToFactor(page, `?parent_challenge_id=${parent}`);
  await expect(screen(page, usingPasskey ? 'passkey' : 'verify')).toBeVisible();
  return { factorBodies, landings };
};

export const expectAtRelyingParty = async (page: Page, landings: Landing[]) => {
  await expect(page.getByRole('heading', { name: 'Relying party' })).toBeVisible();
  await expect(page).toHaveURL((url) => url.origin + url.pathname === callback);
  expect(landings).toHaveLength(1);
};
