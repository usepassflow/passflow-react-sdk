import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, jwt } from './email-verification.helpers';
import { reject, setupPasswordless } from './passwordless-approval.helpers';

const failed = { error: 'error.federated.app.redirect.not.allowed', message: 'Refused' };
const goBack = (page: Page) => page.getByRole('button', { name: 'Go back' });

const leaveError = async (page: Page) => {
  await goBack(page).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(goBack(page)).toHaveCount(0);
};

const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

test.beforeEach(({ page }) => setupPasswordless(page));

for (const [name, path, own] of [
  ['with no address after sign-in', '/web/signin', {}],
  ['with an address after sign-in', '/in-app/signin', { to: '/dashboard' }],
] as const) {
  test(`Go back opens the sign-in form of the flow ${name}`, async ({ page }) => {
    const kept = { ...own, state: 'parent-state', unrelated: 'keep me' };
    const attempt = { code: 'old-code', error_description: 'Old.', error_uri: 'https://e.example', challenge_id: 'old', otp: '1', token: 'old' };
    await page.goto(`${path}?${new URLSearchParams({ ...failed, ...attempt, ...kept })}`);
    await leaveError(page);
    await expect(page).toHaveURL((url) => url.pathname === path);
    expect(query(page)).toEqual(kept);
  });
}

test('Go back from an unreadable invitation opens the form without it', async ({ page }) => {
  await page.goto('/in-app/invitation?invite_token=broken&unrelated=kept');
  await leaveError(page);
  await expect(page).toHaveURL('/in-app/signin?unrelated=kept');
});

test('Go back from another error keeps an invitation that can be read', async ({ page }) => {
  const invitation = jwt({ type: 'invite', invite_id: 'invite-1', tenant_name: 'My Workspace', aud: ['test_app_id'] });
  await page.goto(`/in-app/signin?${new URLSearchParams({ ...failed, invite_token: invitation })}`);
  await leaveError(page);
  expect(query(page)).toEqual({ invite_token: invitation });
});

for (const router of ['hash', 'memory', 'controlled-hash']) {
  test(`Go back clears the error from the address of the page, router ${router}`, async ({ page }) => {
    await page.goto(`/in-app?${new URLSearchParams({ router, ...failed })}`);
    await leaveError(page);
    await expect(page).toHaveURL(`/in-app?router=${router}${router === 'memory' ? '' : '#/signin'}`);
  });
}

for (const router of ['memory', 'controlled-hash']) {
  test(`Go back after a failed federated landing opens the form, router ${router}`, async ({ page }) => {
    await page.addInitScript(
      (slot) => window.sessionStorage.setItem('passflow_federated_pkce', slot),
      JSON.stringify({ verifier: `verifier-${'v'.repeat(43)}`, scopes: ['openid'], expiresAt: Date.now() + 600_000 }),
    );
    await page.route('**/auth/pkce_exchange', (route) => reject(route, 'error.pkce.exchange'));
    await page.goto(`/in-app?router=${router}&code=landing-code&user_state=state`);
    await expect(page.getByText('Sign-in failed. Start again.', { exact: true })).toBeVisible();
    await leaveError(page);
    expect(new URL(page.url()).origin).toBe(appOrigin);
  });

  test(`Go back after a failed settings read reads them again, router ${router}`, async ({ page }) => {
    let failing = true;
    await page.route('**/app/settings', (route) => (failing ? reject(route, 'error.internal', 500) : route.fallback()));
    await page.goto(`/in-app?router=${router}`);
    await expect(goBack(page)).toBeVisible();
    failing = false;
    await leaveError(page);
  });
}

test('Go back gives up a pending second factor, router memory', async ({ page }) => {
  await page.goto(`/in-app?${new URLSearchParams({ router: 'memory', ...failed })}`);
  await expect(goBack(page)).toBeVisible();
  const slot = 'passflow_2fa_challenge';
  await page.evaluate((key) => window.sessionStorage.setItem(key, '{}'), slot);
  await leaveError(page);
  expect(await page.evaluate((key) => window.sessionStorage.getItem(key), slot)).toBeNull();
});
