import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { linkApproval } from '../usecases/mocks';
import { cookieSession } from './cookie-app.helpers';
import { jwt, password } from './email-verification.helpers';
import { failure, formSelector, hold, mockHosted, mount, watchFor } from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { answerTypedCodes, fillCredentials, OTP } from './passwordless-approval.helpers';
import { mockRoute } from './push-runtime.helpers';
import { allInApp, expectWithRequest, mockSignInRequests, requestQuery, serveHostedLogin } from './server-screens.helpers';
import {
  api,
  app,
  appOrigin,
  countLoads,
  expectAppAt,
  gateAppId,
  loginButton,
  mockGateServer,
  signedIn,
  signInForm,
  signInWithPassword,
  tokens,
  useGateApp,
} from './sign-in-gate.helpers';
import { connectionBeside, identityProvider, linkTo, mockIssuer, mockSsoStart, okta, startPath } from './sso.helpers';

// The app of src/dev-gate.tsx with no list of screens: the server's settings say which of them are in the app.

const setupText = 'This service is not set up correctly. Contact its administrator.';
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const parentOf = (count: number) => ({ parent_challenge_id: requestQuery(count).parent_challenge_id });
/** The `max_age` of every start. */
const maxAges = (server: Awaited<ReturnType<typeof mockSignInRequests>>) =>
  server.starts.map((start) => start.searchParams.get('max_age'));
/** The paths the browser loads from now on. */
const watchPaths = (page: Page) => {
  const paths: string[] = [];
  page.on('requestfinished', (request) => request.isNavigationRequest() && paths.push(new URL(request.url()).pathname));
  return paths;
};
const delaySettings = (page: Page, delay: number) =>
  page.route(
    (url) => url.pathname === '/app/settings',
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      return route.fallback();
    },
  );
const settingsLoading = (page: Page) => page.getByRole('heading', { name: 'Checking your session', exact: true });
const signUp = async (page: Page) => {
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
};

const install = async (
  page: Page,
  screens: Record<string, unknown> = allInApp,
  settings: Record<string, unknown> = {},
  options: Parameters<typeof mockSignInRequests>[1] = {},
) => {
  await mockGateServer(page, { screens, ...settings });
  await useGateApp(page, { screens: null });
  return mockSignInRequests(page, options);
};

for (const [name, path] of [
  ['an app at the root', ''],
  ['an app under a path', '/app'],
] as const) {
  test(`the sign-in of ${name} asks the server first and ends on the asked page`, async ({ page }) => {
    const base_url = appOrigin + path;
    const server = await install(page, { ...allInApp, base_url }, {}, { signIn: `${base_url}/signin` });
    await page.goto(`${path}/notes?id=7#a`);
    await expect(signInForm(page)).toBeVisible();
    await expect(app(page)).toHaveCount(0);
    await expectWithRequest(page, `${path}/signin`);
    expect(server.starts).toHaveLength(1);
    expect(Object.fromEntries(server.starts[0]?.searchParams ?? [])).toMatchObject({
      client_id: gateAppId,
      redirect_uri: `${base_url}/`,
      response_type: 'code',
    });

    await signInWithPassword(page);
    await expectAppAt(page, `${path}/notes?id=7#a`);
    expect(server.signIns).toEqual([expect.objectContaining({ email: 'mailbox@example.com', password, ...parentOf(1) })]);
    expect(server.starts).toHaveLength(1);
  });
}

test('a user signed in at another app of the server gets the page and never the form', async ({ page }) => {
  const server = await install(page, allInApp, {}, { hasSession: true });
  const expectNoForm = await watchFor(page, formSelector);
  await page.goto('/notes?id=7#a');
  await expectAppAt(page, '/notes?id=7#a');
  await expectNoForm();
  expect(server.starts).toHaveLength(1);
  expect(server.signIns).toEqual([]);
});

