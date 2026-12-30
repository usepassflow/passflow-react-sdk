import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { callTool, installAgentTools, toolNames } from './agent-tools.helpers';
import { setupText } from './cookie-app.helpers';
import { appOrigin, tokens } from './email-verification.helpers';
import { start as nativeStart, setupNative } from './google-native.helpers';
import { address, failure, hold, mockHosted, mount, verifyFactor, watchFor } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { fillCredentials, setupPasswordless, successUrl } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';
import nativeSettings from './responses/app-settings-google-native.json';
import { allInApp, mockSignInRequests } from './server-screens.helpers';
import {
  api,
  app,
  askedPage,
  expectAppAt,
  loginButton,
  mockGateServer,
  signedIn,
  signInForm,
  signInWithPassword,
  useGateApp,
} from './sign-in-gate.helpers';
import {
  auth0,
  companyAddress,
  companyLoginPath,
  companyRequired,
  companyRequiredText,
  connectionBeside,
  connectionButton,
  expectOpened,
  expectPlainReads,
  fromServer,
  identityProvider,
  linkTo,
  mockCompany,
  mockIssuer,
  mockSsoStart,
  notFromServer,
  okta,
  requestsTo,
  startPath,
  typedLogin,
} from './sso.helpers';

// What the settings of an app say about SSO, on its sign-in form, and connection= in the address of an app.

const password = { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } };
const google = { type: 'fim', strategy: { fim_type: 'google' } };
const passkey = { type: 'passkey', strategy: {} };
const everyMethod = [password, google, passkey];

const beside = { enabled: true, only: false, connections: [okta, auth0] };
const only = { enabled: true, only: true, connections: [okta] };
const companiesOnly = { enabled: true, only: false, connections: [] };

const companyAddressText = "Sign in at your company's sign-in address.";
const startFailed = "We couldn't start the sign-in. Try again.";
const googleButton = (page: Page) => page.getByRole('button', { name: /google/i });

const serveSettings = (
  page: Page,
  sso: unknown,
  auth_strategies: unknown[] = everyMethod,
  more: Record<string, unknown> = {},
) =>
  page.route(
    (url) => url.pathname === '/app/settings',
    (route) =>
      route.fulfill({
        json: {
          ...appSettings,
          active: true,
          pkce_enabled: false,
          force_passwordless_login: false,
          defaults: { redirect: successUrl },
          auth_strategies,
          ...(sso ? { sso } : {}),
          ...more,
        },
      }),
  );

/** An app with its own sign-in form at /web. */
async function mockApp(page: Page, sso: unknown, auth_strategies?: unknown[]) {
  await setupPasswordless(page, { pkce: false });
  await serveSettings(page, sso, auth_strategies);
  return mockSsoStart(page);
}

/** The page before the app, so that Back has somewhere to go. */
async function openFrom(page: Page, path: string) {
  await page.route('**/before', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Before</h1>' }));
  await page.goto('/before');
  await page.goto(path);
}

async function expectUsualMethods(page: Page) {
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(signInForm(page)).toBeVisible();
  await expect(googleButton(page)).toBeEnabled();
}

async function expectOnlySso(page: Page) {
  await expect(connectionButton(page)).toBeEnabled();
  await expect(page.getByRole('button')).toHaveCount(1);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.locator(typedLogin)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /sign up|forgot/i })).toHaveCount(0);
  await expect(page.getByText(/or continue with/i)).toHaveCount(0);
}

async function expectNoStart(page: Page, starts: unknown[], count = 0) {
  await waitForRequestsSoFar(page, api);
  expect(starts).toHaveLength(count);
}

