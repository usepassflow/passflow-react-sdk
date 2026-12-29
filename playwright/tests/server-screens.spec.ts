import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { linkApproval } from '../usecases/mocks';
import { cookieSession } from './cookie-app.helpers';
import { jwt, password } from './email-verification.helpers';
import { formSelector, mockHosted, mount, watchFor } from './hosted-page.helpers';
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

// The app of src/dev-gate.tsx with no list of screens: the server's settings say which of them are in the app.

const setupText = 'This service is not set up correctly. Contact its administrator.';
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const parentOf = (count: number) => ({ parent_challenge_id: requestQuery(count).parent_challenge_id });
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

for (const [name, hasSession] of [
  ["the server's session is over", false],
  ["another app's session is still alive", true],
] as const) {
  test(`a sign-out shows the form without asking the server, and a reload does not sign the user back in when ${name}`, async ({
    page,
  }) => {
    const server = await install(page, allInApp, {}, { hasSession });
    await signedIn(page);
    await page.goto('/notes');
    await expect(app(page)).toBeVisible();
    await loginButton(page).click();
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/signin`);
    await waitForRequestsSoFar(page, api);
    expect(server.starts).toHaveLength(0);

    // A new page load asks the server, which comes back to the form.
    await page.reload();
    await expectWithRequest(page, '/signin');
    await expect(signInForm(page)).toBeVisible();
    await expect(app(page)).toHaveCount(0);
    expect(server.starts).toHaveLength(1);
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
  await page.reload();
  await expect(signInForm(page)).toBeVisible();
  await expect(app(page)).toHaveCount(0);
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

test.describe('a signed-out user never stays on an empty page', () => {
  type Answer = 'fails' | 'never comes' | 'comes';

  /** `answer.settings` says what becomes of the next read of the settings. */
  const installSettings = async (page: Page, app: (typeof apps)[number], settings: Answer, delay = 0) => {
    await mockHosted(page);
    await serveHostedLogin(page);
    await mockGateServer(page, { screens: app.inApp ? allInApp : { hosted_login: true } });
    await useGateApp(page, app.inApp ? {} : { screens: null });
    await mockSignInRequests(page, app.inApp ? {} : { signIn: `${api}/web/signin` });
    const answer = { settings };
    await page.route(
      (url) => url.pathname === '/app/settings',
      async (route) => {
        if (answer.settings === 'never comes') return;
        if (answer.settings === 'fails') return route.fulfill({ status: 500, json: {} });
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        return route.fallback();
      },
    );
    return answer;
  };

  /** Tells how many ms after `begun` the first heading or button was there, over every page load. */
  const watchEmptyPage = async (page: Page, begun: number) => {
    let emptyFor: number | undefined;
    await page.exposeFunction('reportShown', (at: number) => {
      emptyFor ??= at - begun;
    });
    await page.addInitScript(() => {
      const look = () => {
        if (document.querySelector('h1, h2, button')) {
          void (window as unknown as { reportShown: (at: number) => void }).reportShown(Date.now());
        } else requestAnimationFrame(look);
      };
      look();
    });
    return () => emptyFor;
  };

  /** Keeps the times and a picture of the end in the report. */
  const record = async (page: Page, emptyFor: number | undefined, begun: number) => {
    const empty = emptyFor === undefined ? 'empty all the time' : `empty for ${emptyFor} ms`;
    const times = `${empty}, looked at after ${Date.now() - begun} ms`;
    test.info().annotations.push({ type: 'times', description: times });
    await test.info().attach('end.png', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  };

  const apps = [
    { name: 'an app with no list of screens', inApp: false },
    { name: 'an app that lists our screens', inApp: true },
  ] as const;

  const expectSignIn = async (page: Page, inApp: boolean) => {
    await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === (inApp ? '/signin' : `${mount}/signin`));
  };

  for (const app of apps) {
    for (const settings of ['fails', 'never comes'] as const) {
      test(`${app.name}, when the answer with the settings ${settings}`, async ({ page }) => {
        test.setTimeout(90_000);
        // Only the form of the app shows a failed read itself.
        const [title, button] =
          app.inApp && settings === 'fails'
            ? ['Something went wrong', 'Go back']
            : ['We could not sign you in', 'Sign in again'];
        const answer = await installSettings(page, app, settings);
        const begun = Date.now();
        const emptyFor = await watchEmptyPage(page, begun);
        await page.goto('/notes');
        try {
          await expect(page.getByRole('button', { name: button, exact: true })).toBeEnabled({ timeout: 30_000 });
        } finally {
          await record(page, emptyFor(), begun);
        }
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();

        answer.settings = 'comes';
        await page.getByRole('button', { name: button, exact: true }).click();
        await expectSignIn(page, app.inApp);
      });
    }

    test(`${app.name}, when the settings come after 5 seconds`, async ({ page }) => {
      await installSettings(page, app, 'comes', 5_000);
      const begun = Date.now();
      const emptyFor = await watchEmptyPage(page, begun);
      await page.goto('/notes');
      await expect(signInForm(page)).toBeVisible({ timeout: 20_000 });
      await record(page, emptyFor(), begun);
      await expectSignIn(page, app.inApp);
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
