import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin } from './email-verification.helpers';
import { failState, onFactorPost, onState, screen, factorPaths } from './enrollment-contract.helpers';
import { test } from './hosted-page-account.helpers';
import {
  address, app, checkPath, exchangePath, expectFactor, expectSignedIn, factor, failure, foreign, hold, invite, mailed, urlError,
  urlErrorText, verifyFactor, watchFor,
} from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import {
  acme, companyAddress, companyLanding, companyPage, connectionButton, expectCompanyPage, expectCompanyPrompt, expectNotOpened,
  expectOpened, identityProvider, loginPagePath, mockCompany, okta, refuseExchange, startPath, typedLogin,
} from './sso.helpers';

test.use({ storageApp: app });

// The login page of one company on the hosted login. A finished sign-in goes to /open there, and nothing else does.

const sessions = [
  ['with nobody signed in', null],
  ['over an older session', 'previous-person'],
] as const;
const emailedCode = (page: Page) => page.locator('[autocomplete="one-time-code"]');
const notFound = 'This sign-in page was not found. Check the link, or ask your administrator for a new one.';
const readFailed = "We couldn't load this page. Try again.";
const startFailed = "We couldn't start the sign-in. Try again.";

/** Opens the page as a link does, and starts the sign-in, which comes back as the server was told to. */
async function signIn(page: Page) {
  await page.goto(companyAddress());
  await expectCompanyPage(page);
  await connectionButton(page).click();
}

