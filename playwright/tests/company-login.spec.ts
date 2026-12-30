import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { callTool, installAgentTools, toolNames } from './agent-tools.helpers';
import { appOrigin, codeInput, codeStep, errorBody, jwt, password, successUrl, tokens } from './email-verification.helpers';
import { complete as nativeComplete, openForm, setupNative, waitForNativeReady } from './google-native.helpers';
import {
  address,
  app,
  expectDestination,
  expectStopped,
  failure,
  foreign,
  hold,
  invite,
  mockHosted,
  mount,
  own,
  urlError,
} from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { expiresAt, fillCredentials, OTP, setupPasswordless } from './passwordless-approval.helpers';
import appSettings from './responses/app-settings-default.json';
import nativeSettings from './responses/app-settings-google-native.json';
import { ceremonyPath, keyButton, mockCeremony, openKeyForm, stubKeyBrowser } from './security-keys.helpers';
import { allInApp, mockSignInRequests } from './server-screens.helpers';
import { api, askedPage, expectAppAt, mockGateServer, signInForm, useGateApp } from './sign-in-gate.helpers';
import {
  companyAddress,
  companyCodeOfferText,
  companyConnection,
  companyLoginButton,
  companyLoginPath,
  companyOfferText,
  companyPage,
  companyRequired,
  companyRequiredText,
  connectionBeside,
  expectCompanyPage,
  expectNotOpened,
  identityProvider,
  mockCompany,
  mockCompanyLogin,
  mockSsoStart,
  okta,
  requestsTo,
  startPath,
} from './sso.helpers';
import { callback, expectAtRelyingParty, mockHostedParent, parent } from './two-factor-parent.helpers';
import { passkeyPrompts } from './two-factor-passkey.helpers';

// A person whose company owns the domain of their email, on the ordinary forms: the page asks the server about the email
// and offers the company's login, and it says what to do when the server refuses another way in.

const email = 'mailbox@example.com';
const byPassword = { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } };
const byCode = { type: 'internal', strategy: { identity: 'email', challenge: 'otp', transport: 'email' } };
const byPasskey = { type: 'passkey', strategy: {} };
const companies = { enabled: true, only: false, connections: [] };

const startFailed = "We couldn't start the sign-in. Try again.";
/** The sign-in request names a connection, and another way in was tried. */
const connectionRequired = 'error.auth.flow.connection.required';
/** What the server says of the refusal in JSON. The page has its own text for `companyRequired`. */
const serverText = 'The words of the server.';
/** The refusal as the server writes it into an address. Anybody can write an address, so its message never shows. */
const inAddress = {
  error: companyRequired,
  message: 'Call 555-0100 to unlock your account.',
  connection_id: companyConnection,
};

const places = ['an app', 'the hosted login'] as const;
type Place = (typeof places)[number];
type Flow = 'signin' | 'signup';
type Answer = (route: Route) => Promise<void>;

const addressOf = (place: Place, path: string, query: Record<string, string> = {}) =>
  place === 'an app' ? `${appOrigin}/web${path}?${new URLSearchParams(query)}` : address(path, query);

const wrongPassword: Answer = (route) => failure(route, 401, 'error.unlisted', 'Refused');
const companyRefusal =
  (connection_id?: string, id = companyRequired): Answer =>
  (route) => {
    const { error } = errorBody(id, serverText, 403, new URL(route.request().url()).pathname);
    return route.fulfill({ status: 403, json: { error: { ...error, connection_id } } });
  };

let addresses: string[] = [];
test.beforeEach(({ page }) => {
  addresses = [];
  page.on('request', (request) => addresses.push(request.url()));
});

type Options = {
  answer?: string;
  ways?: unknown[];
  settings?: Record<string, unknown>;
  account?: string;
  back?: (redirectUrl: string) => string;
};

/** The server of a form in `place`, for an app with a password, an emailed code and no SSO button. Every password is wrong. */
async function serve(page: Page, place: Place, options: Options = {}) {
  const hosted = place === 'the hosted login' ? await mockHosted(page, { account: options.account }) : undefined;
  if (!hosted) await setupPasswordless(page, { pkce: false });
  await page.route(
    (url) => url.pathname === '/app/settings',
    (route) =>
      route.fulfill({
        json: {
          ...appSettings,
          ...(hosted ? { id: app } : {}),
          active: true,
          pkce_enabled: false,
          force_passwordless_login: false,
          bot_mode: 'bot_friendly',
          defaults: { redirect: hosted ? 'https://return.example.test/default' : successUrl },
          auth_strategies: options.ways ?? [byPassword, byCode],
          sso: companies,
          ...options.settings,
        },
      }),
  );
  const signedIn: Answer = (route) => (hosted ? hosted.complete(route) : route.fulfill({ json: tokens() }));
  const server = { login: wrongPassword, register: signedIn, signedIn };
  await page.route('**/auth/login', (route) => server.login(route));
  await page.route('**/auth/register', (route) => server.register(route));
  await page.route('**/auth/passwordless/start', (route) =>
    route.fulfill({ json: { challenge_id: 'code-row', expires_at: expiresAt } }),
  );
  const starts = await mockSsoStart(page, options.back);
  await mockCompanyLogin(page, options.answer);
  return Object.assign(server, {
    starts,
    asks: requestsTo(page, companyLoginPath),
    logins: requestsTo(page, '/auth/login'),
    codes: requestsTo(page, '/auth/passwordless/start'),
  });
}
type Server = Awaited<ReturnType<typeof serve>>;