test.describe('the settings of the app', () => {
  for (const [name, sso] of [
    ['no word about SSO', undefined],
    ['SSO turned off', { enabled: false, only: false, connections: [okta] }],
    ['only company connections', companiesOnly],
  ] as const) {
    test(`${name}: the usual form and nothing about SSO`, async ({ page }) => {
      await mockApp(page, sso);
      await page.goto('/web/signin');
      await expectUsualMethods(page);
      await expect(page.getByRole('link', { name: 'Sign Up' })).toBeVisible();
      for (const connection of [okta, auth0]) {
        await expect(page.getByRole('button', { name: new RegExp(connection.name) })).toHaveCount(0);
      }
      await expect(page.getByText(/SSO|company/i)).toHaveCount(0);
    });
  }

  test('connections beside other methods: a button with the name of each, under "Or continue with"', async ({ page }) => {
    const starts = await mockApp(page, beside);
    await page.goto('/web/signin');
    await expectUsualMethods(page);
    const line = page.getByText(/^or continue with$/i);
    await expect(line).toBeVisible();
    const top = async (locator: ReturnType<typeof connectionBeside>) => (await locator.boundingBox())?.y ?? Number.NaN;
    for (const connection of [okta, auth0]) {
      await expect(connectionBeside(page, connection.name)).toBeEnabled();
      await expect(connectionButton(page, connection.name)).toHaveCount(0);
      expect(await top(connectionBeside(page, connection.name))).toBeGreaterThan(await top(line));
    }

    await connectionBeside(page, auth0.name).click();
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => body.connection_id)).toEqual([auth0.id]);
    await page.goBack();
    await expectUsualMethods(page);
    await expect(connectionBeside(page)).toBeEnabled();
    await expectNoStart(page, starts, 1);
  });

  test('a connection as the only method, though others are allowed, says "Continue with"', async ({ page }) => {
    await mockApp(page, { ...beside, connections: [okta] }, []);
    await page.goto('/web/signin');
    await expect(connectionButton(page)).toBeEnabled();
    await expect(page.getByText(/or continue with/i)).toHaveCount(0);
  });

  test('a connection as the only method offers no sign-up and no reset: their addresses lead to the form', async ({ page }) => {
    await mockApp(page, { ...beside, connections: [okta] }, []);
    for (const path of ['signin', 'signup', 'forgot-password']) {
      await page.goto(`/web/${path}`);
      await expect(connectionButton(page)).toBeEnabled();
      await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
      await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveCount(0);
    }
  });

  test('a connection beside a provider alone keeps the link to sign-up', async ({ page }) => {
    await mockApp(page, { ...beside, connections: [okta] }, [google]);
    await page.goto('/web/signin');
    await expect(connectionButton(page)).toBeEnabled();
    await page.getByRole('link', { name: 'Sign Up' }).click();
    await expect(googleButton(page)).toBeEnabled();
  });

  test('a start from the form that fails shows the reason, and both ways work again', async ({ page }) => {
    const starts = await mockApp(page, beside);
    let answers = 0;
    await page.route(
      (url) => url.pathname === startPath,
      (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        answers += 1;
        return answers === 1 ? failure(route, 500, 'error.unlisted', 'Operator detail') : route.fallback();
      },
    );
    await page.goto('/web/signin');
    await connectionBeside(page).click();
    await expect(page.getByRole('alert')).toHaveText(startFailed);
    await expect(page.getByLabel('Email', { exact: true })).toBeEnabled();
    await expect(googleButton(page)).toBeEnabled();
    await connectionBeside(page).click();
    await expect(identityProvider(page)).toBeVisible();
    expect(starts).toHaveLength(1);
  });

  test('a double click on a connection makes one start, and every other way in is locked until it ends', async ({ page }) => {
    const starts = await mockApp(page, beside);
    const release = await hold(page, startPath);
    let sent = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === startPath) sent += 1;
    });
    await page.goto('/web/signin');
    await fillCredentials(page);
    const others = [
      signInForm(page),
      googleButton(page),
      connectionBeside(page, auth0.name),
      page.getByRole('button', { name: 'Sign In with a Passkey', exact: true }),
    ];
    for (const button of others) await expect(button).toBeEnabled();

    await connectionBeside(page).dblclick();
    await expect.poll(() => sent).toBeGreaterThan(0);
    for (const button of others) await expect(button).toBeDisabled();
    expect(sent).toBe(1);
    release();
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => body.connection_id)).toEqual([okta.id]);
  });

  test('only SSO: its button, no other way to sign in, and no tool for one', async ({ page }) => {
    await installAgentTools(page);
    const starts = await mockApp(page, only);
    await page.goto('/web/signin');
    await expectOnlySso(page);
    // These two only tell. They are there on every page of an app.
    expect((await toolNames(page)).sort()).toEqual(['get_auth_status', 'list_auth_methods']);
    expect(await callTool(page, 'list_auth_methods')).not.toMatch(/google|email|username|phone/i);
    await connectionButton(page).click();
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => body.connection_id)).toEqual([okta.id]);
  });

  test('the same page offers the tools when SSO is one of several ways', async ({ page }) => {
    await installAgentTools(page);
    await mockApp(page, beside);
    await page.goto('/web/signin');
    await expect.poll(() => toolNames(page)).toContain('sign_in_password');
    expect(await callTool(page, 'open_sign_up')).toContain('The sign-up form is opening.');
  });

  for (const [name, sso, prompts] of [
    ['only SSO', only, 0],
    ['SSO beside Google', beside, 1],
  ] as const) {
    test(`${name}: Google ${prompts ? 'opens' : 'does not open'} by itself for a person who used it last`, async ({ page }) => {
      const native = await setupNative(page, { returning: true, behaviour: 'hold' });
      await serveSettings(page, sso, nativeSettings.auth_strategies, { google: nativeSettings.google });
      await page.goto('/web/signin');
      if (prompts) {
        await expect.poll(() => native.calls.length).toBe(1);
        return;
      }
      await expectOnlySso(page);
      await waitForRequestsSoFar(page, api);
      expect(native.calls).toEqual([]);
      expect(native.count(nativeStart)).toBe(0);
    });
  }

  test('only SSO with no connection says that the service is not set up', async ({ page }) => {
    await mockApp(page, { ...only, connections: [] });
    await page.goto('/web/signin');
    await expect(page.getByText(setupText, { exact: true })).toBeVisible();
    await expect(page.locator(typedLogin)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /google|passkey|sign in/i })).toHaveCount(0);
  });

  test('only company connections and no other method: the way to them in place of an empty form', async ({ page }) => {
    await mockApp(page, companiesOnly, []);
    await page.goto('/web/signin');
    await expect(page.getByText(companyAddressText, { exact: true })).toBeVisible();
    await expect(page.locator(typedLogin)).toHaveCount(0);
    await expect(signInForm(page)).toHaveCount(0);
  });

  for (const path of ['signup', 'forgot-password']) {
    test(`only SSO: /${path} leads to the sign-in in its place, with the same query and no form on the way`, async ({
      page,
    }) => {
      await mockApp(page, only);
      const noForm = await watchFor(page, typedLogin);
      await openFrom(page, `/web/${path}?keep=one%20two`);
      await expectOnlySso(page);
      await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && url.searchParams.get('keep') === 'one two');
      await noForm();
      await page.goBack();
      await expect(page.getByRole('heading', { name: 'Before' })).toBeVisible();
    });

    test(`only SSO: /${path} of the hosted login leads to the button, not to the end of an older session`, async ({ page }) => {
      const server = await mockHosted(page, { account: 'previous-person' });
      await serveSettings(page, only, everyMethod, { defaults: {} });
      const noForm = await watchFor(page, `${typedLogin}, [data-testid="signed-in"]`);
      await page.goto(address(`/${path}`, { redirectto: `${mount}/destination` }));
      await expectOnlySso(page);
      await expect(page).toHaveURL(
        (url) => url.pathname === `${mount}/signin` && url.searchParams.get('redirectto') === `${mount}/destination`,
      );
      await noForm();
      expect(server.visits().filter((url) => new URL(url).pathname === `${mount}/destination`)).toEqual([]);
    });
  }

  test('without that setting the sign-up and the reset stay where they are', async ({ page }) => {
    await mockApp(page, beside);
    await page.goto('/web/signup');
    await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
    await page.goto('/web/forgot-password?default_method=email_or_username');
    await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeVisible();
  });
});