test.describe('what the page shows', () => {
  test('a progress message and no button while it loads, then the company and one button', async ({ page }) => {
    await mockCompany(page);
    const release = await hold(page, loginPagePath);
    const read = page.waitForRequest('**' + loginPagePath + '**');
    await page.goto(companyAddress());
    const sent = await read;
    expect(sent.method()).toBe('GET');
    expect(Object.fromEntries(new URL(sent.url()).searchParams)).toEqual({ connection_id: okta.id });
    expect(sent.headers()['x-passflow-clientid']).toBe(app);
    await expect(page.getByTestId('sso-login-loading')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);

    release();
    await expectCompanyPage(page);
    await expect(page.getByRole('heading', { name: acme.company, exact: true })).toBeVisible();
    await expect(page.getByTestId('sso-login-loading')).toHaveCount(0);
  });

  test('the button without a company name for a connection of the whole service', async ({ page }) => {
    await mockCompany(page, { read: (route) => route.fulfill({ json: { connection: okta } }) });
    await page.goto(companyAddress());
    await expectCompanyPage(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/\S/);
    await expect(page.getByText(/undefined|null/)).toHaveCount(0);
  });

  for (const [name, account] of sessions) {
    test(`no sign-in for an address that names no page, ${name}`, async ({ page }) => {
      const { server } = await mockCompany(page, {
        account,
        read: (route) => failure(route, 404, 'error.sso.login_page.not_found', 'Operator detail'),
      });
      await page.goto(companyAddress());
      await expect(page.getByRole('heading', { name: 'Sign-in page not found', exact: true })).toBeVisible();
      await expect(page.getByText(notFound, { exact: true })).toBeVisible();
      await expect(page.getByText('Operator detail')).toHaveCount(0);
      await expect(page.getByRole('button')).toHaveCount(0);
      await expect(page.locator(typedLogin)).toHaveCount(0);
      await expectNotOpened(page, server);
    });

    test(`a failed read says so, and Try again reads the page again, ${name}`, async ({ page }) => {
      let answers = 0;
      const { server } = await mockCompany(page, {
        account,
        read: (route) => {
          answers += 1;
          return answers === 1 ? failure(route, 400, 'error.unlisted', 'Operator detail') : route.fulfill({ json: acme });
        },
      });
      await page.goto(companyAddress());
      await expect(page.getByText(readFailed, { exact: true })).toBeVisible();
      await expect(page.getByText('Operator detail')).toHaveCount(0);
      await expect(connectionButton(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await expectCompanyPage(page);
      await expect(page.getByText(readFailed, { exact: true })).toHaveCount(0);
      await expectNotOpened(page, server);
    });

    test(`a first visit waits for the button, ${name}`, async ({ page }) => {
      const { server, starts } = await mockCompany(page, { account });
      await page.goto(companyAddress());
      await expectCompanyPage(page);
      await expectNotOpened(page, server);
      await expectCompanyPage(page);
      expect(starts).toEqual([]);
    });
  }

  test('signed_in=true says that the person is signed in, and leads nowhere', async ({ page }) => {
    const { server } = await mockCompany(page, { account: 'previous-person' });
    await page.goto(companyAddress({ signed_in: 'true' }));
    await expectSignedIn(page);
    await expect(connectionButton(page)).toHaveCount(0);
    await expectNotOpened(page, server);
  });

  test('signed_in=true without a session shows the button', async ({ page }) => {
    const { server } = await mockCompany(page);
    await page.goto(companyAddress({ signed_in: 'true' }));
    await expectCompanyPage(page);
    await expectNotOpened(page, server);
  });
});

test.describe('the start', () => {
  for (const pkce of [true, false]) {
    test(`names the connection and this page as the return address, PKCE ${pkce ? 'on' : 'off'}`, async ({ page }) => {
      const { server, starts } = await mockCompany(page, { back: 'stays', pkce });
      await signIn(page);
      await expect(identityProvider(page)).toBeVisible();
      expect(starts).toHaveLength(1);
      const { body, headers } = starts[0]!;
      expect(body).toMatchObject({ connection_id: okta.id, redirect_url: companyLanding });
      expect(headers['x-passflow-clientid']).toBe(app);
      for (const name of ['provider', 'invite_token', 'login_hint']) expect(body, name).not.toHaveProperty(name);
      if (pkce) expect(body.code_challenge).toBeTruthy();
      else expect(body.code_challenge ?? '').toBe('');
      expect(server.traffic.filter((request) => new URL(request.url()).pathname.startsWith('/auth/federated/'))).toEqual([]);
    });
  }

  for (const [name, status, id, message, shown] of [
    [
      "the server's message for a known reason", 403, 'error.auth.flow.connection.required',
      'Sign in through your company to continue.', 'Sign in through your company to continue.',
    ],
    ['our own text for any other', 500, 'error.unlisted', 'Operator detail', startFailed],
  ] as const) {
    test(`that fails shows ${name}, and the button works again`, async ({ page }) => {
      const { server, starts } = await mockCompany(page, { account: 'previous-person' });
      let answers = 0;
      await page.route(
        (url) => url.pathname === startPath,
        (route) => {
          answers += 1;
          return answers === 1 ? failure(route, status, id, message) : route.fallback();
        },
      );
      const release = await hold(page, startPath);
      await signIn(page);
      await expect(connectionButton(page)).toHaveAttribute('aria-busy', 'true');
      release();
      await expect(page.getByRole('alert')).toHaveText(shown);
      await expectCompanyPage(page);
      await expectNotOpened(page, server);
      expect(starts).toEqual([]);

      await connectionButton(page).click();
      await expectOpened(page, server);
      expect(starts).toHaveLength(1);
    });
  }

  test('works from an address with a trailing slash, and comes back without it', async ({ page }) => {
    const { server, starts } = await mockCompany(page);
    await page.goto(companyAddress().replace('?', '/?'));
    await expectCompanyPage(page);
    await connectionButton(page).click();
    await expectOpened(page, server);
    expect(starts.map(({ body }) => body.redirect_url)).toEqual([companyLanding]);
  });

  test('forgets an invitation that an abandoned sign-in left in this tab', async ({ page }) => {
    const { server } = await mockCompany(page);
    await page.route('**/auth/federated/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Google page</h1>' }),
    );
    await page.goto(address('/signin', { invite_token: invite(foreign, 'team') }));
    await page.getByRole('button', { name: /google/i }).click();
    await expect(page.getByRole('heading', { name: 'Google page' })).toBeVisible();

    await signIn(page);
    await expectOpened(page, server);
    expect(server.requests(checkPath)).toEqual([]);
  });
});

