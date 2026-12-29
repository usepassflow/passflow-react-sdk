import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { signedJwt, signedTokens } from './hosted-landing.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import {
  api,
  app,
  appOrigin,
  askedPage,
  expectAppAt,
  gateAppId,
  loginButton,
  mockGateServer,
  oweSecondFactor,
  signedIn,
  signInWithPassword,
  useAppRouter,
  useGateApp,
} from './sign-in-gate.helpers';
import { expectPlainReads, fromServer, linkTo, mockIssuer, mockSsoStart, notFromServer, okta } from './sso.helpers';

// The app of src/dev-gate.tsx with no list of screens: a signed-out user goes to the hosted sign-in page and back.

const hostedPage = (page: Page) => page.getByRole('heading', { name: 'Hosted sign-in' });
const failed = (page: Page) => page.getByTestId('sign-in-return-failed');
const signInAgain = (page: Page) => page.getByRole('button', { name: 'Sign in again', exact: true });
const invitation = jwt({ type: 'invite', email: 'mailbox@example.com', tenant_name: 'My Workspace' });
const setupText = 'This service is not set up correctly. Contact its administrator.';

/** The hosted login: its sign-in page, its token endpoint and its sign-out. Returns the sign-ins it was asked for. */
const install = async (page: Page, settings: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
  await mockGateServer(page, settings);
  await useGateApp(page, { screens: null, ...props });
  const starts: URL[] = [];
  await page.route(`${api}/oidc/authorize**`, (route) => {
    starts.push(new URL(route.request().url()));
    return route.fulfill({ contentType: 'text/html', body: '<h1>Hosted sign-in</h1>' });
  });
  await page.route(`${api}/oidc/token`, (route) =>
    route.fulfill({
      json: {
        ...signedTokens(undefined, [gateAppId]),
        id_token: signedJwt({
          type: 'id_token',
          aud: [gateAppId],
          email: 'mailbox@example.com',
          nonce: starts.at(-1)?.searchParams.get('nonce'),
        }),
        token_type: 'Bearer',
        expires_in: 3600,
      },
    }),
  );
  return starts;
};
const answerOf = (starts: URL[], answer: Record<string, string>) =>
  `/?${new URLSearchParams({ ...answer, state: starts.at(-1)?.searchParams.get('state') ?? '' })}`;

test('a deep page goes to the hosted page and opens after it', async ({ page }) => {
  const starts = await install(page);
  await page.goto('/notes?id=7#a');
  await expect(hostedPage(page)).toBeVisible();
  expect(starts).toHaveLength(1);
  expect(starts[0]?.searchParams.get('redirect_uri')).toBe(`${appOrigin}/`);
  expect(starts[0]?.searchParams.has('max_age')).toBe(false);

  await page.goto(answerOf(starts, { code: 'hosted-code' }));
  await expectAppAt(page, '/notes?id=7#a');
  expect(starts).toHaveLength(1);
});

for (const { name, iss, issuer } of fromServer) {
  test(`a connection with ${name}: the server is asked once, without it, and the page opens without the two values`, async ({ page }) => {
    const starts = await install(page);
    const ssoStarts = await mockSsoStart(page);
    const { reads } = await mockIssuer(page, issuer);
    await page.goto(linkTo('/notes?id=7#a', iss));
    await expect(hostedPage(page)).toBeVisible();
    expect(starts.map((start) => [start.searchParams.has('connection'), start.searchParams.has('max_age')])).toEqual([
      [false, false],
    ]);
    expectPlainReads(reads, 1);
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expectAppAt(page, '/notes?id=7#a');
    expect(starts).toHaveLength(1);
    expect(ssoStarts).toEqual([]);
  });
}

test('a connection with iss at the sign-in address: the server is asked once, without it, and the app opens', async ({ page }) => {
  const starts = await install(page);
  const ssoStarts = await mockSsoStart(page);
  await page.goto(linkTo('/signin', api));
  await expect(hostedPage(page)).toBeVisible();
  expect(starts.map((start) => start.searchParams.has('connection'))).toEqual([false]);
  await page.goto(answerOf(starts, { code: 'hosted-code' }));
  await expectAppAt(page, '/');
  expect(starts).toHaveLength(1);
  expect(ssoStarts).toEqual([]);
});