test('a sign-in address that lost its request shows the form and does not ask again', async ({ page }) => {
  const server = await install(page);
  await page.goto('/notes');
  await expectWithRequest(page, '/signin');
  await page.goto('/signin');
  await expect(signInForm(page)).toBeVisible();
  await waitForRequestsSoFar(page, api);
  expect(server.starts).toHaveLength(1);
});

// The provider asks the server before it shows a form. A connection alone in the address goes before that question.
const sso = { enabled: true, only: false, connections: [okta] };
for (const [name, link] of [
  ["the form's own address", linkTo('/signin', api)],
  ['another page', linkTo('/reports', api)],
] as const) {
  test(`a connection with the issuer of the server at ${name}, and no session there: the form shows, and no SSO starts`, async ({
    page,
  }) => {
    const server = await install(page, allInApp, { sso });
    await mockIssuer(page, api);
    const starts = await mockSsoStart(page);
    await page.goto(link);
    await expectWithRequest(page, '/signin');
    await expect(connectionBeside(page)).toBeEnabled();
    await waitForRequestsSoFar(page, api);
    expect(server.starts.map((start) => start.searchParams.has('connection'))).toEqual([false]);
    expect(starts).toEqual([]);
  });
}

for (const path of ['/reports', '/signin']) {
  test(`over an unfinished sign-in, a connection with iss at ${path} asks the server once more, without it, and signs in`, async ({
    page,
  }) => {
    const server = await install(page, allInApp, { sso });
    await mockIssuer(page, api);
    const starts = await mockSsoStart(page);
    await page.goto('/notes');
    await expectWithRequest(page, '/signin');
    // The person signs in on the company's page.
    server.hasSession = true;
    await page.goto(linkTo(path, api));
    await expect(app(page)).toBeVisible();
    expect(server.starts.map((start) => start.searchParams.has('connection'))).toEqual([false, false]);
    expect(starts).toEqual([]);
  });
}

// On a busy machine the page alone can need more than 5 seconds before it sends the start, so both tests wait for the
// request or the answer itself, and only then for what the page shows.
test("a connection at the form's own address starts SSO once and asks the server for nothing", async ({ page }) => {
  test.slow();
  const server = await install(page, allInApp, { sso });
  const starts = await mockSsoStart(page);
  const release = await hold(page, startPath);
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === startPath);
  await page.goto(linkTo('/signin'));
  await asked;
  // The start takes its time, and nothing else may begin meanwhile.
  await page.waitForTimeout(3000);
  expect(server.starts).toEqual([]);
  release();
  await expect(identityProvider(page)).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await expect(identityProvider(page)).toBeVisible();
  expect(starts.map(({ body }) => body.connection_id)).toEqual([okta.id]);
  expect(server.starts).toEqual([]);
});

test("a connection at the form's own address whose start is refused leaves the message on the form", async ({ page }) => {
  test.slow();
  const server = await install(page, allInApp, { sso });
  const refusal = 'Sign in with Okta to continue.';
  let tries = 0;
  await page.route(
    (url) => url.pathname === startPath,
    (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      tries += 1;
      return failure(route, 403, 'error.auth.flow.connection.required', refusal);
    },
  );
  const refused = page.waitForResponse(
    (response) => new URL(response.url()).pathname === startPath && response.request().method() === 'POST',
  );
  await page.goto(linkTo('/signin'));
  await refused;
  const message = page.getByRole('alert').filter({ hasText: refusal });
  await expect(message).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await expect(message).toBeVisible();
  await expect(signInForm(page)).toBeVisible();
  await expect(connectionBeside(page)).toBeEnabled();
  expect(tries).toBe(1);
  expect(server.starts).toEqual([]);
});

test('the sign-in address without a connection asks the server first, and starts no SSO', async ({ page }) => {
  const server = await install(page, allInApp, { sso });
  const starts = await mockSsoStart(page);
  await page.goto('/signin');
  await expectWithRequest(page, '/signin');
  await expect(connectionBeside(page)).toBeEnabled();
  await waitForRequestsSoFar(page, api);
  expect(server.starts).toHaveLength(1);
  expect(starts).toEqual([]);
});