for (const [name, account] of sessions) {
  test.describe(`a finished sign-in opens /open, ${name}`, () => {
    test('a plain return', async ({ page }) => {
      const { server } = await mockCompany(page, { account, back: 'finished' });
      await signIn(page);
      await expectOpened(page, server);
    });

    test('a code, after its exchange', async ({ page }) => {
      const { server } = await mockCompany(page, { account, back: 'code' });
      const release = await hold(page, exchangePath);
      const exchange = page.waitForRequest('**' + exchangePath);
      await signIn(page);
      expect((await exchange).postDataJSON()).toMatchObject({ authz_code: 'returned-code' });
      await expectNotOpened(page, server);
      release();
      await expectOpened(page, server);
      expect(server.requests(exchangePath)).toHaveLength(1);
    });

    for (const pkce of [true, false]) {
      test(`a second factor, after its code, PKCE ${pkce ? 'on' : 'off'}`, async ({ page }) => {
        const { server } = await mockCompany(page, { account, back: 'second factor', pkce });
        await signIn(page);
        await expectFactor(page);
        await expectNotOpened(page, server);
        await verifyFactor(page);
        await expectOpened(page, server);
      });
    }

    test('an emailed code, after it is typed', async ({ page }) => {
      const { server } = await mockCompany(page, { account, back: 'emailed code' });
      await signIn(page);
      await expect(emailedCode(page)).toBeVisible();
      await expectNotOpened(page, server);
      const validated = page.waitForRequest('**/auth/validate');
      await emailedCode(page).fill('246810');
      expect((await validated).postDataJSON()).toMatchObject({ challenge_id: 'return-mail', otp: '246810' });
      await expectOpened(page, server);
    });

    test('an emailed code and then a second factor', async ({ page }) => {
      const { server } = await mockCompany(page, { account, back: 'emailed code' });
      await page.route('**/auth/validate', (route) => route.fulfill({ json: factor }));
      await signIn(page);
      await emailedCode(page).fill('246810');
      await expectFactor(page);
      await expectNotOpened(page, server);
      await verifyFactor(page);
      await expectOpened(page, server);
    });
  });

  test.describe(`an unfinished sign-in never opens /open, ${name}`, () => {
    for (const [kind, expected] of [['refused by the server', 1], ['from another tab', 0]] as const) {
      test(`a code ${kind}: the failure and the button, also after a reload`, async ({ page }) => {
        const { server, state } = await mockCompany(page, { account, back: 'code' });
        await refuseExchange(page);
        if (expected) await signIn(page);
        // This tab made no start, so it has no proof for the code.
        else await page.goto(companyLanding + '&code=returned-code&user_state=state');
        await expect(page.getByRole('alert')).toHaveText(/\S/);
        await expect(page.getByText('Operator detail')).toHaveCount(0);
        await expectCompanyPrompt(page);
        for (const left of ['code', 'user_state']) expect(new URL(page.url()).searchParams.has(left), left).toBe(false);
        await expectNotOpened(page, server);
        expect(server.requests(exchangePath)).toHaveLength(expected);

        await page.reload();
        await expectCompanyPrompt(page);
        await expectNotOpened(page, server);

        state.back = 'stays';
        await connectionButton(page).click();
        await expect(identityProvider(page)).toBeVisible();
      });
    }

    for (const exit of ['a reload', 'Use a different account']) {
      test(`${exit} on the emailed code leads to the button`, async ({ page }) => {
        const { server } = await mockCompany(page, { account, back: 'emailed code' });
        const noForm = await watchFor(page, typedLogin);
        await signIn(page);
        await expect(emailedCode(page)).toBeVisible();
        await expect(page).toHaveURL((url) => url.hash === '' && url.searchParams.get('prompt') === 'login');
        if (exit === 'a reload') await page.reload();
        else await page.getByRole('button', { name: /^(Use a different account|Back to sign in)$/i }).click();
        await expectCompanyPrompt(page);
        await expect(emailedCode(page)).toHaveCount(0);
        await expectNotOpened(page, server);
        await noForm();
        expect(server.requests('/auth/validate')).toEqual([]);
      });
    }

    for (const exit of ['a reload', 'Back to sign in', 'browser Back', 'its end']) {
      test(`${exit} on the second factor leads to the button, never to the ordinary form`, async ({ page }) => {
        const { server } = await mockCompany(page, { account, back: 'second factor' });
        if (exit === 'Back to sign in') await onState(page, (route) => failState(route, 'error.not.implemented', 501));
        if (exit === 'its end') {
          await onFactorPost(page, factorPaths.totp, (route) => failure(route, 401, 'error.tfa.token.invalid', 'Operator detail'));
        }
        const noForm = await watchFor(page, typedLogin);
        await signIn(page);
        if (exit === 'Back to sign in') {
          await expect(screen(page, 'unavailable')).toBeVisible();
          await page.getByRole('button', { name: /back to sign in/i }).click();
        } else {
          await expectFactor(page);
          if (exit === 'a reload') await page.reload();
          if (exit === 'browser Back') await page.goBack();
          if (exit === 'its end') {
            await verifyFactor(page);
            await expect(screen(page, 'ended')).toBeVisible();
            await page.getByRole('button', { name: 'Sign in', exact: true }).click();
          }
        }
        if (exit === 'browser Back') await expectCompanyPage(page);
        else await expectCompanyPrompt(page);
        await expectNotOpened(page, server);
        await noForm();
      });
    }

    test('an error: our text for it, never the message of the address, and the button', async ({ page }) => {
      const { server, state } = await mockCompany(page, { account, back: 'error' });
      const noMessage = page.getByText(urlError.message);
      await signIn(page);
      await expect(page.getByText(urlErrorText, { exact: true })).toBeVisible();
      await expect(noMessage).toHaveCount(0);
      await expectCompanyPage(page);
      await expectNotOpened(page, server);

      await page.reload();
      await expectCompanyPage(page);
      await expectNotOpened(page, server);

      state.back = 'finished';
      await connectionButton(page).click();
      await expectOpened(page, server);
    });
  });
}