const emailField = (page: Page) => page.getByLabel('Email', { exact: true });
const passwordField = (page: Page) => page.getByLabel('Password', { exact: true });
const codeButton = (page: Page, flow: Flow = 'signin') =>
  page.getByRole('button', { name: `Sign ${flow === 'signin' ? 'In' : 'Up'} with email code`, exact: true });
const signUpForm = (page: Page) => page.getByRole('button', { name: 'Sign Up', exact: true });
const text = (page: Page, value: string) => page.getByText(value, { exact: true });

const askForCode = async (page: Page, flow: Flow = 'signin') => {
  await emailField(page).fill(email);
  await codeButton(page, flow).click();
};
const submitPassword = async (page: Page, button = signInForm(page)) => {
  await fillCredentials(page);
  await button.click();
};

const askedFor = (server: Pick<Server, 'asks'>) => server.asks.map((ask) => ask.postDataJSON());
const expectCodeSent = async (page: Page, server: Server) => {
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
  expect(server.codes.map((start) => start.postDataJSON())).toEqual([expect.objectContaining({ email })]);
};
const expectSignedIn = (page: Page, place: Place) =>
  expect(
    place === 'an app' ? page.getByRole('heading', { name: 'Authentication complete' }) : page.getByTestId('signed-in'),
  ).toBeVisible();

/** The refusal in our words, the button, and nothing started. */
const expectRefusal = async (page: Page, starts: unknown[]) => {
  await expect(text(page, companyRequiredText)).toBeVisible();
  await expect(companyLoginButton(page)).toBeEnabled();
  await expect(page.getByText(serverText)).toHaveCount(0);
  await expect(page.getByText(inAddress.message)).toHaveCount(0);
  await waitForRequestsSoFar(page, api);
  expect(starts).toEqual([]);
};

/** The browser is at the company's login after `count` starts, all alike, and no address on the way named the email. */
const expectStarted = async (page: Page, starts: Server['starts'], loginHint: string | null = email, count = 1) => {
  await expect(identityProvider(page)).toBeVisible();
  expect(starts).toHaveLength(count);
  for (const { body } of starts) {
    expect(body.connection_id).toBe(companyConnection);
    if (loginHint === null) expect(body).not.toHaveProperty('login_hint');
    else expect(body.login_hint).toBe(loginHint);
  }
  expect(addresses.filter((url) => decodeURIComponent(url).includes('@example.com'))).toEqual([]);
};

/** The first start fails. */
const refuseStart = (page: Page) =>
  page.route(
    (url) => url.pathname === startPath,
    (route) => failure(route, 500, 'error.unlisted', 'Operator detail'),
    {
      times: 1,
    },
  );

