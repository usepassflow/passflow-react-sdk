import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { bankLockApi, keysPath, keysRegion, keysUrl } from './bank-lock.helpers';
import {
  active,
  appId,
  button,
  cookieSession,
  email,
  empty,
  expectSetup,
  installApp,
  openApp,
  originError,
  setCookies,
  startSession,
} from './cookie-app.helpers';
import { jwt } from './email-verification.helpers';
import { joinPath } from './hosted-page.helpers';
import { err, mockRoute } from './push-runtime.helpers';

for (const [mode, level] of [
  ['cookie', 'Multi-factor'],
  ['JSON', 'Single-factor'],
] as const) {
  test(`the account shows the ID profile and the ${mode} session's sign-in strength`, async ({ page }) => {
    await installApp(page, { json: mode === 'JSON' });
    if (mode === 'cookie') await mockRoute(page, '/auth/login', 'POST', () => ({ json: cookieSession('2') }));
    await openApp(page, 'account');
    await startSession(page);
    // The JSON ID token says Hardware-bound, but its access token says Single-factor.
    await expect(page.getByText(`email-code-test-user / ${email} / +447700900123 / ${level}`, { exact: true })).toBeVisible();
  });
}

const invitation = () => ({
  invite_token: jwt({ type: 'invite', invite_id: 'team-invite', tenant_name: 'My Workspace', aud: [appId], email }),
});

async function signedInInvite(page: Page) {
  await installApp(page);
  await setCookies(page);
  await openApp(page, 'invite', invitation());
  await startSession(page);
  await expect(button(page, 'Accept invitation')).toBeEnabled();
}

test('a cookie account can join the workspace without visiting sign-in again', async ({ page }) => {
  const visits: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) visits.push(new URL(frame.url()).pathname);
  });
  await signedInInvite(page);
  await expect(page.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
  await expect(page.getByText(`You're signed in as ${email}.`, { exact: true })).toBeVisible();
  expect(visits.filter((pathname) => pathname.endsWith('/signin'))).toEqual([]);
});

test('an invitation sends a signed-out visitor to sign-in with the invitation', async ({ page }) => {
  await installApp(page);
  const query = invitation();
  await openApp(page, 'guest', query);
  // Polled: StrictMode starts this redirect more than once, and toHaveURL fails on the start that the next one cancels.
  await expect
    .poll(() => {
      const url = new URL(page.url());
      return { pathname: url.pathname, invite_token: url.searchParams.get('invite_token') };
    })
    .toEqual({ pathname: '/web/signin', invite_token: query.invite_token });
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(button(page, 'Accept invitation')).toHaveCount(0);
});

for (const setup of [false, true]) {
  test(
    setup
      ? 'an invitation refused for this origin explains the setup problem without retry'
      : 'an empty join answer with no next step leaves the invitation open with an error',
    async ({ page }) => {
      await signedInInvite(page);
      const joins = await mockRoute(page, joinPath, 'POST', () => (setup ? err(403, originError) : { json: empty }));
      const before = page.url();
      await button(page, 'Accept invitation').click();
      if (setup) await expectSetup(page);
      else await expect(page.getByRole('alert')).toHaveText("We couldn't accept this invitation. Try again.");
      await expect(page).toHaveURL(before);
      await expect(active(page)).toBeVisible();
      await expect(page.getByTestId('signed-in')).toHaveCount(0);
      expect(joins).toHaveLength(1);
    },
  );
}

test('a hosted-only bank key directs the person to the Passflow page', async ({ page }) => {
  const list = { json: { keys: [] } };
  const add = `POST ${keysPath}/add/start`;
  const server = await bankLockApi(page, {
    [`GET ${keysPath}`]: [list, list],
    [add]: [err(403, 'error.banklock.key.hosted_only')],
  });
  await page.goto(keysUrl);
  const keys = keysRegion(page);
  await keys.getByRole('button', { name: 'Add a key', exact: true }).click();
  await keys.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(keys.getByText('Add the key on the Passflow page.', { exact: true })).toBeVisible();
  expect(server.routes()).toContain(add);
});