for (const [name, hasSession] of [
  ["the server's session is over", false],
  ['the server still has a session', true],
] as const) {
  test(`after a sign-out the next sign-in in that tab asks for the credentials again, when ${name}`, async ({ page }) => {
    const server = await install(page, allInApp, {}, { hasSession });
    await signedIn(page);
    await page.goto('/notes');
    await expect(app(page)).toBeVisible();
    await loginButton(page).click();
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/signin`);
    await waitForRequestsSoFar(page, api);
    expect(server.starts).toHaveLength(0);

    // A new page load goes through the server.
    await page.reload();
    await expectWithRequest(page, '/signin');
    await expect(signInForm(page)).toBeVisible();
    await expect(app(page)).toHaveCount(0);
    expect(maxAges(server)).toEqual(['0']);
    await signInWithPassword(page);
    await expectAppAt(page, '/');
  });
}

test("a sign-out after a sign-in through the server ends the server's session and shows the form", async ({ page }) => {
  const server = await install(page);
  await page.goto('/notes');
  await signInWithPassword(page);
  await expectAppAt(page, '/notes');
  expect(server.hasSession).toBe(true);

  await loginButton(page).click();
  await expectWithRequest(page, '/signin', {}, 2);
  await expect(signInForm(page)).toBeVisible();
  expect(server.signOuts).toHaveLength(1);
  expect(maxAges(server)).toEqual([null, '0']);
  await page.reload();
  await expect(signInForm(page)).toBeVisible();
  await expect(app(page)).toHaveCount(0);
});

test.describe('app code that opens another page right after a sign-out', () => {
  const signIn = async (page: Page) => {
    const server = await install(page);
    await page.goto('/notes');
    await signInWithPassword(page);
    await expectAppAt(page, '/notes');
    return { server, paths: watchPaths(page) };
  };
  const signOutAndOpen = (page: Page, way: 'useAuth' | 'passflow', address: string) =>
    page.evaluate(
      ([name, to]) => {
        const run = async () => {
          await window.gateApp?.signOut[name]();
          window.location.href = to;
        };
        void run();
      },
      [way, address] as const,
    );

  test('with logout() from useAuth(), the visit to the end of the session arrives and the other page does not open', async ({
    page,
  }) => {
    const { server, paths } = await signIn(page);
    // The page is still there while the server answers.
    await page.route(`${api}/oidc/end_session**`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      return route.fallback();
    });
    await signOutAndOpen(page, 'useAuth', '/bye');
    await expectWithRequest(page, '/signin', {}, 2);
    await expect(signInForm(page)).toBeVisible();
    expect(server.signOuts).toHaveLength(1);
    expect(server.hasSession).toBe(false);
    expect(paths).not.toContain('/bye');
    expect(maxAges(server)).toEqual([null, '0']);
  });

  test('with passflow.logOut(), the next sign-in asks for the credentials again', async ({ page }) => {
    const { server } = await signIn(page);
    // The visit gets no answer in this test.
    await page.route(`${api}/oidc/end_session**`, () => undefined);
    // A page that needs no request: with a mocked server, Chromium does not finish a second one here.
    await signOutAndOpen(page, 'passflow', 'about:blank');
    await expect(page).toHaveURL('about:blank');
    await page.goto('/notes');
    await expectWithRequest(page, '/signin', {}, 2);
    expect(server.hasSession).toBe(true);
    expect(maxAges(server)).toEqual([null, '0']);
    await signInWithPassword(page);
    await expectAppAt(page, '/notes');
  });
});

test("the browser's Back after a sign-in through the server opens the app, once", async ({ page }) => {
  const server = await install(page);
  await page.goto('/notes');
  await signInWithPassword(page);
  await expectAppAt(page, '/notes');
  const paths = watchPaths(page);
  await page.goBack();
  await expectAppAt(page, '/');
  await waitForRequestsSoFar(page, api);
  expect(paths).toEqual(['/signin', '/']);
  expect(server.starts).toHaveLength(1);
});

test('an invitation in an app under a path opens for a signed-in user, and the app does not mount before', async ({ page }) => {
  const invitation = jwt({ type: 'invite', email: 'mailbox@example.com', tenant_name: 'My Workspace' });
  await install(page, { ...allInApp, base_url: `${appOrigin}/app` });
  await delaySettings(page, 1_000);
  await signedIn(page);
  await page.goto(`/app/invitation?invite_token=${invitation}`);
  await expect(settingsLoading(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
  await expect(page).toHaveURL(`${appOrigin}/app/invitation?invite_token=${invitation}`);
  expect(await page.evaluate(() => window.gateApp?.mounts ?? [])).toEqual([]);
});

for (const [name, settings, session] of [
  ['keeps its tokens in cookies', { token_delivery: 'cookie' }, cookieSession],
  ['has a client secret', { public_client: false }, tokens],
] as const) {
  test(`an app that ${name} shows the form without asking the server`, async ({ page }) => {
    const server = await install(page, allInApp, settings);
    await page.route('**/auth/login', (route) => route.fulfill({ json: session() }));
    await page.goto('/notes');
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/signin`);
    await signInWithPassword(page);
    await expectAppAt(page, '/notes');
    expect(server.starts).toHaveLength(0);
  });
}