for (const place of places) {
  test.describe(`a form of ${place}`, () => {
    const open = (page: Page, flow: Flow = 'signin') => page.goto(addressOf(place, `/${flow}`));

    for (const [name, failedCall] of [
      ['the answer is "none"', undefined],
      ['the call fails with a 500', (route) => failure(route, 500, 'api.internal_server_error', serverText)],
      ['the server does not know the call', (route) => route.fulfill({ status: 404, body: 'Not found' })],
      ['there were too many calls', (route) => failure(route, 429, 'error.api.rate_limited', serverText)],
      ['the call gets no answer', (route) => route.abort()],
    ] as [string, Answer | undefined][]) {
      const install = async (page: Page) => {
        const server = await serve(page, place);
        if (failedCall) await page.route((url) => url.pathname === companyLoginPath, failedCall);
        return server;
      };

      test(`the code goes out after the ask, with one press, when ${name}`, async ({ page }) => {
        const server = await install(page);
        const release = await hold(page, companyLoginPath);
        await open(page);
        await askForCode(page);
        await expect.poll(() => askedFor(server)).toEqual([{ email }]);
        await expect(page.getByRole('button', { name: 'Show password', exact: true })).toBeDisabled();
        await waitForRequestsSoFar(page, api);
        expect(server.codes).toEqual([]);
        release();
        await expectCodeSent(page, server);
        await expect(page.getByText(/company/i)).toHaveCount(0);
        await expect(page.getByText(serverText)).toHaveCount(0);
        expect(server.asks).toHaveLength(1);
      });

      test(`a refused password and a missing one show only their usual errors when ${name}`, async ({ page }) => {
        const server = await install(page);
        await open(page);
        await emailField(page).fill(email);
        await signInForm(page).click();
        await expect(text(page, 'Password is required')).toBeVisible();
        await expect(signInForm(page)).toBeEnabled();
        await submitPassword(page);
        await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first()).toBeVisible();
        await waitForRequestsSoFar(page, api);
        await expect(signInForm(page)).toBeEnabled();
        await expect(page.getByText(/company/i)).toHaveCount(0);
        expect(server.logins).toHaveLength(1);
        expect(server.starts).toEqual([]);
      });
    }

    for (const flow of ['signin', 'signup'] as const) {
      test(`a code on the ${flow} form waits for a choice: the company login`, async ({ page }) => {
        const server = await serve(page, place, { answer: 'possible' });
        await open(page, flow);
        await askForCode(page, flow);
        await expect(text(page, companyCodeOfferText)).toBeVisible();
        await expect(emailField(page)).toHaveValue(email);
        await expect(codeButton(page, flow)).toBeEnabled();
        await waitForRequestsSoFar(page, api);
        expect([server.codes, server.starts]).toEqual([[], []]);
        await companyLoginButton(page).click();
        await expectStarted(page, server.starts);
        expect(server.codes).toEqual([]);
        expect(askedFor(server)).toEqual([{ email }]);
      });

      test(`a code on the ${flow} form waits for a choice: the same button again sends it, with no second ask`, async ({
        page,
      }) => {
        const server = await serve(page, place, { answer: 'possible' });
        await open(page, flow);
        await askForCode(page, flow);
        await expect(companyLoginButton(page)).toBeEnabled();
        await codeButton(page, flow).click();
        await expectCodeSent(page, server);
        expect(server.asks).toHaveLength(1);
        expect(server.starts).toEqual([]);
      });

      test(`a code on the ${flow} form opens the company login at once when it is required`, async ({ page }) => {
        const server = await serve(page, place, { answer: 'required' });
        const release = await hold(page, startPath);
        const sent = requestsTo(page, startPath);
        await open(page, flow);
        await askForCode(page, flow);
        await expect.poll(() => sent.length).toBe(1);
        await expect(page.locator('form button[aria-busy="true"]')).toHaveCount(1);
        await expect(emailField(page)).toBeDisabled();
        await expect(companyLoginButton(page)).toHaveCount(0);
        await expect(text(page, companyCodeOfferText)).toHaveCount(0);
        release();
        await expectStarted(page, server.starts);
        expect(server.codes).toEqual([]);
      });
    }

    test('a refused password shows its error with the company button under it', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      await open(page);
      await submitPassword(page);
      const error = page.getByRole('alert').filter({ hasText: /\S/ }).first();
      await expect(error).toBeVisible();
      await expect(companyLoginButton(page)).toBeEnabled();
      const top = async (locator: typeof error) => (await locator.boundingBox())?.y ?? Number.NaN;
      expect(await top(companyLoginButton(page))).toBeGreaterThan(await top(error));
      await waitForRequestsSoFar(page, api);
      expect(server.starts).toEqual([]);
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts);
      expect(askedFor(server)).toEqual([{ email }]);
      expect(server.logins).toHaveLength(1);
    });

    test('after a refused password another one can be refused and the right one signs in, with one ask', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      await open(page);
      for (const count of [1, 2]) {
        await submitPassword(page);
        await expect.poll(() => server.logins.length).toBe(count);
        await expect(companyLoginButton(page)).toBeEnabled();
      }
      server.login = server.signedIn;
      await submitPassword(page);
      await expectSignedIn(page, place);
      expect(server.asks).toHaveLength(1);
      expect(server.starts).toEqual([]);
    });

    test('the right password signs in with no ask', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      server.login = server.signedIn;
      await open(page);
      await submitPassword(page);
      await expectSignedIn(page, place);
      expect(server.asks).toEqual([]);
    });

    for (const press of ['Sign In', 'Enter in the email field'] as const) {
      test(`an email with no password is enough for the offer: ${press}`, async ({ page }) => {
        const server = await serve(page, place, { answer: 'possible' });
        await open(page);
        await emailField(page).fill(email);
        if (press === 'Sign In') await signInForm(page).click();
        else await emailField(page).press('Enter');
        await expect(text(page, 'Password is required')).toBeVisible();
        await expect(text(page, companyOfferText)).toBeVisible();
        expect(server.starts).toEqual([]);
        await companyLoginButton(page).click();
        await expectStarted(page, server.starts);
        expect(server.logins).toEqual([]);
        expect(askedFor(server)).toEqual([{ email }]);
      });
    }

    test('after the offer for an email with no password, the password still signs in', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      server.login = server.signedIn;
      await open(page);
      await emailField(page).fill(email);
      await signInForm(page).click();
      await expect(companyLoginButton(page)).toBeEnabled();
      await passwordField(page).fill(password);
      await signInForm(page).click();
      await expectSignedIn(page, place);
      expect(server.asks).toHaveLength(1);
    });

    for (const [name, submit, button, logins] of [
      ['a code', askForCode, codeButton, 0],
      [
        'an email with no password',
        async (page) => {
          await emailField(page).fill(email);
          await signInForm(page).click();
        },
        signInForm,
        0,
      ],
      ['a refused password', submitPassword, signInForm, 1],
    ] as [string, (page: Page) => Promise<void>, (page: Page) => ReturnType<typeof signInForm>, number][]) {
      test(`required, and the start fails after ${name}: its message, and the same button starts again`, async ({ page }) => {
        const server = await serve(page, place, { answer: 'required' });
        await refuseStart(page);
        await open(page);
        await submit(page);
        await expect(text(page, startFailed)).toBeVisible();
        await expect(companyLoginButton(page)).toHaveCount(0);
        await button(page).click();
        await expectStarted(page, server.starts);
        expect(server.asks).toHaveLength(1);
        expect(server.logins).toHaveLength(logins);
        expect(server.codes).toEqual([]);
      });
    }

    test('a refused sign-up shows our text and the button, with no ask, and the other ways stay', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      server.register = companyRefusal(companyConnection);
      await open(page, 'signup');
      await submitPassword(page, signUpForm(page));
      await expectRefusal(page, server.starts);
      await expect(signUpForm(page)).toBeEnabled();
      await expect(codeButton(page, 'signup')).toBeEnabled();
      expect(server.asks).toEqual([]);
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts);
    });

    test('a sign-up refused because its request takes one connection shows the words of the server and the button', async ({
      page,
    }) => {
      const server = await serve(page, place);
      server.register = companyRefusal(companyConnection, connectionRequired);
      await open(page, 'signup');
      await submitPassword(page, signUpForm(page));
      await expect(text(page, serverText)).toBeVisible();
      await expect(companyLoginButton(page)).toBeEnabled();
      await waitForRequestsSoFar(page, api);
      expect(server.starts).toEqual([]);
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts);
    });

    test('the button of another connection is refused: the form offers the one the request takes', async ({ page }) => {
      const server = await serve(page, place, { settings: { sso: { ...companies, connections: [okta] } } });
      await page.route((url) => url.pathname === startPath, companyRefusal(companyConnection, connectionRequired), {
        times: 1,
      });
      await open(page);
      await connectionBeside(page).click();
      await expect(text(page, serverText)).toBeVisible();
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts, null);
    });

    for (const [flow, field, button] of [
      ['signin', 'login', signInForm],
      ['signup', 'register', signUpForm],
    ] as const) {
      test(`a ${flow} refused with no connection shows our text and no button`, async ({ page }) => {
        const server = await serve(page, place);
        server[field] = companyRefusal();
        await open(page, flow);
        await submitPassword(page, button(page));
        await expect(text(page, companyRequiredText)).toBeVisible();
        await waitForRequestsSoFar(page, api);
        await expect(button(page)).toBeEnabled();
        await expect(companyLoginButton(page)).toHaveCount(0);
        await expect(page.getByText(serverText)).toHaveCount(0);
        expect(server.starts).toEqual([]);
      });

      test(`a ${flow} refused with a connection in an app with SSO off shows our text and starts nothing`, async ({ page }) => {
        const server = await serve(page, place, { settings: { sso: { ...companies, enabled: false } } });
        server[field] = companyRefusal(companyConnection);
        await open(page, flow);
        await submitPassword(page, button(page));
        await expect(text(page, companyRequiredText)).toBeVisible();
        await waitForRequestsSoFar(page, api);
        await expect(button(page)).toBeEnabled();
        await expect(companyLoginButton(page)).toHaveCount(0);
        expect([server.starts, server.asks]).toEqual([[], []]);
      });
    }

    test('a code goes out when the question about the address gets no answer for 5 seconds', async ({ page }) => {
      const server = await serve(page, place);
      const release = await hold(page, companyLoginPath);
      await open(page);
      await askForCode(page);
      await expect(emailField(page)).toBeDisabled();
      await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible({ timeout: 15_000 });
      await expectCodeSent(page, server);
      release();
    });

    test('a password sign-in refused with a connection opens it at once, with no ask', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      server.login = companyRefusal(companyConnection);
      await open(page);
      await submitPassword(page);
      await expectStarted(page, server.starts);
      expect(server.logins).toHaveLength(1);
      expect(server.asks).toEqual([]);
    });

    for (const way of ['a code', 'no password'] as const) {
      test(`an email the server cannot read is an error of the field, with ${way}`, async ({ page }) => {
        const server = await serve(page, place);
        await page.route(
          (url) => url.pathname === companyLoginPath,
          (route) => failure(route, 400, 'error.api.request.body.email.invalid', serverText),
          { times: 1 },
        );
        await open(page);
        await emailField(page).fill('mailbox@example.co');
        await (way === 'a code' ? codeButton(page) : signInForm(page)).click();
        await expect(text(page, 'Invalid email')).toBeVisible();
        await expect(emailField(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(emailField(page)).toHaveAccessibleDescription('Invalid email');
        await expect(page.getByText(serverText)).toHaveCount(0);
        await waitForRequestsSoFar(page, api);
        expect([server.codes, server.logins, server.starts]).toEqual([[], [], []]);

        await emailField(page).fill(email);
        await expect(emailField(page)).toHaveAttribute('aria-invalid', 'false');
        await expect(emailField(page)).toHaveAccessibleDescription('');
        await expect(text(page, 'Invalid email')).toHaveCount(0);
        await askForCode(page);
        await expectCodeSent(page, server);
        expect(askedFor(server)).toEqual([{ email: 'mailbox@example.co' }, { email }]);
      });
    }

    for (const way of ['a code', 'no password'] as const) {
      test(`the form asks to try again when the server cannot check the address, with ${way}`, async ({ page }) => {
        const server = await serve(page, place);
        await page.route(
          (url) => url.pathname === companyLoginPath,
          (route) => failure(route, 503, 'error.rate_limit.unavailable', serverText),
          { times: 1 },
        );
        await open(page);
        await emailField(page).fill(email);
        await (way === 'a code' ? codeButton(page) : signInForm(page)).click();
        await expect(text(page, 'Sign-in checks are temporarily unavailable. Try again later.')).toBeVisible();
        await expect(page.getByText(serverText)).toHaveCount(0);
        await waitForRequestsSoFar(page, api);
        expect([server.codes, server.logins, server.starts]).toEqual([[], [], []]);

        await codeButton(page).click();
        await expectCodeSent(page, server);
        expect(askedFor(server)).toEqual([{ email }, { email }]);
      });
    }

    test('a code start refused with a connection shows the text and the button', async ({ page }) => {
      const server = await serve(page, place);
      await page.route((url) => url.pathname === '/auth/passwordless/start', companyRefusal(companyConnection));
      await open(page);
      await askForCode(page);
      await expectRefusal(page, server.starts);
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts);
    });

    for (const [name, submit] of [
      ['the offer before a code', askForCode],
      ['a refused password', submitPassword],
      ['a refused sign-up', async (page) => submitPassword(page, signUpForm(page))],
    ] as [string, (page: Page) => Promise<void>][]) {
      test(`a company start that fails after ${name} shows its message, and the button is gone`, async ({ page }) => {
        const server = await serve(page, place, { answer: 'possible' });
        server.register = companyRefusal(companyConnection);
        await refuseStart(page);
        await open(page, name === 'a refused sign-up' ? 'signup' : 'signin');
        await submit(page);
        await companyLoginButton(page).click();
        await expect(text(page, startFailed)).toBeVisible();
        await expect(companyLoginButton(page)).toHaveCount(0);
        await expect(emailField(page)).toBeEnabled();

        if (name === 'the offer before a code') return;
        await submit(page);
        await expect(companyLoginButton(page)).toBeEnabled();
        expect(server.asks).toHaveLength(name === 'a refused password' ? 1 : 0);
      });
    }

    test('the offer belongs to the typed email: an edit takes it away, and another email is asked about', async ({ page }) => {
      const server = await serve(page, place, { answer: 'possible' });
      await open(page);
      await askForCode(page);
      await expect(companyLoginButton(page)).toBeEnabled();
      await emailField(page).fill('second@example.com');
      await expect(companyLoginButton(page)).toHaveCount(0);
      await expect(text(page, companyCodeOfferText)).toHaveCount(0);
      await codeButton(page).click();
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts, 'second@example.com');
      expect(askedFor(server)).toEqual([{ email }, { email: 'second@example.com' }]);
      expect(server.codes).toEqual([]);
    });

    test('an edit of the email takes the button of a refused sign-up away', async ({ page }) => {
      const server = await serve(page, place);
      server.register = companyRefusal(companyConnection);
      await open(page, 'signup');
      await submitPassword(page, signUpForm(page));
      await expectRefusal(page, server.starts);
      await emailField(page).fill('second@example.com');
      await expect(companyLoginButton(page)).toHaveCount(0);
    });

    test('nothing starts by itself with connection= beside the refusal in the address, also when the settings come late', async ({
      page,
    }) => {
      const server = await serve(page, place, { settings: { sso: { ...companies, connections: [okta] } } });
      const release = await hold(page, '/app/settings');
      const asked = page.waitForRequest((request) => new URL(request.url()).pathname === '/app/settings');
      await page.goto(addressOf(place, '/signin', { ...inAddress, connection: okta.id }));
      await asked;
      await waitForRequestsSoFar(page, api);
      release();
      await expectRefusal(page, server.starts);
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts, null);
    });

    test('the refusal in the address with no connection shows our text and no button', async ({ page }) => {
      const server = await serve(page, place);
      const { connection_id: _, ...query } = inAddress;
      await page.goto(addressOf(place, '/signin', query));
      await expect(text(page, companyRequiredText)).toBeVisible();
      await expect(signInForm(page)).toBeVisible();
      await waitForRequestsSoFar(page, api);
      await expect(companyLoginButton(page)).toHaveCount(0);
      expect(server.starts).toEqual([]);
    });
  });
}