test.describe('connection= in the address of the form', () => {
  const linked = `/web/signin?keep=1&connection=${okta.id}`;
  const withoutConnection = (url: URL) =>
    url.pathname === '/web/signin' && !url.searchParams.has('connection') && url.searchParams.get('keep') === '1';

  test('starts SSO at once, one time: Back and a reload show the plain form', async ({ page }) => {
    const starts = await mockApp(page, beside);
    await openFrom(page, linked);
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => body.connection_id)).toEqual([okta.id]);

    await page.goBack();
    await expect(page).toHaveURL(withoutConnection);
    await expectUsualMethods(page);
    await expectNoStart(page, starts, 1);

    await page.reload();
    await expectUsualMethods(page);
    await expectNoStart(page, starts, 1);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Before' })).toBeVisible();
  });

  test('shows that it is working, without the form, and has left the address by then', async ({ page }) => {
    const starts = await mockApp(page, beside);
    const release = await hold(page, startPath);
    const noForm = await watchFor(page, typedLogin);
    await page.goto(linked);
    await expect(page.getByTestId('sso-starting')).toBeVisible();
    await expect(page).toHaveURL(withoutConnection);
    await noForm();
    release();
    await expect(identityProvider(page)).toBeVisible();
    expect(starts).toHaveLength(1);
  });

  test('starts a connection of a company, which the settings never list', async ({ page }) => {
    const starts = await mockApp(page, companiesOnly);
    await page.goto('/web/signin?connection=conn-acme');
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => body.connection_id)).toEqual(['conn-acme']);
  });

  test('starts nothing in an app with SSO off, and says why', async ({ page }) => {
    const starts = await mockApp(page, { ...beside, enabled: false });
    await page.goto(linked);
    await expect(page.getByText("Your organization's sign-in is unavailable. Try again later.", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(withoutConnection);
    await expectUsualMethods(page);
    await expectNoStart(page, starts);
  });

  for (const [name, error, connection] of [
    ['an error and a connection', 'error.sso.unavailable', { connection: okta.id }],
    ['the refusal of a login that a company requires', companyRequired, { connection_id: 'okta-1' }],
  ] as const) {
    const text =
      error === companyRequired ? companyRequiredText : "Your organization's sign-in is unavailable. Try again later.";
    const message = 'Call 555-0100 to unlock your account.';
    const query = { ...connection, error, message };

    /** Our own text, and no request for a start until the person clicks the connection, whatever else they do. */
    const expectOnlyAClickStarts = async (page: Page, starts: Awaited<ReturnType<typeof mockSsoStart>>, button = okta) => {
      const asks = requestsTo(page, companyLoginPath);
      await page.route('**/auth/login', (route) => failure(route, 401, 'error.unlisted', 'Refused'));
      await expectNoStart(page, starts);
      const login = page.waitForResponse('**/auth/login');
      await signInWithPassword(page);
      await (await login).finished();
      await expectUsualMethods(page);
      // The refused password makes the page ask about the company of the email, one time.
      await expect.poll(() => asks.map((ask) => ask.postDataJSON())).toEqual([{ email: 'mailbox@example.com' }]);
      await expectNoStart(page, starts);

      await connectionBeside(page, button.name).click();
      await expect(identityProvider(page)).toBeVisible();
      expect(starts.map(({ body }) => body.connection_id)).toEqual([button.id]);
    };
    const expectOwnText = async (page: Page) => {
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await expect(page.getByText(message)).toHaveCount(0);
    };

    test(`the form of the hosted login starts nothing by itself with ${name}`, async ({ page }) => {
      await mockHosted(page, { providers: true });
      const starts = await mockSsoStart(page);
      await page.goto(address('/signin', query));
      await expectOwnText(page);
      await expectUsualMethods(page);
      await expectOnlyAClickStarts(page, starts, { id: 'work', name: 'Work', provider: 'oidc' });
    });

    const goesBack = error !== companyRequired;
    test(`the form of an app starts nothing ${goesBack ? 'after "Go back" from' : 'and shows at once with'} ${name}`, async ({ page }) => {
      const starts = await mockApp(page, beside);
      await page.goto(`/web/signin?${new URLSearchParams({ ...query, keep: '1' })}`);
      await expectOwnText(page);
      await expectNoStart(page, starts);
      const goBack = page.getByRole('button', { name: 'Go back', exact: true });
      if (goesBack) await goBack.click();
      else await expect(goBack).toHaveCount(0);
      await expectUsualMethods(page);
      await expect(page).toHaveURL(withoutConnection);
      await expectOnlyAClickStarts(page, starts);
    });
  }

  for (const [name, strategies] of [
    ['the form', everyMethod],
    ['the way to the company page', []],
  ] as const) {
    for (const [reason, id, text, shown] of [
      [
        "the server's message",
        'error.auth.flow.connection.required',
        'Sign in with Okta to continue.',
        'Sign in with Okta to continue.',
      ],
      ['our own text', 'error.unlisted', 'Operator detail', startFailed],
    ] as const) {
      test(`a start that fails shows ${name} with ${reason}, and is not repeated`, async ({ page }) => {
        await mockApp(page, companiesOnly, [...strategies]);
        let tries = 0;
        await page.route(
          (url) => url.pathname === startPath,
          (route) => {
            if (route.request().method() !== 'POST') return route.fallback();
            tries += 1;
            return failure(route, 403, id, text);
          },
        );
        await page.goto(linked);
        await expect(page.getByRole('alert').filter({ hasText: shown })).toBeVisible();
        if (strategies.length) await expectUsualMethods(page);
        await expect(page).toHaveURL(withoutConnection);
        await page.reload();
        if (strategies.length) await expectUsualMethods(page);
        else await expect(page.getByText(companyAddressText, { exact: true })).toBeVisible();
        await waitForRequestsSoFar(page, api);
        expect(tries).toBe(1);
      });
    }
  }

  test("keeps Google's own prompt closed while it starts", async ({ page }) => {
    const native = await setupNative(page, { returning: true });
    await serveSettings(page, beside, nativeSettings.auth_strategies, { google: nativeSettings.google });
    await mockSsoStart(page);
    const release = await hold(page, startPath);
    await page.goto(linked);
    await expect(page.getByTestId('sso-starting')).toBeVisible();
    await waitForRequestsSoFar(page, api);
    expect(native.calls).toEqual([]);
    release();
    await expect(identityProvider(page)).toBeVisible();
  });
});