test('an error with the id of a connection starts nothing: our text and the button, which starts it', async ({ page }) => {
  const { server, starts } = await mockCompany(page, { back: 'finished' });
  await page.goto(companyAddress({ ...urlError, connection_id: okta.id }));
  await expect(page.getByText(urlErrorText, { exact: true })).toBeVisible();
  await expect(page.getByText(urlError.message)).toHaveCount(0);
  await expectCompanyPage(page);
  await expectNotOpened(page, server);
  expect(starts).toEqual([]);

  await connectionButton(page).click();
  await expectOpened(page, server);
  expect(starts).toHaveLength(1);
});

// With a session, a return that brought nothing is a finished sign-in.
test('a return that brought nothing, not even a session, shows the button', async ({ page }) => {
  const { server } = await mockCompany(page);
  await page.goto(companyLanding);
  await expectCompanyPage(page);
  await expectNotOpened(page, server);
});

test('a sign-in tried again after one that was left ends at /open', async ({ page }) => {
  const { server, starts, state } = await mockCompany(page, { account: 'previous-person', back: 'second factor' });
  await signIn(page);
  await expectFactor(page);
  await page.reload();
  await expectCompanyPrompt(page);
  state.back = 'finished';
  await connectionButton(page).click();
  await expectOpened(page, server);
  expect(starts.map(({ body }) => body.redirect_url)).toEqual([companyLanding, companyLanding]);
});

test('an emailed code opened from a link of the server, with a trailing slash, still ends at /open', async ({ page }) => {
  const { server } = await mockCompany(page);
  await page.goto(`${companyPage}/?appid=${app}&redirectto=${encodeURIComponent(companyPage)}&user_state=state${mailed}`);
  await emailedCode(page).fill('246810');
  await expectOpened(page, server);
});

test('an app keeps an address like that of a company page for itself', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', (request) => reads.push(new URL(request.url()).pathname));
  await page.goto(`${appOrigin}/web/sso/${okta.id}`);
  await waitForRequestsSoFar(page);
  await expect(connectionButton(page)).toHaveCount(0);
  expect(reads).not.toContain(loginPagePath);
});