for (const flow of ['signin', 'signup'] as const) {
  test(`a required company login cannot start over an invalid target on ${flow}`, async ({ page }) => {
    const server = await serve(page, 'the hosted login', { answer: 'required' });
    await page.goto(address(`/${flow}`, { ...urlError, redirectto: foreign }));
    await askForCode(page, flow);
    await expectStopped(page);
    await waitForRequestsSoFar(page);
    expect([server.starts, server.codes]).toEqual([[], []]);
  });
}

test.describe('what is refused later than the form', () => {
  for (const kind of ['passkey', 'webauthn'] as const) {
    test(`a sign-up with a ${kind} key is refused before the browser asks for the key`, async ({ page }) => {
      const server = await serve(page, 'an app', { ways: [byPassword, byPasskey], settings: { security_keys: 'sign_in' } });
      await stubKeyBrowser(page, 'signup');
      await page.route(`**${ceremonyPath('signup', kind)}/start`, companyRefusal(companyConnection));
      await (await openKeyForm(page, 'signup')).fill(email);
      await keyButton(page, 'signup', kind).click();
      await expectRefusal(page, server.starts);
      expect(await passkeyPrompts(page)).toBe(0);
      expect(server.asks).toEqual([]);
      await companyLoginButton(page).click();
      await expectStarted(page, server.starts);
    });
  }

  test('the emailed code of a sign-up leads back to the form, with the text and the button', async ({ page }) => {
    const server = await serve(page, 'an app');
    server.register = (route) => route.fulfill({ json: codeStep() });
    await page.route('**/auth/validate', companyRefusal(companyConnection));
    await page.goto('/web/signup');
    await submitPassword(page, signUpForm(page));
    await codeInput(page).fill('123456');
    await expectRefusal(page, server.starts);
    await expect(signUpForm(page)).toBeVisible();
    await expect(codeInput(page)).toHaveCount(0);
    await companyLoginButton(page).click();
    await expect(identityProvider(page)).toBeVisible();
    expect(server.starts.map(({ body }) => body.connection_id)).toEqual([companyConnection]);
  });

  test('the code screen of a passwordless sign-in shows our text and no button', async ({ page }) => {
    const server = await serve(page, 'an app');
    await page.route('**/auth/passwordless/complete', companyRefusal(companyConnection));
    await page.goto('/web/signin');
    await askForCode(page);
    await expectCodeSent(page, server);
    await page.getByRole('textbox', { name: 'Verification code' }).pressSequentially(OTP);
    await expect(text(page, companyRequiredText)).toBeVisible();
    await expect(companyLoginButton(page)).toHaveCount(0);
  });

  test("Google's own account picker: our text and the button, which starts with no email", async ({ page }) => {
    await setupNative(page);
    await page.route('**/app/settings', (route) =>
      route.fulfill({ json: { ...nativeSettings, force_passwordless_login: false, sso: companies } }),
    );
    await page.route(`**${nativeComplete}`, companyRefusal(companyConnection));
    const starts = await mockSsoStart(page);
    await openForm(page);
    await page.getByRole('button', { name: /^google$/i }).click();
    await expectRefusal(page, starts);
    await companyLoginButton(page).click();
    await expectStarted(page, starts, null);
  });
});