test.describe('connection= in an app that shows the sign-in itself', () => {
  const back = (redirectUrl: string) => `${redirectUrl}?code=sso-code&user_state=state`;
  const open = async (page: Page, answer?: typeof back, settings: Record<string, unknown> = {}) => {
    await mockGateServer(page, { sso: beside, ...settings });
    await useGateApp(page);
    await page.route('**/auth/pkce_exchange', (route) => route.fulfill({ json: tokens() }));
    return mockSsoStart(page, answer);
  };
  const withoutTheTwo = (url: URL) =>
    url.pathname === '/signin' && !url.searchParams.has('connection') && !url.searchParams.has('iss');

  for (const { name, iss, issuer } of fromServer) {
    test(`from another page, with ${name}: the server is asked once, without the connection, and the page opens without the two values`, async ({
      page,
    }) => {
      const starts = await open(page, back);
      const server = await mockSignInRequests(page, { hasSession: true });
      const { reads } = await mockIssuer(page, issuer);
      const noForm = await watchFor(page, typedLogin);
      await page.goto(linkTo('/notes?id=7#a', iss));
      await expectAppAt(page, '/notes?id=7#a');
      await noForm();
      expect(server.starts.map(({ searchParams }) => [searchParams.has('connection'), searchParams.has('max_age')])).toEqual([
        [false, false],
      ]);
      expect(starts).toEqual([]);
      expectPlainReads(reads, 1);
    });
  }

  for (const [name, settings] of [
    ['an app that keeps its tokens in cookies', { token_delivery: 'cookie' }],
    ['an app with a client secret', { public_client: false }],
  ] as const) {
    for (const path of ['/notes', '/signin']) {
      test(`${name} starts SSO with the connection of the server at ${path}`, async ({ page }) => {
        const starts = await open(page, undefined, settings);
        const server = await mockSignInRequests(page, { hasSession: true });
        await mockIssuer(page, api);
        await page.goto(linkTo(path, api));
        await expect(identityProvider(page)).toBeVisible();
        expect(starts.map(({ body }) => body.connection_id)).toEqual([okta.id]);
        expect(server.starts).toEqual([]);
      });
    }
  }

  test('when the request to the server cannot start, SSO starts with the connection', async ({ page }) => {
    const starts = await open(page, undefined, { pkce_enabled: false });
    const server = await mockSignInRequests(page, { hasSession: true });
    // Such a request needs Web Crypto. SSO without PKCE does not.
    await page.addInitScript(() => Object.defineProperty(crypto, 'subtle', { value: undefined }));
    await page.goto(linkTo('/signin', api));
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => body.connection_id)).toEqual([okta.id]);
    expect(server.starts).toEqual([]);
  });

  test('a server that refuses the request is not asked again, and no SSO starts', async ({ page }) => {
    const starts = await open(page);
    await mockIssuer(page, api);
    let asked = 0;
    await page.route(`${api}/oidc/authorize**`, (route) => {
      asked += 1;
      const state = new URL(route.request().url()).searchParams.get('state') ?? '';
      const answer = `${appOrigin}/?${new URLSearchParams({ error: 'access_denied', state })}`;
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(answer)})</script>` });
    });
    await page.goto(linkTo('/notes', api));
    await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first()).toBeVisible();
    await expectNoStart(page, starts);
    expect(asked).toBe(1);
  });

  test('a server that gave no answer is asked again when it opens the app again, no SSO starts, and Back skips the address', async ({
    page,
  }) => {
    const starts = await open(page);
    await mockIssuer(page, api);
    let asked = 0;
    await page.route(`${api}/oidc/authorize**`, (route) => {
      asked += 1;
      return route.fulfill({ contentType: 'text/html', body: '<h1>No answer</h1>' });
    });
    const noAnswer = page.getByRole('heading', { name: 'No answer' });
    await openFrom(page, linkTo('/notes', api));
    await expect(noAnswer).toBeVisible();
    expect(asked).toBe(1);
    await page.goto(linkTo('/notes', api));
    await expect.poll(() => asked).toBe(2);
    await expect(noAnswer).toBeVisible();
    await page.goBack();
    await expect(noAnswer).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Before' })).toBeVisible();
    expect(starts).toEqual([]);
  });

  test('after a sign-out in this tab it starts SSO: Back from the identity provider shows the form, and a password opens the page', async ({
    page,
  }) => {
    const starts = await open(page);
    const server = await mockSignInRequests(page, { hasSession: true });
    await mockIssuer(page, api);
    await signedIn(page);
    await page.goto('/');
    await loginButton(page).click();
    await expect(signInForm(page)).toBeVisible();
    await page.goto(linkTo('/notes?id=7#a', api));
    await expect(identityProvider(page)).toBeVisible();
    expect(starts.map(({ body }) => [body.connection_id, body.redirect_url])).toEqual([[okta.id, `${appOrigin}/`]]);
    expect(server.starts).toEqual([]);
    await page.goBack();
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL(withoutTheTwo);
    await expectNoStart(page, starts, 1);
    expect(await askedPage(page)).toBe('/notes?id=7#a');
    await signInWithPassword(page);
    await expectAppAt(page, '/notes?id=7#a');
    await expectNoStart(page, starts, 1);
  });

  for (const { name, iss, issuer, reads: count } of notFromServer) {
    test(`from another page, with ${name}: the form is plain, and the page keeps its address`, async ({ page }) => {
      const starts = await open(page, back);
      const { reads, release } = await mockIssuer(page, issuer);
      const own = linkTo('/notes?id=7#a', iss);
      await page.goto(own);
      await expect(signInForm(page)).toBeVisible({ timeout: 20_000 });
      release();
      await expect(page).toHaveURL((url) => url.pathname === '/signin' && !url.searchParams.has('connection'));
      await expectNoStart(page, starts);
      expect(await askedPage(page)).toBe(own);
      await signInWithPassword(page);
      await expectAppAt(page, own);
      await expectNoStart(page, starts);
      expectPlainReads(reads, count);
    });
  }

  for (const iss of [undefined, api]) {
    test(`on the form's own address ${iss ? 'with iss: the server is asked once, without the connection' : 'without iss: SSO starts at once'}, and it ends in the app`, async ({
      page,
    }) => {
      const starts = await open(page, back);
      const server = await mockSignInRequests(page, { hasSession: true });
      const { reads } = await mockIssuer(page, api);
      await page.goto(linkTo('/signin', iss));
      await expectAppAt(page, '/');
      expectPlainReads(reads, 0);
      expect(starts.map(({ body }) => body.connection_id)).toEqual(iss ? [] : [okta.id]);
      expect(server.starts.map((start) => start.searchParams.has('connection'))).toEqual(iss ? [false] : []);
    });
  }

  test('from another page, with an error beside the pair: nothing starts, also after a refused password', async ({ page }) => {
    const starts = await open(page, back);
    const { reads } = await mockIssuer(page, api);
    await page.route('**/auth/login', (route) => failure(route, 401, 'error.unlisted', 'Refused'));
    await page.goto(linkTo('/notes?error=error.sso.unavailable', api));
    await expect(signInForm(page)).toBeVisible();
    await expectNoStart(page, starts);

    const login = page.waitForResponse('**/auth/login');
    await signInWithPassword(page);
    await (await login).finished();
    await expect(connectionBeside(page)).toBeEnabled();
    await expectNoStart(page, starts);
    expectPlainReads(reads, 0);
  });

  test('a signed-in user stays on the page, and a sign-out there starts nothing', async ({ page }) => {
    const starts = await open(page, back);
    await signedIn(page);
    const { reads } = await mockIssuer(page, api);
    await page.goto(linkTo('/notes', api));
    await expect(app(page)).toBeVisible();
    await expectNoStart(page, starts);
    expectPlainReads(reads, 0);

    await loginButton(page).click();
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === '/signin' && !url.searchParams.has('connection'));
    await expectNoStart(page, starts);
  });

  test('without connection= nothing starts by itself', async ({ page }) => {
    const starts = await open(page, back);
    await page.goto('/notes?id=7');
    await expect(connectionBeside(page)).toBeEnabled();
    await expectNoStart(page, starts);
    await connectionBeside(page).click();
    await expectAppAt(page, '/notes?id=7');
  });
});

