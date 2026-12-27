import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, errorBody } from './email-verification.helpers';
import {
  address, app, checkPath, exchangePath, expectDestination, expectForm, expectNoDeparture, expectPrompt, expectRefusedAddress, expectSignedIn,
  factor, failure, foreign, type HostedServer, invite, joined, mailed, mockHosted, own, submit, urlError, urlErrorText, verifyFactor,
} from './hosted-page.helpers';
import { test } from './hosted-page-account.helpers';

test.use({ storageApp: app });

const general = "We couldn't continue this authentication request. Return to the service and try again.";
const notJoined = "The sign-in was not completed, so you haven't joined yet. To join, open your invitation link again.";

type Return =
  | 'signed in' | 'same person again' | 'same provider session' | 'session unchanged' | 'cancelled' | 'second factor' | 'emailed code' | 'stays';

/**
 * The provider's page sends the browser back as the server does. With PKCE on the address carries a code. With PKCE off
 * the server has made the session itself and opens the start's own `redirect_url`, its values encoded again.
 */
async function open(page: Page, pkce: boolean, account: string | null = null) {
  const server = await mockHosted(page, { pkce, providers: true, account });
  server.state.authTime = 1000;
  const state: { back: Return; error: string } = { back: 'signed in', error: urlError.error };
  await page.route('**/auth/enterprise/resolve', (route) => route.fulfill({
    json: { available: true, connections: [{ connection_id: 'work', display_name: 'Work', protocol: 'oidc' }] },
  }));
  await page.route((url) => /\/auth\/(federated\/|enterprise\/start)/.test(url.pathname), (route) => {
    if (state.back === 'stays') return route.fulfill({ contentType: 'text/html', body: '<h1>Provider</h1>' });
    const redirect = new URL(new URL(route.request().url()).searchParams.get('redirect_url') ?? '');
    const query = new URLSearchParams(redirect.search);
    let hash = '';
    if (state.back === 'cancelled') for (const [name, value] of Object.entries({ ...urlError, error: state.error })) query.set(name, value);
    else if (state.back === 'emailed code') hash = mailed;
    else if (state.back === 'second factor' && !pkce) hash = '#tfa_token=' + factor.tfa_token;
    else if (pkce) {
      query.set('code', 'returned-code');
      query.set('user_state', 'state');
    } else if (state.back === 'same provider session') {
      server.state.expiresAt = 4102444801;
    } else if (state.back !== 'session unchanged') {
      server.state.authTime = 2000;
      if (state.back === 'signed in') server.state.account = 'new-person';
    }
    const back = redirect.origin + redirect.pathname + '?' + query + hash;
    return route.fulfill({
      contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>`,
    });
  });
  return { server, state };
}

const google = (page: Page) => page.getByRole('button', { name: /google/i }).click();
const invited = (query: Record<string, string> = {}) =>
  address('/signin', { invite_token: invite(foreign, 'team'), ...query });

async function startInvited(page: Page) {
  await page.goto(invited());
  await google(page);
}

/** Starts from the invitation of a person who is signed in already. */
async function switchAccount(page: Page) {
  await page.goto(invited());
  await page.getByRole('button', { name: /^(Use another account|Switch account)$/i }).click();
  await expectPrompt(page);
  await google(page);
}

async function abandon(page: Page, state: { back: Return }) {
  state.back = 'stays';
  await startInvited(page);
  await expect(page.getByRole('heading', { name: 'Provider' })).toBeVisible();
}

async function expectJoined(page: Page, server: HostedServer) {
  await expectDestination(page, joined('team'));
  expect(server.requests(checkPath).map((request) => request.postDataJSON())).toMatchObject([{ redirect_url: foreign }]);
}

for (const pkce of [true, false]) {
  test.describe(`PKCE ${pkce ? 'on' : 'off'}`, () => {
    for (const kind of ['Google', 'Google with a page target', 'SSO', 'second factor', 'emailed code'] as const) {
      test(`a redirect sign-in with an invitation ends at its address: ${kind}`, async ({ page }) => {
        const { server, state } = await open(page, pkce);
        if (kind === 'second factor' || kind === 'emailed code') state.back = kind;
        if (kind === 'second factor' && pkce) {
          await page.route('**' + exchangePath, (route) => route.fulfill({ json: factor }));
        }
        await page.goto(invited(kind === 'Google with a page target' ? { redirectto: own + '?view=one two&x=a+b' } : {}));
        if (kind === 'SSO') {
          await page.getByRole('button', { name: 'Sign In with SSO', exact: true }).click();
          await page.getByRole('textbox', { name: 'Email', exact: true }).fill('mailbox@example.com');
          await page.getByRole('button', { name: 'Continue', exact: true }).click();
        } else {
          await google(page);
        }
        if (kind === 'second factor') await verifyFactor(page);
        if (kind === 'emailed code') await page.locator('[autocomplete="one-time-code"]').fill('246810');
        await expectJoined(page, server);
      });
    }

    for (const back of ['signed in', 'same person again'] as const) {
      test(`switching accounts with Google ends at the invitation address: ${back}`, async ({ page }) => {
        const { server, state } = await open(page, pkce, 'previous-person');
        state.back = back;
        await switchAccount(page);
        await expectJoined(page, server);
      });
    }

    test('an address the server refuses shows the refusal', async ({ page }) => {
      const { server } = await open(page, pkce);
      await page.route('**' + checkPath, (route) =>
        failure(route, 400, 'error.app.redirect.url.not.registered', 'Not registered'),
      );
      await startInvited(page);
      // With PKCE off nothing on the return proves the join.
      await expectRefusedAddress(page, pkce);
      expect(server.visits().filter((url) => url.startsWith('https://return.example.test/'))).toEqual([]);
    });

    test('a cancelled return forgets the invitation address', async ({ page }) => {
      const { server, state } = await open(page, pkce);
      state.back = 'cancelled';
      await startInvited(page);
      await submit(page);
      await expectSignedIn(page);
      await expectNoDeparture(page, server);
    });

    test('a cancelled return says the person has not joined, until a reload', async ({ page }) => {
      const { state } = await open(page, pkce);
      Object.assign(state, { back: 'cancelled', error: 'error.federated.access_denied.error' });
      await startInvited(page);
      await expect(page.getByText(notJoined, { exact: true })).toBeVisible();
      await expectForm(page);
      await page.reload();
      await expect(page.getByText(general, { exact: true })).toBeVisible();
      await expect(page.getByText(notJoined, { exact: true })).toHaveCount(0);
      await expectForm(page);
    });

    test('a plain start after an abandoned invitation does not go to its address', async ({ page }) => {
      const { server, state } = await open(page, pkce);
      await abandon(page, state);
      state.back = 'signed in';
      await page.goto(address('/signin'));
      await google(page);
      await expectSignedIn(page);
      await expectNoDeparture(page, server);
    });
  });
}

for (const [error, text] of [
  ['error.api.invite.email.mismatch', 'This invitation is for another email address. Open your invitation link again and use that address.'],
  ['error.token.invalid.error', 'This invitation link is invalid or has expired.'],
  ['error.api.invite.archived', 'This invitation link is invalid or has expired.'],
  ['error.api.invite.expired', 'This invitation has expired. Ask for a new one.'],
] as const) {
  test(`a refused invitation shows its own reason: ${error}`, async ({ page }) => {
    const { state } = await open(page, true);
    Object.assign(state, { back: 'cancelled', error });
    await startInvited(page);
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    await expectForm(page);
  });
}

for (const [error, text] of [
  ['error.token.invalid.error', 'This invitation link is invalid or has expired.'],
  ['error.federated.access_denied.error', notJoined],
] as const) {
  test(`an error that comes back to the sign-up page names the invitation: ${error}`, async ({ page }) => {
    const { state } = await open(page, true);
    await abandon(page, state);
    // The SDK's own starts land on sign-in, so the return to sign-up is opened here.
    await page.goto(address('/signup', { ...urlError, error }));
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
    await expectForm(page);
  });
}

test('a refused SSO sign-in with an invitation shows its reason and says to open the invitation again', async ({ page }) => {
  const { state } = await open(page, true);
  Object.assign(state, { back: 'cancelled', error: 'error.federated.connection.upstream_refused' });
  await page.goto(invited());
  await page.getByRole('button', { name: 'Sign In with SSO', exact: true }).click();
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('mailbox@example.com');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText(
    "Your organization's sign-in refused the request. Contact your administrator. To join, open your invitation link again.",
    { exact: true },
  )).toBeVisible();
  await expectForm(page);
});

test('a cancelled start without an invitation shows the general text', async ({ page }) => {
  const { state } = await open(page, true);
  await abandon(page, state);
  Object.assign(state, { back: 'cancelled', error: 'error.federated.access_denied.error' });
  await page.goto(address('/signin'));
  await google(page);
  await expect(page.getByText(general, { exact: true })).toBeVisible();
  await expectForm(page);
});

test('a refused exchange forgets the invitation address', async ({ page }) => {
  const { server } = await open(page, true);
  await page.route('**' + exchangePath, (route) =>
    route.fulfill({ status: 400, json: errorBody('error.invite.unlisted', 'Refused.', 400, exchangePath) }),
  );
  await startInvited(page);
  await expect(page.getByTestId('landing-failed')).toBeVisible();
  await expectNoDeparture(page, server);
  await page.unroute('**' + exchangePath);
  await page.route('**' + exchangePath, (route) => server.complete(route));
  await page.getByRole('button', { name: 'Sign in again', exact: true }).click();
  await submit(page);
  await expectSignedIn(page);
  await expectNoDeparture(page, server);
});

test('PKCE off: the session from before the start does not open the invitation address', async ({ page }) => {
  const { server, state } = await open(page, false, 'previous-person');
  state.back = 'session unchanged';
  await switchAccount(page);
  await expectSignedIn(page);
  await expectNoDeparture(page, server);
});

test('PKCE off: a new session from the same provider session ends at the invitation address once', async ({ page }) => {
  const { server, state } = await open(page, false, 'previous-person');
  state.back = 'same provider session';
  await switchAccount(page);
  await expectJoined(page, server);
  await page.goBack();
  await expectSignedIn(page);
  expect(server.visits().filter((url) => url.startsWith('https://return.example.test/'))).toHaveLength(1);
});

test('PKCE on: a refused start and then a sign-in elsewhere do not open the invitation address', async ({ page }) => {
  const { server, state } = await open(page, true);
  await abandon(page, state);
  const landing = new URL(page.url()).searchParams.get('redirect_url') ?? '';
  expect(landing).toContain('/signin?appid=');
  server.state.account = 'new-person';
  await page.goto(landing);
  await expectSignedIn(page);
  await expectNoDeparture(page, server);
});

test('PKCE off: a cancel by a signed-in person does not open the invitation address', async ({ page }) => {
  const { server, state } = await open(page, false, 'previous-person');
  state.back = 'cancelled';
  await switchAccount(page);
  await expect(page.getByText(urlErrorText + ' To join, open your invitation link again.', { exact: true })).toBeVisible();
  await expectNoDeparture(page, server);
});

test('PKCE off: a return without a session shows the form and forgets the invitation address', async ({ page }) => {
  const { server, state } = await open(page, false);
  state.back = 'session unchanged';
  await startInvited(page);
  await expect(page).toHaveURL((url) => url.searchParams.has('redirectto') && !url.searchParams.has('invite_token'));
  await expectForm(page);
  await submit(page);
  await expectSignedIn(page);
  await expectNoDeparture(page, server);
});

test('PKCE off: another sign-in address opened after an abandoned start keeps its own target', async ({ page }) => {
  const { server, state } = await open(page, false);
  await abandon(page, state);
  server.state.account = 'previous-person';
  await page.goto(address('/signin', { redirectto: own }));
  await expectDestination(page, appOrigin + own);
  expect(server.requests(checkPath)).toHaveLength(0);
});