test('a page on another origin than base_url uses its paths and does not ask the server', async ({ page }) => {
  const server = await install(page, { ...allInApp, base_url: 'https://x.example.test', sign_in: '/login' });
  await page.goto('/notes');
  await expect(signInForm(page)).toBeVisible();
  await expect(page).toHaveURL(`${appOrigin}/login`);
  await signInWithPassword(page);
  await expectAppAt(page, '/notes');
  expect(server.starts).toHaveLength(0);
});

test.describe('a move between the app and the hosted login keeps the request', () => {
  test('with the sign-in in the app', async ({ page }) => {
    await mockHosted(page);
    const visits = await serveHostedLogin(page);
    const server = await install(page, { hosted_login: true, base_url: appOrigin, sign_in: '/signin' });
    await page.goto('/notes');
    await link(page, 'Sign Up').click();
    await expectWithRequest(page, `${mount}/signup`);
    expect(visits.map((url) => url.pathname)).toEqual(['/web/signup']);

    await link(page, 'Sign In').click();
    await expectWithRequest(page, '/signin');
    await link(page, 'Forgot Password?').click();
    await expectWithRequest(page, `${mount}/forgot-password`, {
      redirectto: `${appOrigin}/`,
      default_method: 'email_or_username',
    });
    expect(visits.map((url) => url.pathname)).toEqual(['/web/signup', '/web/forgot-password']);

    await link(page, 'Sign In').click();
    await expectWithRequest(page, '/signin');
    await signInWithPassword(page);
    await expectAppAt(page, '/notes');
    expect(server.starts).toHaveLength(1);
    expect(server.signIns).toEqual([expect.objectContaining(parentOf(1))]);
  });

  test('for a signed-in user who opens the forgotten password', async ({ page }) => {
    await mockHosted(page);
    const visits = await serveHostedLogin(page);
    const server = await install(page, { hosted_login: true, base_url: appOrigin, sign_in: '/signin' });
    await signedIn(page);
    await page.goto(`/signin?${new URLSearchParams(requestQuery())}`);
    await expect(signInForm(page)).toBeVisible();
    await link(page, 'Forgot Password?').click();
    await expectWithRequest(page, `${mount}/forgot-password`, {
      redirectto: `${appOrigin}/`,
      default_method: 'email_or_username',
    });
    await expect(link(page, 'Sign In')).toBeVisible();
    expect(visits.map((url) => url.pathname)).toEqual(['/web/forgot-password']);
    expect(server.starts).toHaveLength(0);
  });

  test('with the sign-in on the hosted page', async ({ page }) => {
    await mockHosted(page);
    const visits = await serveHostedLogin(page);
    const server = await install(
      page,
      { hosted_login: true, base_url: appOrigin, sign_up: '/signup', forgot_password: '/forgot-password' },
      {},
      { signIn: `${api}/web/signin` },
    );
    await page.goto('/notes');
    await expectWithRequest(page, `${mount}/signin`);
    await link(page, 'Sign Up').click();
    await expectWithRequest(page, '/signup');

    await link(page, 'Sign In').click();
    await expectWithRequest(page, `${mount}/signin`);
    expect(visits.map((url) => url.pathname)).toEqual(['/web/signin', '/web']);
    await link(page, 'Forgot Password?').click();
    await expectWithRequest(page, '/forgot-password', { default_method: 'email_or_username' });

    await link(page, 'Sign In').click();
    await expectWithRequest(page, `${mount}/signin`);
    await link(page, 'Sign Up').click();
    await expectWithRequest(page, '/signup');
    await signUp(page);
    await expectAppAt(page, '/notes');
    expect(server.starts).toHaveLength(1);
    expect(server.signIns).toEqual([expect.objectContaining(parentOf(1))]);
  });
});