for (const [name, screens] of [
  ['with its sign-in on the hosted page', { hosted_login: true }],
  ['that shows the sign-in itself', allInApp],
] as const) {
  test(`a company sign-in with a second factor asks the person for one code in all, in an app ${name}`, async ({ page }) => {
    const { server: company, starts } = await mockCompany(page, { back: 'second factor' });
    await page.goto(companyAddress());
    await connectionButton(page).click();
    await verifyFactor(page);
    await expectOpened(page, company);
    const asksForAFactor = () => company.traffic.filter((request) => new URL(request.url()).pathname.includes('/auth/2fa'));
    const factorRequests = asksForAFactor().length;
    expect(factorRequests).toBeGreaterThan(0);

    // The server now opens the start address of the app. It has the session of the sign-in above.
    await mockGateServer(page, { screens, sso: { enabled: true, only: false, connections: [] } });
    await useGateApp(page, { screens: null });
    const server = await mockSignInRequests(page, { hasSession: company.state.account === 'new-person' });
    await mockIssuer(page, api);
    const noForm = await watchFor(page, `${typedLogin}, [autocomplete="one-time-code"]`);
    await page.goto(linkTo('/notes', api));
    await expectAppAt(page, '/notes');
    await noForm();
    expect(server.starts.map((start) => start.searchParams.has('connection'))).toEqual([false]);
    expect(asksForAFactor()).toHaveLength(factorRequests);
    expect(starts).toHaveLength(1);
  });
}