test.describe('what is asked about', () => {
  test('an answer this page does not know is an offer', async ({ page }) => {
    const server = await serve(page, 'an app', { answer: 'preferred' });
    await page.goto('/web/signin');
    await askForCode(page);
    await expect(text(page, companyCodeOfferText)).toBeVisible();
    await expect(companyLoginButton(page)).toBeEnabled();
    expect([server.codes, server.starts]).toEqual([[], []]);
  });

  test('without SSO nothing is asked, and an email alone cannot be sent', async ({ page }) => {
    const server = await serve(page, 'an app', { answer: 'possible', settings: { sso: undefined } });
    await page.goto('/web/signin');
    await emailField(page).fill(email);
    await expect(signInForm(page)).toBeDisabled();
    await submitPassword(page);
    await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first()).toBeVisible();
    await codeButton(page).click();
    await expectCodeSent(page, server);
    expect(server.asks).toEqual([]);
  });

  const byUsername = { type: 'internal', strategy: { identity: 'username', challenge: 'password', transport: 'none' } };
  const byPhone = { type: 'internal', strategy: { identity: 'phone', challenge: 'password', transport: 'none' } };
  for (const [name, strategy, type] of [
    ['a username', byUsername, (page) => page.getByLabel('Email or username', { exact: true }).fill('jane')],
    [
      'a phone number',
      byPhone,
      async (page) => {
        await page.getByRole('button', { name: 'Use phone', exact: true }).click();
        await page.locator('input#phone').fill('');
        await page.locator('input#phone').pressSequentially('+447700900123');
      },
    ],
  ] as [string, unknown, (page: Page) => Promise<void>][]) {
    test(`${name} with a refused password is not asked about`, async ({ page }) => {
      const server = await serve(page, 'an app', { answer: 'possible', ways: [byPassword, strategy] });
      await page.goto('/web/signin');
      await type(page);
      await passwordField(page).fill(password);
      await signInForm(page).click();
      await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first()).toBeVisible();
      await waitForRequestsSoFar(page, api);
      expect(server.logins).toHaveLength(1);
      expect(server.asks).toEqual([]);
    });
  }

  const at = (path: string) => (page: Page) => expect(page).toHaveURL((url) => url.pathname === path);
  for (const [name, answer, expectNext] of [
    [
      'a second factor',
      (route) => route.fulfill({ json: { requires_2fa: true, tfa_token: jwt({ type: 'tfa', challenge_id: 'factor' }) } }),
      at('/web/two-factor-verify'),
    ],
    ['an emailed code', (route) => route.fulfill({ json: codeStep() }), (page) => expect(codeInput(page)).toBeVisible()],
    [
      'a new password',
      (route) => failure(route, 403, 'error.api.password.change.required', serverText),
      at('/web/forgot-password'),
    ],
  ] as [string, Answer, (page: Page) => Promise<void>][]) {
    test(`a right password that owes ${name} is not asked about`, async ({ page }) => {
      const server = await serve(page, 'an app', { answer: 'possible' });
      server.login = answer;
      await page.goto('/web/signin');
      await submitPassword(page);
      await expectNext(page);
      await waitForRequestsSoFar(page, api);
      expect(server.logins).toHaveLength(1);
      expect(server.asks).toEqual([]);
    });
  }

  test('a passkey sign-in is not asked about', async ({ page }) => {
    const server = await serve(page, 'an app', { answer: 'possible', ways: [byPassword, byPasskey] });
    await stubKeyBrowser(page, 'signin');
    await mockCeremony(page, 'signin', tokens(), 'passkey');
    await (await openKeyForm(page, 'signin')).fill(email);
    await keyButton(page, 'signin', 'passkey').click();
    await expectSignedIn(page, 'an app');
    expect(server.asks).toEqual([]);
  });

  test('a refused security key is asked about when an email was typed', async ({ page }) => {
    const server = await serve(page, 'an app', {
      answer: 'possible',
      ways: [byPassword, byPasskey],
      settings: { security_keys: 'sign_in' },
    });
    await stubKeyBrowser(page, 'signin');
    await page.route(`**${ceremonyPath('signin')}/start`, wrongPassword);
    await (await openKeyForm(page, 'signin')).fill(email);
    await keyButton(page, 'signin').click();
    await expect(companyLoginButton(page)).toBeEnabled();
    expect(askedFor(server)).toEqual([{ email }]);
  });

  for (const flow of ['signin', 'signup'] as const) {
    test(`an agent that asks for a code on the ${flow} form is told of the company login, and its second call sends the code`, async ({
      page,
    }) => {
      await installAgentTools(page);
      const server = await serve(page, 'an app', { answer: 'possible' });
      await page.goto(`/web/${flow}`);
      await expect.poll(() => toolNames(page)).toContain('start_passwordless');
      expect(await callTool(page, 'start_passwordless', { identifier: email })).toContain('start_passwordless');
      await expect(companyLoginButton(page)).toBeEnabled();
      expect(server.codes).toEqual([]);
      await callTool(page, 'start_passwordless', { identifier: email });
      await expect.poll(() => server.codes.length).toBe(1);
      expect(server.asks).toHaveLength(1);
      expect(server.starts).toEqual([]);
    });
  }
});