test('a connection alone at the sign-in address goes along to the server', async ({ page }) => {
  const starts = await install(page);
  await page.goto(linkTo('/signin'));
  await expect(hostedPage(page)).toBeVisible();
  expect(starts.map((start) => start.searchParams.getAll('connection'))).toEqual([[okta.id]]);
});

test('after a sign-out in this tab a connection with iss goes along to the server', async ({ page }) => {
  const starts = await install(page);
  await mockIssuer(page, api);
  await signedIn(page);
  await page.goto('/notes');
  await loginButton(page).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  await page.goto(linkTo('/notes', api));
  await expect(hostedPage(page)).toBeVisible();
  expect(starts.map(({ searchParams }) => [searchParams.get('connection'), searchParams.get('max_age')])).toEqual([[okta.id, '0']]);
});

/** Leaves a sign-in unfinished: the app opened, and the person stayed on the hosted page. */
const leaveAtHostedPage = async (page: Page) => {
  await page.goto('/reports');
  await expect(hostedPage(page)).toBeVisible();
};

for (const path of ['/notes', '/signin']) {
  test(`over an unfinished sign-in, a connection with iss at ${path} asks the server once more, without it, and signs in`, async ({
    page,
  }) => {
    const starts = await install(page);
    await mockIssuer(page, api);
    await leaveAtHostedPage(page);
    await page.goto(linkTo(path, api));
    await expect.poll(() => starts.length).toBe(2);
    await expect(hostedPage(page)).toBeVisible();
    expect(starts[1]?.searchParams.has('connection')).toBe(false);
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expect(app(page)).toBeVisible();
    expect(starts).toHaveLength(2);
  });
}

test('over an unfinished sign-in after a sign-out in this tab, a connection with iss goes along to the server', async ({ page }) => {
  const starts = await install(page);
  await mockIssuer(page, api);
  await signedIn(page);
  await page.goto('/notes');
  await loginButton(page).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(hostedPage(page)).toBeVisible();
  await page.goto(linkTo('/notes', api));
  await expect.poll(() => starts.length).toBe(2);
  await expect(hostedPage(page)).toBeVisible();
  expect([starts[1]?.searchParams.get('connection'), starts[1]?.searchParams.get('max_age')]).toEqual([okta.id, '0']);
  await page.goto(answerOf(starts, { code: 'hosted-code' }));
  await expectAppAt(page, '/notes');
});

for (const [name, link] of [
  ['a connection alone at the sign-in address', linkTo('/signin')],
  ['a connection with the iss of another server', linkTo('/notes', 'https://login.example.test')],
] as const) {
  test(`over an unfinished sign-in, ${name} waits for the button`, async ({ page }) => {
    const starts = await install(page);
    await mockIssuer(page, api);
    await leaveAtHostedPage(page);
    await page.goto(link);
    await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
    await waitForRequestsSoFar(page, api);
    expect(starts).toHaveLength(1);
  });
}

