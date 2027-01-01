import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { corsHeaders } from './enrollment-contract.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { allInApp, mockSignInRequests, requestQuery } from './server-screens.helpers';
import { api, appOrigin, gateAppId, mockGateServer, signedIn, signInForm, useGateApp } from './sign-in-gate.helpers';

// Where the recovery opens, and what becomes of the administrator's link in the address.

const token = 'AB12-CD34-EF56';
const link = `recovery_token=${token}&user_id=user-1`;
const recovery = { methods: ['email_code'] };
const screens = { ...allInApp, recovery: '/recovery' };

const troubleLink = (page: Page) => page.getByRole('link', { name: 'I have trouble signing in', exact: true });
const firstStep = (page: Page) => page.getByText('Get back into your account', { exact: true });
const tokenStep = (page: Page) => page.getByText('Enter your recovery token', { exact: true });

/** What the page sends to the recovery, and what it logs. */
const watch = async (page: Page) => {
  const sent: unknown[] = [];
  await page.route('**/auth/recovery/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
    sent.push(route.request().postDataJSON());
    return route.fulfill({ headers: corsHeaders, json: { next: 'admin' } });
  });
  await page.addInitScript(() => {
    const addresses: string[] = [];
    Object.assign(window, { addresses });
    for (const name of ['pushState', 'replaceState'] as const) {
      const move = history[name];
      history[name] = function (this: History, ...args) {
        move.apply(this, args);
        addresses.push(window.location.search);
      };
    }
  });
  const logged: string[] = [];
  page.on('console', (message) => logged.push(message.text()));
  return { sent, logged };
};

/** An app whose server has every screen in the app. */
const install = async (page: Page, settings: Record<string, unknown> = {}) => {
  await mockGateServer(page, { screens, ...settings });
  await useGateApp(page, { screens: null });
  await mockSignInRequests(page);
  return watch(page);
};

const expectTokenTaken = async (page: Page, { sent, logged }: Awaited<ReturnType<typeof watch>>) => {
  await expect(tokenStep(page)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveValue(token);
  await expect(page).not.toHaveURL(/recovery_token|user_id/);
  // Every query the page ever had, not only the last one.
  const queries = await page.evaluate(() => (window as unknown as { addresses: string[] }).addresses);
  expect(queries.length).toBeGreaterThan(0);
  expect(queries.filter((query) => /recovery_token|user_id/.test(query))).toEqual([]);
  await waitForRequestsSoFar(page, api);
  expect(sent).toEqual([]);
  expect(logged.filter((text) => text.includes(token))).toEqual([]);
};

test('the sign-in links to the recovery when the app offers a way, and keeps the request', async ({ page }) => {
  await install(page, { recovery });
  await page.goto(`/signin?${new URLSearchParams(requestQuery())}`);
  await troubleLink(page).click();
  await expect(firstStep(page)).toBeVisible();
  await expect(page).toHaveURL(`${appOrigin}/recovery?${new URLSearchParams(requestQuery())}`);
});

test('without a way there is no link, and the page opens all the same', async ({ page }) => {
  await install(page);
  await page.goto(`/signin?${new URLSearchParams(requestQuery())}`);
  await expect(signInForm(page)).toBeVisible();
  await expect(troubleLink(page)).toHaveCount(0);
  await page.goto('/recovery');
  await expect(firstStep(page)).toBeVisible();
});

test('the page opens for a signed-in person', async ({ page }) => {
  await install(page, { recovery });
  await signedIn(page);
  await page.goto('/recovery');
  await expect(firstStep(page)).toBeVisible();
  await expect(page).toHaveURL(`${appOrigin}/recovery`);
});

test('after a recovery "Log in" shows the login form, also with an older session still stored', async ({ page }) => {
  await install(page, { recovery });
  await signedIn(page);
  const answers: Record<string, unknown> = {
    '/auth/recovery/verify': { next: 'set_up', expires_in: 600, set_up: ['password'], recovery_session: 'session' },
    '/auth/recovery/password': { status: 'recovered', set_up: 'password', removed: [] },
  };
  await page.route(
    (url) => url.pathname in answers,
    (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fulfill({ status: 204, headers: corsHeaders })
        : route.fulfill({ headers: corsHeaders, json: answers[new URL(route.request().url()).pathname] }),
  );
  await page.goto(`/recovery#${link}`);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Set a password' }).click();
  await page.getByLabel('New password', { exact: true }).fill('N3w-Str0ng!Password');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(signInForm(page)).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/signin');
});

test('after a password reset too', async ({ page }) => {
  await install(page);
  await signedIn(page);
  await page.route('**/auth/password/change', (route) => route.fulfill({ json: { status: 'password_changed' } }));
  await page.goto('/password/reset?token=reset-token');
  await page.locator('#password').fill('N3w-Str0ng!Password');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(signInForm(page)).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/signin');
});

test.describe("the administrator's link leaves the address and waits for Continue", () => {
  test('in a fragment', async ({ page }) => {
    const server = await install(page);
    await page.goto(`/recovery#${link}`);
    await expectTokenTaken(page, server);
    await expect(page).toHaveURL(`${appOrigin}/recovery`);

    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect.poll(() => server.sent.length).toBe(1);
    expect(server.sent[0]).toMatchObject({ method: 'admin_token', code: token, user_id: 'user-1' });
  });

  test('at a hash route the server names', async ({ page }) => {
    const server = await install(page, { screens: { ...screens, recovery: '/#/recovery' } });
    await page.goto(`/#/recovery?${link}`);
    await expectTokenTaken(page, server);
    await expect(page).toHaveURL(`${appOrigin}/recovery`);
  });

  for (const router of ['hash', 'controlled-hash']) {
    test(`in a flow with router=${router}`, async ({ page }) => {
      await mockGateServer(page);
      const server = await watch(page);
      await page.goto(`/in-app?router=${router}#/recovery?${link}`);
      await expectTokenTaken(page, server);
      await expect(page).toHaveURL(`${appOrigin}/in-app?router=${router}#/recovery`);
    });
  }

  test('with settings that come late', async ({ page }) => {
    const server = await install(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === '/app/settings',
      async (route) => {
        await held;
        return route.fallback();
      },
    );
    await page.goto(`/recovery#${link}`);
    await expect(page.getByRole('heading', { name: 'Checking your session', exact: true })).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/recovery#${link}`);
    release();
    await expectTokenTaken(page, server);
  });

  test('on a page that is open already', async ({ page }) => {
    const server = await install(page);
    await page.goto('/recovery');
    await expect(firstStep(page)).toBeVisible();
    await page.evaluate((fragment) => {
      window.location.hash = fragment;
    }, link);
    await expectTokenTaken(page, server);
  });
});

test('a hosted recovery gets the link in the fragment only', async ({ page }) => {
  await install(page, { screens: allInApp });
  const asked: string[] = [];
  await page.route(`${api}/web/recovery**`, (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ contentType: 'text/html', body: '<h1>Hosted recovery</h1>' });
  });
  await page.goto(`/recovery?keep=1#${link}`);
  await expect(page.getByRole('heading', { name: 'Hosted recovery' })).toBeVisible();
  await expect(page).toHaveURL(`${api}/web/recovery?appid=${gateAppId}#${link}`);
  expect(asked).toEqual([`?appid=${gateAppId}`]);
});