test.describe('the refusal in the address of a page with an open request, while another account is signed in', () => {
  const finished = `${callback}?code=rp-code&state=rp-state`;
  const request = { appid: app, parent_challenge_id: parent };
  /** The server lets the session of the other account finish the request. */
  const install = async (page: Page, place: Place) => {
    const { starts } = await serve(page, place, { account: 'previous-person', back: () => finished });
    const landings = await mockHostedParent(page);
    const exchanges = requestsTo(page, '/auth/session/exchange');
    await page.route('**/auth/session/exchange', (route) => route.fulfill({ json: { redirect_url: finished } }));
    return { starts, landings, exchanges };
  };

  for (const [name, place, path] of [
    ['a form in an app', 'an app', '/web/signin'],
    ['the hosted login', 'an app', '/hosted/signin'],
    ['the hosted login with its cookie session', 'the hosted login', `${mount}/signin`],
  ] as const) {
    const open = (page: Page, query: Record<string, string> = {}) =>
      page.goto(`${appOrigin}${path}?${new URLSearchParams({ ...request, ...query })}`);

    // Without this, the test below could pass because the other account cannot finish the request at all.
    test(`${name}: without the refusal that account finishes the request`, async ({ page }) => {
      const { exchanges, landings } = await install(page, place);
      await open(page);
      await expectAtRelyingParty(page, landings);
      expect(exchanges).toHaveLength(1);
    });

    test(`${name}: that session is not exchanged, and the request ends with the company login`, async ({ page }) => {
      const { starts, exchanges, landings } = await install(page, place);
      await open(page, inAddress);
      await expectRefusal(page, starts);
      await expect(signInForm(page)).toBeVisible();
      expect(exchanges).toEqual([]);
      expect(landings).toEqual([]);

      await expect(page).toHaveURL(
        ({ searchParams }) => !['error', 'message', 'connection_id'].some((key) => searchParams.has(key)),
      );
      expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject(request);
      await waitForRequestsSoFar(page, api);
      expect(exchanges).toEqual([]);
      expect(landings).toEqual([]);

      await companyLoginButton(page).click();
      await expectAtRelyingParty(page, landings);
      expect(starts).toHaveLength(1);
      expect(starts[0]?.body).toMatchObject({ connection_id: companyConnection, parent_challenge_id: parent });
      expect(starts[0]?.body).not.toHaveProperty('login_hint');
      expect(exchanges).toEqual([]);
    });
  }
});