for (const path of ['/notes', '/signin']) {
  test(`Back from the hosted page skips ${path} with a connection and iss`, async ({ page }) => {
    const starts = await install(page);
    await mockIssuer(page, api);
    await page.route('**/before', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Before</h1>' }));
    await page.goto('/before');
    await page.goto(linkTo(path, api));
    await expect(hostedPage(page)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Before' })).toBeVisible();
    expect(starts).toHaveLength(1);
  });
}

for (const { name, iss, issuer, reads: count } of notFromServer) {
  test(`a connection with ${name} is the app's own: the hosted page is not told, and the page keeps its address`, async ({ page }) => {
    const starts = await install(page);
    const { reads, release } = await mockIssuer(page, issuer);
    const own = linkTo('/notes?id=7#a', iss);
    await page.goto(own);
    await expect(hostedPage(page)).toBeVisible({ timeout: 20_000 });
    release();
    expect(starts.map((start) => start.searchParams.has('connection'))).toEqual([false]);
    expectPlainReads(reads, count);
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expectAppAt(page, own);
  });
}

test('a connection of the server beside an error does not go along, and its issuer is not read', async ({ page }) => {
  const starts = await install(page);
  const { reads } = await mockIssuer(page, api);
  await page.goto(linkTo('/notes?error=error.sso.unavailable', api));
  await expect(hostedPage(page).or(failed(page))).toBeVisible();
  await waitForRequestsSoFar(page, api);
  expect(starts.filter((start) => start.searchParams.has('connection'))).toEqual([]);
  expectPlainReads(reads, 0);
});

test('a refused return waits for the user, and the next sign-in ends on the asked page', async ({ page }) => {
  const starts = await install(page);
  await page.goto('/notes');
  await expect(hostedPage(page)).toBeVisible();
  await page.goto(answerOf(starts, { error: 'access_denied' }));
  await expect(failed(page)).toBeVisible();
  await waitForRequestsSoFar(page, api);
  expect(starts).toHaveLength(1);

  await signInAgain(page).click();
  await expect(hostedPage(page)).toBeVisible();
  expect(starts).toHaveLength(2);
  await page.goto(answerOf(starts, { code: 'hosted-code' }));
  await expectAppAt(page, '/notes');
});

test('an error at the return address that is not of this sign-in does not start one', async ({ page }) => {
  const starts = await install(page);
  await page.goto('/?error=server_error');
  await expect(failed(page)).toBeVisible();
  await waitForRequestsSoFar(page, api);
  expect(starts).toHaveLength(0);
});

test('a start that fails is not repeated by itself', async ({ page }) => {
  const starts = await install(page);
  let reads = 0;
  await page.route(
    (url) => url.pathname === '/app/settings',
    (route) => {
      reads += 1;
      return route.abort();
    },
  );
  await page.goto('/notes');
  await expect(failed(page)).toBeVisible();
  const before = reads;
  await waitForRequestsSoFar(page, api);
  expect(reads).toBe(before);
  expect(starts).toHaveLength(0);
  await expect(signInAgain(page)).toBeEnabled();
  expect(await askedPage(page)).toBe('/notes');
});

for (const [name, settings] of [
  ['an app that keeps its tokens in cookies', { token_delivery: 'cookie' }],
  ['an app with a client secret', { public_client: false }],
] as const) {
  test(`${name} says that it is not set up, with no button`, async ({ page }) => {
    const starts = await install(page, settings);
    await page.goto('/notes');
    await expect(failed(page).getByText(setupText)).toBeVisible();
    await expect(page.locator('.passflow-window-cover').getByRole('button')).toHaveCount(0);
    expect(starts).toHaveLength(0);
  });
}

test('a page on plain http says that it is not set up, with no button', async ({ page }) => {
  const starts = await install(page);
  // Off localhost, a browser gives a plain http page no Web Crypto.
  await page.route('http://app.example.test/**', async (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({ response: await route.fetch({ url: appOrigin + url.pathname }) });
  });
  await page.goto('http://app.example.test/notes');
  await expect(failed(page).getByText(setupText)).toBeVisible();
  await expect(page.locator('.passflow-window-cover').getByRole('button')).toHaveCount(0);
  expect(starts).toHaveLength(0);
});

for (const [name, settings] of [
  ['an older server', {}],
  ['a server that has the screens on the hosted page', { screens: { hosted_login: true } }],
] as const) {
  test(`a sign-out with no hosted session to end waits for the button, which asks for the credentials again, with ${name}`, async ({
    page,
  }) => {
    const starts = await install(page, settings);
    await signedIn(page);
    await page.goto('/notes');
    await expect(app(page)).toBeVisible();
    await loginButton(page).click();
    await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
    await waitForRequestsSoFar(page, api);
    expect(starts).toHaveLength(0);
    expect(await askedPage(page)).toBeNull();

    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(hostedPage(page)).toBeVisible();
    expect(starts[0]?.searchParams.get('max_age')).toBe('0');
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expectAppAt(page, '/');
  });
}

for (const [name, screens] of [
  ['with no list of screens', null],
  ['with a list of screens', {}],
] as const) {
  test(`after a sign-out on a public page, LoginButton asks for the credentials again in an app ${name}`, async ({ page }) => {
    const starts = await install(page, {}, { signInRequired: false, screens });
    await signedIn(page);
    await page.goto('/notes');
    await loginButton(page).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(hostedPage(page)).toBeVisible();
    expect(starts.map((start) => start.searchParams.get('max_age'))).toEqual(['0']);
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expectAppAt(page, '/notes');
  });
}

for (const [name, comeBack] of [
  ['Back', (page: Page) => page.goBack()],
  ['a second visit', (page: Page) => page.goto('/reports')],
  ['a server that dropped the answer', (page: Page) => page.goto('/')],
] as const) {
  test(`after the hosted page, ${name} gives a button that works with one click, also after a reload`, async ({ page }) => {
    const starts = await install(page);
    await page.goto('/notes');
    await expect(hostedPage(page)).toBeVisible();
    await comeBack(page);
    const button = page.getByRole('button', { name: 'Sign in', exact: true });
    await expect(button).toBeEnabled();
    await page.reload();
    await expect(button).toBeEnabled();
    await waitForRequestsSoFar(page, api);
    expect(starts).toHaveLength(1);

    await button.click();
    await expect(hostedPage(page)).toBeVisible();
    expect(starts).toHaveLength(2);
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expect(app(page)).toBeVisible();
  });
}

test('the button works again on a page the browser restores', async ({ page }) => {
  await install(page);
  // The page never leaves for the hosted one, as a page the browser froze while it left.
  await page.addInitScript(() => {
    window.navigation?.addEventListener('navigate', (event) => {
      if (event.destination.url.includes('/oidc/authorize')) event.preventDefault();
    });
  });
  await page.goto('/notes');
  const button = page.getByRole('button', { name: 'Sign in', exact: true });
  await expect(button).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(button).toBeEnabled();
});

test('a password and its second factor stay in an app where every other flow is hosted', async ({ page }) => {
  const starts = await install(page, {}, { screens: { signIn: 'ours' } });
  await oweSecondFactor(page);
  await page.goto('/notes');
  await signInWithPassword(page);
  await expect(page).toHaveURL(`${appOrigin}/two-factor-verify`);
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
  await expectAppAt(page, '/notes');
  expect(starts).toHaveLength(0);
});

for (const router of ['react-router', 'tanstack'] as const) {
  test(`a ${router} link to the sign-in starts the hosted one once`, async ({ page }) => {
    const starts = await install(page, {}, { signInRequired: false, screens: {} });
    await useAppRouter(page, router);
    await page.goto('/notes');
    await page.getByRole('link', { name: 'Sign-in page' }).click();
    await expect(hostedPage(page)).toBeVisible();
    await waitForRequestsSoFar(page, api);
    expect(starts).toHaveLength(1);
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expectAppAt(page, '/notes');
    expect(starts).toHaveLength(1);
  });

  test(`Back from the hosted sign-in after a ${router} link returns to the page before`, async ({ page }) => {
    const starts = await install(page, {}, { signInRequired: false, screens: {} });
    await useAppRouter(page, router);
    await page.goto('/notes');
    await page.getByRole('link', { name: 'Sign-in page' }).click();
    await expect(hostedPage(page)).toBeVisible();
    await page.goBack();
    await expectAppAt(page, '/notes');
    await waitForRequestsSoFar(page, api);
    expect(starts).toHaveLength(1);

    await page.getByRole('link', { name: 'Sign-in page' }).click();
    await expect(hostedPage(page)).toBeVisible();
    expect(starts).toHaveLength(2);
  });

  test(`a page behind a ${router} guard opens after the hosted sign-in`, async ({ page }) => {
    const starts = await install(page, {}, { signInRequired: false, screens: {} });
    await useAppRouter(page, router);
    await page.goto('/private?id=7#a');
    await expect(hostedPage(page)).toBeVisible();
    await page.goto(answerOf(starts, { code: 'hosted-code' }));
    await expectAppAt(page, '/private?id=7#a');
  });

  test(`a sign-out on a page behind a ${router} guard starts no hosted sign-in by itself`, async ({ page }) => {
    const starts = await install(page, {}, { signInRequired: false, screens: {} });
    await useAppRouter(page, router);
    await signedIn(page);
    await page.goto('/private?id=7#a');
    await expectAppAt(page, '/private?id=7#a');
    await loginButton(page).click();
    await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
    await waitForRequestsSoFar(page, api);
    expect(starts).toHaveLength(0);
    expect(await askedPage(page)).toBeNull();
  });

  for (const link of ['Sign-in page', 'Private']) {
    test(`after a sign-out, the ${router} link "${link}" starts the hosted sign-in at once`, async ({ page }) => {
      const starts = await install(page, {}, { signInRequired: false, screens: {} });
      await useAppRouter(page, router);
      await signedIn(page);
      await page.goto('/notes');
      await loginButton(page).click();
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
      await page.getByRole('link', { name: link }).click();
      await expect(hostedPage(page)).toBeVisible();
      expect(starts).toHaveLength(1);
      expect(starts[0]?.searchParams.get('max_age')).toBe('0');
    });
  }
}

test('Switch account on an invitation goes to the hosted sign-in, also on the page a sign-in came back to', async ({
  page,
}) => {
  const starts = await install(page, {}, { screens: { invitation: 'ours' } });
  await page.goto(`/signin?invite_token=${invitation}`);
  await expect(hostedPage(page)).toBeVisible();
  await page.goto(answerOf(starts, { code: 'hosted-code' }));
  await page.getByRole('button', { name: 'Switch account' }).click();
  await expect(hostedPage(page)).toBeVisible();
  expect(starts).toHaveLength(2);
  expect(starts[1]?.searchParams.get('max_age')).toBe('0');
});

test('the links of the sign-in screen open the hosted sign-up and password reset', async ({ page }) => {
  const starts = await install(page, {}, { screens: { signIn: 'ours' } });
  await page.route(`${api}/web/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Hosted page</h1>' }));
  await page.goto('/notes');
  await page.getByRole('link', { name: 'Forgot Password?' }).click();
  await expect(page.getByRole('heading', { name: 'Hosted page' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/web/forgot-password');
  expect(new URL(page.url()).searchParams.get('default_method')).toBe('email_or_username');

  await page.goto('/notes');
  await page.getByRole('link', { name: 'Sign Up' }).click();
  await expect(hostedPage(page)).toBeVisible();
  expect(starts).toHaveLength(1);
  expect(starts[0]?.searchParams.get('prompt')).toBe('create');
});

for (const [name, link, forwarded] of [
  [
    'an invitation',
    `/invitation?invite_token=${invitation}&utm=1`,
    `/web/invitation?invite_token=${invitation}&appId=${gateAppId}`,
  ],
  ['a password reset', '/password/reset?token=reset-token&utm=1', `/web/password/reset?token=reset-token&appId=${gateAppId}`],
] as const) {
  test(`${name} link is forwarded to its hosted page, and Back returns to the page before`, async ({ page }) => {
    const starts = await install(page, {}, { signInRequired: false, screens: {} });
    await page.route(`${api}/web/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Hosted page</h1>' }));
    await page.goto('/notes');
    await expect(app(page)).toBeVisible();
    await page.goto(link);
    await expect(page.getByRole('heading', { name: 'Hosted page' })).toBeVisible();
    expect(page.url()).toBe(api + forwarded);
    expect(starts).toHaveLength(0);
    await page.goBack();
    await expect(page).toHaveURL(`${appOrigin}/notes`);
  });
}