test.describe('with the hosted login off', () => {
  /** What the console says, and the ways out of the app. */
  const watch = (page: Page) => {
    const errors: string[] = [];
    const left: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('request', (request) => {
      if (request.isNavigationRequest() && !request.url().startsWith(appOrigin)) left.push(request.url());
    });
    return { errors, left };
  };
  const expectSetupText = async (page: Page) => {
    await expect(page.getByText(setupText)).toBeVisible();
    await expect(page.locator('.passflow-window-cover').getByRole('button')).toHaveCount(0);
    await waitForRequestsSoFar(page, api);
  };

  test('a flow without a path has no link, and its address says that the app is not set up', async ({ page }) => {
    await install(page, { hosted_login: false, base_url: appOrigin, sign_in: '/signin' });
    await page.goto('/notes');
    await expect(signInForm(page)).toBeVisible();
    await expect(page.getByRole('link')).toHaveCount(0);

    const { errors, left } = watch(page);
    for (const [path, flow] of [
      ['/signup', 'signUp'],
      ['/forgot-password', 'forgotPassword'],
    ] as const) {
      await page.goto(path);
      await expectSetupText(page);
      await expect(page).toHaveURL(appOrigin + path);
      expect(errors.filter((text) => text.includes(flow) && text.includes('screens'))).not.toEqual([]);
    }
    expect(left).toEqual([]);
  });

  test('an app without a sign-in says so on every page', async ({ page }) => {
    const { errors, left } = watch(page);
    await install(page, { hosted_login: false, base_url: appOrigin });
    await page.goto('/notes');
    await expectSetupText(page);
    await expect(app(page)).toHaveCount(0);
    expect(errors.filter((text) => text.includes('signIn') && text.includes('screens'))).not.toEqual([]);
    expect(left).toEqual([]);
  });
});

test.describe('an emailed link on the sign-in address', () => {
  const emailed = (extra: Record<string, string> = {}) => ({
    app_id: gateAppId,
    challenge_id: 'approval-row',
    otp: OTP,
    ...parentOf(1),
    ...extra,
  });
  const open = async (page: Page, query: Record<string, string>) => {
    await page.goto(`/signin?${new URLSearchParams(query)}`);
  };

  test('signs in with its code under the open request', async ({ page }) => {
    const server = await install(page);
    await page.goto('/notes');
    await expectWithRequest(page, '/signin');
    const completes = await answerTypedCodes(page, { redirect_url: server.answer() });
    await open(page, emailed());
    await expectAppAt(page, '/notes');
    expect(completes).toEqual([expect.objectContaining({ challenge_id: 'approval-row', otp: OTP, ...parentOf(1) })]);
    expect(server.starts).toHaveLength(1);
  });

  for (const who of ['nobody signed in', 'a signed-in user']) {
    test(`asks for the approval with ${who}, at the address of the code step`, async ({ page }) => {
      const approval = { approved: false, pendingPolls: 0, starts: [], decisions: [] as unknown[], exchanges: [] };
      await linkApproval(page, approval);
      const server = await install(page);
      if (who === 'a signed-in user') await signedIn(page);
      const loads = countLoads(page);
      const query = emailed({ flow: 'approval' });
      await open(page, query);
      await expect(page.getByTestId('passwordless-approval')).toBeVisible();
      await expect(page).toHaveURL((url) => url.pathname === '/verify-challenge-otp');
      expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(query);
      expect(loads()).toBe(1);

      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByText('Approved. Return to the tab that started sign-in.')).toBeVisible();
      expect(approval.decisions).toEqual([{ challenge_id: 'approval-row', otp: OTP, approve: true }]);
      expect(server.starts).toHaveLength(0);
    });
  }
});