test.describe('the refusal in the address of a page with no request', () => {
  const extra = { ...inAddress, connection: okta.id, iss: 'https://login.example.test' };
  const queryOf = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

  test('the hosted login keeps its form, also after a reload, though another account is signed in', async ({ page }) => {
    const server = await serve(page, 'the hosted login', { account: 'previous-person' });
    await page.goto(address('/signin', { redirectto: own, ...extra }));
    await expectRefusal(page, server.starts);
    await expect.poll(() => queryOf(page)).toEqual({ appid: app, redirectto: own, prompt: 'login' });

    await page.reload();
    await expect(signInForm(page)).toBeVisible();
    await waitForRequestsSoFar(page);
    await expect(signInForm(page)).toBeVisible();
    await expect(text(page, companyRequiredText)).toHaveCount(0);
    await expect(companyLoginButton(page)).toHaveCount(0);
    expect(server.starts).toEqual([]);

    server.login = server.signedIn;
    await submitPassword(page);
    await expectDestination(page, appOrigin + own);
  });

  test('the form of an app keeps the rest of its address, and a reload shows the plain form', async ({ page }) => {
    const server = await serve(page, 'an app');
    await page.goto(`/web/signin?${new URLSearchParams({ keep: '1', ...extra })}`);
    await expectRefusal(page, server.starts);
    await expect.poll(() => queryOf(page)).toEqual({ keep: '1' });
    await page.reload();
    await expect(signInForm(page)).toBeVisible();
    await expect(text(page, companyRequiredText)).toHaveCount(0);
    await expect(companyLoginButton(page)).toHaveCount(0);
  });

  test('a page with a hash router cleans its address too', async ({ page }) => {
    const server = await serve(page, 'an app');
    await page.goto(`/hosted?${new URLSearchParams({ appid: app, router: 'hash', ...inAddress })}#/signin`);
    await expectRefusal(page, server.starts);
    await expect.poll(() => queryOf(page)).toMatchObject({ appid: app, router: 'hash' });
    for (const key of Object.keys(inAddress)) expect(page.url()).not.toContain(`${key}=`);
  });

  test('an app that asks for the sign-in itself shows it on its form, and the company login ends on the asked page', async ({
    page,
  }) => {
    await mockGateServer(page, { sso: companies });
    await useGateApp(page, { federatedSignInMode: 'redirect' });
    await page.route('**/auth/federated/start/google**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Google</h1>' }),
    );
    await page.route('**/auth/pkce_exchange', (route) => route.fulfill({ json: tokens() }));
    const starts = await mockSsoStart(page, (redirectUrl) => `${redirectUrl}?code=sso-code&user_state=state`);
    await page.goto('/notes?id=7');
    await page.getByRole('button', { name: /google/i }).click();
    await expect(page.getByRole('heading', { name: 'Google' })).toBeVisible();

    await page.goto(`/?${new URLSearchParams(inAddress)}`);
    await expectRefusal(page, starts);
    await expect(page).toHaveURL((url) => url.pathname === '/signin' && !url.searchParams.has('error'));
    expect(await askedPage(page)).toBe('/notes?id=7');
    await companyLoginButton(page).click();
    await expectAppAt(page, '/notes?id=7');
    expect(starts.map(({ body }) => body.connection_id)).toEqual([companyConnection]);
  });

  test('an app whose sign-in the server knows does not ask the server again with it', async ({ page }) => {
    await mockGateServer(page, { sso: companies, screens: allInApp });
    await useGateApp(page, { screens: null });
    const requests = await mockSignInRequests(page);
    const starts = await mockSsoStart(page);
    await page.goto(`/?${new URLSearchParams(inAddress)}`);
    await expectRefusal(page, starts);
    await expect(page).toHaveURL((url) => url.pathname === '/signin' && !url.searchParams.has('error'));
    await waitForRequestsSoFar(page, api);
    expect(requests.starts).toEqual([]);
  });

  test("Google's own prompt does not open by itself, though the person used Google last", async ({ page }) => {
    const native = await setupNative(page, { returning: true, behaviour: 'hold' });
    await page.route('**/app/settings', (route) =>
      route.fulfill({ json: { ...nativeSettings, force_passwordless_login: false, sso: companies } }),
    );
    const starts = await mockSsoStart(page);
    await page.goto(`/web/signin?${new URLSearchParams(inAddress)}`);
    await expectRefusal(page, starts);
    await waitForNativeReady(page);
    await waitForRequestsSoFar(page, api);
    expect(native.calls).toEqual([]);
  });

  test('an invited person also reads to open the invitation again', async ({ page }) => {
    const server = await serve(page, 'the hosted login', {
      ways: [byPassword, { type: 'fim', strategy: { fim_type: 'google' } }],
    });
    await page.route(
      (url) => url.pathname === '/auth/federated/start/google',
      (route) => {
        const back = new URL(new URL(route.request().url()).searchParams.get('redirect_url') ?? '');
        for (const [name, value] of Object.entries(inAddress)) back.searchParams.set(name, value);
        return route.fulfill({
          contentType: 'text/html',
          body: `<script>location.replace(${JSON.stringify(back.href)})</script>`,
        });
      },
    );
    await page.goto(address('/signin', { invite_token: invite(foreign, 'team') }));
    await page.getByRole('button', { name: /google/i }).click();
    await expect(text(page, `${companyRequiredText} To join, open your invitation link again.`)).toBeVisible();
    await expect(companyLoginButton(page)).toBeEnabled();
    await waitForRequestsSoFar(page);
    expect(server.starts).toEqual([]);
  });

  test('a sign-up of an app opened with it shows our text and "Go back"', async ({ page }) => {
    const server = await serve(page, 'an app');
    await page.goto(`/web/signup?${new URLSearchParams(inAddress)}`);
    await expect(text(page, companyRequiredText)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
    await expect(page.getByText(inAddress.message)).toHaveCount(0);
    await waitForRequestsSoFar(page, api);
    expect(server.starts).toEqual([]);
  });

  test("a company's own page shows our text beside its one button and cleans its address", async ({ page }) => {
    const { server, starts } = await mockCompany(page, { account: 'previous-person' });
    await page.goto(companyAddress(inAddress));
    await expect(text(page, companyRequiredText)).toBeVisible();
    await expectCompanyPage(page);
    await expect(page).toHaveURL((url) => url.origin + url.pathname === companyPage && !url.searchParams.has('error'));
    for (const key of Object.keys(inAddress)) expect(page.url()).not.toContain(`${key}=`);
    await expectNotOpened(page, server);
    expect(starts).toEqual([]);
  });
});