test.describe('while the settings load, a signed-out user sees that the session is checked', () => {
  type Answer = 'fails' | 'never comes' | 'comes';
  const apps = [
    { name: 'an app with no list of screens', inApp: false },
    { name: 'an app that lists our screens', inApp: true },
  ] as const;

  const installApp = async (page: Page, inApp: boolean) => {
    await mockHosted(page);
    await serveHostedLogin(page);
    await mockGateServer(page, { screens: inApp ? allInApp : { hosted_login: true } });
    await useGateApp(page, inApp ? {} : { screens: null });
    await mockSignInRequests(page, inApp ? {} : { signIn: `${api}/web/signin` });
  };
  const expectSignIn = async (page: Page, inApp: boolean) => {
    await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible({ timeout: 20_000 });
    // The page that opens reads the settings again.
    await expect(signInForm(page)).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL((url) => url.pathname === (inApp ? '/signin' : `${mount}/signin`));
  };

  for (const { name, inApp } of apps) {
    for (const settings of ['fails', 'never comes'] as const) {
      test(`${name}, when the answer with the settings ${settings}`, async ({ page }) => {
        // Only the form of the app shows a failed read itself.
        const [title, button] =
          inApp && settings === 'fails' ? ['Something went wrong', 'Go back'] : ['We could not sign you in', 'Sign in again'];
        await installApp(page, inApp);
        let answer: Answer = settings;
        await page.route(
          (url) => url.pathname === '/app/settings',
          (route) => {
            if (answer === 'never comes') return;
            return answer === 'fails' ? route.fulfill({ status: 500, json: {} }) : route.fallback();
          },
        );
        await page.goto('/notes');
        if (settings === 'never comes') await expect(settingsLoading(page)).toBeVisible();
        // The provider waits for 10 seconds.
        await expect(page.getByRole('button', { name: button, exact: true })).toBeEnabled({ timeout: 20_000 });
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();

        answer = 'comes';
        await page.getByRole('button', { name: button, exact: true }).click();
        await expectSignIn(page, inApp);
      });
    }

    test(`${name}, when the settings come after 5 seconds`, async ({ page }) => {
      await installApp(page, inApp);
      await delaySettings(page, 5_000);
      await page.goto('/notes');
      await expect(settingsLoading(page)).toBeVisible();
      await expectSignIn(page, inApp);
    });
  }
});

test('a password reset link with a hash route opens the form at its plain address and signs in', async ({ page }) => {
  const server = await install(page, { ...allInApp, reset_password: '/#/password/reset' });
  const changes = await mockRoute(page, '/auth/password/change', 'POST', () => ({ json: tokens() }));
  const token = jwt({ type: 'password_reset' });
  const loads = countLoads(page);
  await page.goto(`/#/password/reset?token=${token}`);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await expect(page).toHaveURL(`${appOrigin}/password/reset?token=${token}`);
  expect(loads()).toBe(1);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();
  await expectAppAt(page, '/');
  expect(changes.map((request) => request.headers().authorization)).toEqual([`Bearer ${token}`]);
  expect(server.starts).toHaveLength(0);
});
