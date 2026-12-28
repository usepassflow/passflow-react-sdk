import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { cookieSession } from './cookie-app.helpers';
import { jwt, password } from './email-verification.helpers';
import { linkApproval, linkSignIn } from '../usecases/mocks';
import { corsHeaders, onState } from './enrollment-contract.helpers';
import { completedData, endpoint, expectCodes, finish, ok, paths, setupData, showCodes } from './enrollment-runtime.helpers';
import { installServerKeys, signedTokens } from './hosted-landing.helpers';
import { answerTypedCodes, approvalUrl, expiresAt, fillCredentials, OTP } from './passwordless-approval.helpers';
import { mockRoute } from './push-runtime.helpers';
import {
  api,
  app,
  appOrigin,
  appRouterMoves,
  askedPage,
  countLoads,
  expectAppAt,
  loginButton,
  mockGateServer,
  oweSecondFactor,
  signedIn,
  signInForm,
  signInWithPassword,
  tokens,
  useAppRouter,
  useGateApp,
} from './sign-in-gate.helpers';

// The app of src/dev-gate.tsx: nothing of it shows before the sign-in, and the user ends on the page they asked for.

const code = (page: Page) => page.getByRole('textbox', { name: 'Verification code', exact: true });
const invitation = jwt({ type: 'invite', email: 'mailbox@example.com', tenant_name: 'My Workspace', inviter_name: 'Alex' });
const signInAgain = { available_factors: [], error: 'upgrade_required', sign_in_required: true };

/** Writes down when the provider's own screens were in the page. */
const watchCover = (page: Page) =>
  page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.passflow-window-cover')) document.documentElement.dataset.covered = 'yes';
    }).observe(document, { childList: true, subtree: true });
  });
const wasCovered = (page: Page) => page.evaluate(() => document.documentElement.dataset.covered ?? 'no');

test('a deep page asks for the sign-in and opens after it with no page load', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  const loads = countLoads(page);
  await page.goto('/notes?id=7#a');
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  await expect(signInForm(page)).toBeVisible();
  await expect(app(page)).toHaveCount(0);

  await signInWithPassword(page);
  await expectAppAt(page, '/notes?id=7#a');
  expect(loads()).toBe(1);
  // StrictMode mounts twice, at one address.
  expect(new Set(await page.evaluate(() => window.gateApp?.mounts))).toEqual(new Set(['/notes?id=7#a']));
});

test('a second factor set up during the sign-in opens the asked page after the recovery codes', async ({ page }) => {
  await mockGateServer(page);
  await oweSecondFactor(page);
  await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'direct' } }));
  await endpoint(page, paths.begin, [ok(setupData())]);
  await endpoint(page, paths.confirm, [ok({ ...completedData, ...tokens() })]);
  await useGateApp(page);
  await page.goto('/notes?id=7#a');
  await signInWithPassword(page);
  await showCodes(page);
  await expect(app(page)).toHaveCount(0);
  await finish(page);
  await expectAppAt(page, '/notes?id=7#a');
});

test.describe('in a cookie app, the recovery codes of a first setup', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await mockGateServer(page, { token_delivery: 'cookie' });
    await oweSecondFactor(page);
    await onState(page, (route) => route.fulfill({ headers: corsHeaders, json: { enrollment: 'direct' } }));
    await endpoint(page, paths.begin, [ok(setupData())]);
    await endpoint(page, paths.confirm, [ok({ ...completedData, ...cookieSession() })]);
    await useGateApp(page);
    await page.goto('/notes?id=7#a');
    await signInWithPassword(page);
    await showCodes(page);
  });

  test('stay for longer than five minutes, and Continue opens the asked page', async ({ page }) => {
    await page.clock.runFor(6 * 60_000);
    // As a move of the page does, it asks again who is signed in.
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
    await expectCodes(page);
    await expect(app(page)).toHaveCount(0);
    await finish(page);
    await expectAppAt(page, '/notes?id=7#a');
  });

  test('lead to the app with browser Back, signed in', async ({ page }) => {
    await page.goBack();
    await expectAppAt(page, '/notes?id=7#a');
    await expect(loginButton(page)).toBeVisible();
  });

  test('lead to the app with a reload, signed in', async ({ page }) => {
    await page.reload();
    await expect(app(page)).toBeVisible();
    await expect(loginButton(page)).toBeVisible();
  });
});

test('a signed-in reload shows the app and never the sign-in', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await watchCover(page);
  await page.goto('/notes');
  await expectAppAt(page, '/notes');
  await page.reload();
  await expectAppAt(page, '/notes');
  expect(await wasCovered(page)).toBe('no');
});

test('a reload on the form keeps the asked page, also in an app under a path', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page, { pathPrefix: '/app', redirectUrl: '/app/' });
  await page.goto('/app/notes?id=7');
  await expect(page).toHaveURL(`${appOrigin}/app/signin`);
  await page.reload();
  await expect(signInForm(page)).toBeVisible();
  await signInWithPassword(page);
  await expectAppAt(page, '/app/notes?id=7');
});

test.describe('Back after a sign-in never shows a step of it', () => {
  /** The page before the app, so that Back has somewhere to go. */
  const openFrom = async (page: Page, path: string) => {
    await page.route('**/before', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Before</h1>' }));
    await page.goto('/before');
    await page.goto(path);
  };
  const expectNoStepOnBack = async (page: Page) => {
    for (let step = 0; step < 4 && !page.url().endsWith('/before'); step += 1) {
      await page.goBack();
      if (page.url().endsWith('/before')) break;
      await expect(app(page)).toBeVisible();
      await expect(page.locator('.passflow-window-cover')).toHaveCount(0);
    }
    await expect(page.getByRole('heading', { name: 'Before' })).toBeVisible();
  };

  test('a password', async ({ page }) => {
    await mockGateServer(page);
    await useGateApp(page);
    await openFrom(page, '/notes');
    await signInWithPassword(page);
    await expectAppAt(page, '/notes');
    await expectNoStepOnBack(page);
  });

  test('an emailed code', async ({ page }) => {
    await mockGateServer(page, {
      auth_strategies: [{ strategy: { identity: 'email', challenge: 'otp', transport: 'email' }, type: 'internal' }],
      force_passwordless_login: true,
    });
    await useGateApp(page);
    await page.route('**/auth/passwordless/start', (route) =>
      route.fulfill({ json: { challenge_id: 'gate-code', expires_at: expiresAt } }),
    );
    await answerTypedCodes(page, tokens());
    await openFrom(page, '/notes');
    await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
    await page.getByRole('button', { name: /^Sign In/ }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/verify-challenge-otp');
    await page.getByRole('textbox').first().pressSequentially(OTP);
    await expectAppAt(page, '/notes');
    await expectNoStepOnBack(page);
  });

  test('a second factor', async ({ page }) => {
    await mockGateServer(page);
    await oweSecondFactor(page);
    await useGateApp(page);
    await openFrom(page, '/notes?id=7#a');
    await signInWithPassword(page);
    await expect(page).toHaveURL((url) => url.pathname === '/two-factor-verify');
    await code(page).pressSequentially('123456');
    await expectAppAt(page, '/notes?id=7#a');
    await expectNoStepOnBack(page);
  });

  test('an invitation, by way of the sign-up', async ({ page }) => {
    await mockGateServer(page);
    await useGateApp(page);
    const sent: unknown[] = [];
    await page.route('**/auth/register', (route) => {
      sent.push(route.request().postDataJSON().invite_token);
      return route.fulfill({ json: tokens() });
    });
    await openFrom(page, `/invitation?invite_token=${invitation}`);
    await expect(page.getByRole('heading', { name: 'Sign in to join My Workspace.' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign Up' }).click();
    await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
    await expectAppAt(page, '/');
    expect(sent).toEqual([invitation]);
    await expectNoStepOnBack(page);
  });

  test('a step-up that needs a new sign-in', async ({ page }) => {
    await mockGateServer(page);
    await useGateApp(page);
    await signedIn(page);
    await page.route('**/api/protected', (route) => route.fulfill({ status: 403, json: signInAgain }));
    await openFrom(page, '/notes?id=7');
    await page.getByRole('button', { name: 'Load protected' }).click();
    await expect(page).toHaveURL(`${appOrigin}/signin`);
    await expect(app(page)).toHaveCount(0);
    await signInWithPassword(page);
    await expectAppAt(page, '/notes?id=7');
    await expectNoStepOnBack(page);
  });
});

test('Back from a step-up sign-in that was not made shows the app again', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await page.route('**/api/protected', (route) => route.fulfill({ status: 403, json: signInAgain }));
  await page.goto('/notes');
  await page.getByRole('button', { name: 'Load protected' }).click();
  await expect(signInForm(page)).toBeVisible();
  await page.goBack();
  await expectAppAt(page, '/notes');
});

test('/signin for a signed-in user opens the app', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page, { redirectUrl: '/home' });
  await signedIn(page);
  await page.goto('/signin');
  await expectAppAt(page, '/home');
});

test('a sign-out in one tab ends the other, and a new sign-in there opens both', async ({ page, context }) => {
  const other = await context.newPage();
  for (const tab of [page, other]) await mockGateServer(tab);
  await useGateApp(page);
  const now = Math.floor(Date.now() / 1000);
  const sessionOf = (sid: string, iat: number) => ({
    ...tokens(),
    access_token: jwt({ type: 'access', scopes: ['openid'], sid, iat }),
    refresh_token: jwt({ type: 'refresh', sid, iat }),
  });
  await page.route('**/auth/login', (route) => route.fulfill({ json: sessionOf('first', now) }));
  await other.route('**/auth/login', (route) => route.fulfill({ json: sessionOf('second', now + 5) }));
  await page.goto('/notes');
  await signInWithPassword(page);
  await expectAppAt(page, '/notes');
  await other.goto('/billing');
  await expectAppAt(other, '/billing');

  await loginButton(other).click();
  for (const tab of [page, other]) await expect(tab).toHaveURL(`${appOrigin}/signin`);
  expect([await askedPage(page), await askedPage(other)]).toEqual([null, null]);

  await signInWithPassword(other);
  await expectAppAt(other, '/');
  await expectAppAt(page, '/');
});

test("after a sign-out the next person does not get the last one's page", async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await page.goto('/');
  await expect(app(page)).toBeVisible();
  await appRouterMoves(page, '/private/notes');
  await loginButton(page).click();
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  expect(await askedPage(page)).toBeNull();
  await signInWithPassword(page);
  await expectAppAt(page, '/');
});

test('app code that moves to a login page after its sign-out ends on the form', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await page.goto('/notes');
  await expect(app(page)).toBeVisible();
  await page.evaluate(() => window.gateApp?.signOutAndGoTo('/login'));
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  await expect(signInForm(page)).toBeVisible();
  expect(await askedPage(page)).toBeNull();
});

test('a session that runs out keeps the page', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  const past = { exp: Math.floor(Date.now() / 1000) - 60, aud: ['test_app_id'] };
  await signedIn(page, { access: jwt({ type: 'access', ...past }), refresh: jwt({ type: 'refresh', ...past }) });
  await page.goto('/notes?id=7');
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  await signInWithPassword(page);
  await expectAppAt(page, '/notes?id=7');
});

test.describe('social sign-in', () => {
  const google = (page: Page) => page.getByRole('button', { name: /google/i });
  /** Starts at the form of a deep page and comes back with a code, as the server sends a PKCE app's user. */
  const goToGoogle = async (page: Page) => {
    const starts: URL[] = [];
    await page.route(`${api}/auth/federated/start/google**`, (route) => {
      starts.push(new URL(route.request().url()));
      return route.fulfill({ contentType: 'text/html', body: '<h1>Google</h1>' });
    });
    await google(page).click();
    await expect(page.getByRole('heading', { name: 'Google' })).toBeVisible();
    expect(starts.at(-1)?.searchParams.get('redirect_url')).toBe(`${appOrigin}/`);
    return `/?code=google-code&user_state=${starts.at(-1)?.searchParams.get('state') ?? 'state'}`;
  };
  const open = async (page: Page) => {
    await mockGateServer(page);
    await useGateApp(page, { federatedSignInMode: 'redirect' });
    await page.goto('/notes?id=7#a');
  };

  test('ends on the asked page, where the app mounts once', async ({ page }) => {
    await open(page);
    await page.route('**/auth/pkce_exchange', (route) => route.fulfill({ json: tokens() }));
    await page.goto(await goToGoogle(page));
    await expectAppAt(page, '/notes?id=7#a');
    expect(new Set(await page.evaluate(() => window.gateApp?.mounts))).toEqual(new Set(['/notes?id=7#a']));
  });

  test('that failed says so, and the next one ends on the asked page', async ({ page }) => {
    await open(page);
    let answers = 0;
    await page.route('**/auth/pkce_exchange', (route) => {
      answers += 1;
      return answers === 1 ? route.fulfill({ status: 400, json: {} }) : route.fulfill({ json: tokens() });
    });
    await page.goto(await goToGoogle(page));
    await expect(page).toHaveURL((url) => url.pathname === '/signin');
    await expect(page.getByText('Sign-in failed. Start again.')).toBeVisible();
    expect(await askedPage(page)).toBe('/notes?id=7#a');
    await page.goto('/signin');
    await signInWithPassword(page);
    await expectAppAt(page, '/notes?id=7#a');
  });

  test('that was refused says so and keeps the asked page', async ({ page }) => {
    await open(page);
    await goToGoogle(page);
    await page.goto('/?error=access_denied&message=Cancelled');
    await expect(page).toHaveURL((url) => url.pathname === '/signin' && url.searchParams.get('error') === 'access_denied');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(app(page)).toHaveCount(0);
    expect(await askedPage(page)).toBe('/notes?id=7#a');
  });

  test('with a second factor in the fragment ends on the asked page', async ({ page }) => {
    await open(page);
    await goToGoogle(page);
    await oweSecondFactor(page);
    await page.goto(`/#tfa_token=${jwt({ type: 'tfa', challenge_id: 'enrollment-contract-factor' })}`);
    await expect(page).toHaveURL((url) => url.pathname === '/two-factor-verify');
    await code(page).pressSequentially('123456');
    await expectAppAt(page, '/notes?id=7#a');
  });
});

test("an app's own ?error= is part of the asked page", async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await page.goto('/billing?error=card_declined');
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  await signInWithPassword(page);
  await expectAppAt(page, '/billing?error=card_declined');
});

test('an invitation opens for a signed-in user, and Switch account asks for another one', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await page.goto(`/signin?invite_token=${invitation}`);
  await expect(page).toHaveURL((url) => url.pathname === '/invitation' && url.searchParams.get('invite_token') === invitation);
  await expect(page.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
  await page.getByRole('button', { name: 'Switch account' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/signin' && url.searchParams.get('invite_token') === invitation);
  await signInWithPassword(page);
  await expectAppAt(page, '/');
});

test('a signed-in user accepts an invitation and ends in the app', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await mockRoute(page, '/user/tenant/join', 'POST', () => ({ json: tokens() }));
  await page.goto(`/invitation?invite_token=${invitation}`);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expectAppAt(page, '/');
});

test('a password reset link signs in and opens the app', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await mockRoute(page, '/auth/password/change', 'POST', () => ({ json: tokens() }));
  await page.goto(`/password/reset?token=${jwt({ type: 'password_reset' })}`);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();
  await expectAppAt(page, '/');
});

test('an email link approved in another browser signs in the page that waits', async ({ page, browser }) => {
  const link = await linkSignIn(page, tokens());
  await useGateApp(page);
  await page.goto('/notes');
  await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
  await page.getByRole('button', { name: 'Sign In with email link', exact: true }).click();
  await expect(page.getByText('Open the link we sent on any device and choose Sign in.')).toBeVisible();
  await expect.poll(() => link.pendingPolls).toBeGreaterThan(0);

  const elsewhere = await (await browser.newContext()).newPage();
  await linkApproval(elsewhere, link);
  await useGateApp(elsewhere);
  await elsewhere.goto(approvalUrl().replace('/web/', '/'));
  await elsewhere.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect.poll(() => link.approved).toBe(true);
  await expect(app(elsewhere)).toHaveCount(0);
  await elsewhere.context().close();

  await expectAppAt(page, '/notes');
});

test('tokens in the fragment for an app in Simple mode open the asked page', async ({ page }) => {
  await mockGateServer(page, { pkce_enabled: false });
  await installServerKeys(page);
  await useGateApp(page);
  await page.goto('/notes#a');
  await expect(signInForm(page)).toBeVisible();
  await page.goto(`/?user_state=x#${new URLSearchParams(signedTokens(undefined, ['test_app_id'], 'mailbox@example.com'))}`);
  await expectAppAt(page, '/notes#a');
});

test('with a prefix the app keeps /signin for itself', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page, { pathPrefix: '/auth' });
  await page.goto('/signin?mine');
  await expect(page).toHaveURL(`${appOrigin}/auth/signin`);
  await signInWithPassword(page);
  await expectAppAt(page, '/signin?mine');
});

test('signInRequired={false} with no screens shows the app to everybody and leaves the address alone', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page, { signInRequired: false, screens: null });
  await page.goto('/signin?mine#a');
  await expectAppAt(page, '/signin?mine#a');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect(await askedPage(page)).toBeNull();
});

test("the app's own sign-in button opens the listed screen and returns to the page", async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page, { signInRequired: false });
  await page.goto('/notes?id=7#a');
  await expectAppAt(page, '/notes?id=7#a');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  await signInWithPassword(page);
  await expectAppAt(page, '/notes?id=7#a');
  await expect(loginButton(page)).toBeVisible();
});

for (const router of ['react-router', 'tanstack'] as const) {
  test(`a ${router} link on a public page opens the sign-in, and the app goes on after it`, async ({ page }) => {
    await mockGateServer(page);
    await useGateApp(page, { signInRequired: false });
    await useAppRouter(page, router);
    const loads = countLoads(page);
    await page.goto('/');
    await expectAppAt(page, '/');
    await page.getByRole('link', { name: 'Sign-in page' }).click();
    await expect(signInForm(page)).toBeVisible();
    await expect(page).toHaveURL(`${appOrigin}/signin`);

    await page.goBack();
    await expectAppAt(page, '/');
    await page.getByRole('link', { name: 'Notes' }).click();
    await expectAppAt(page, '/notes');

    await page.getByRole('link', { name: 'Sign-in page' }).click();
    await signInWithPassword(page);
    await expectAppAt(page, '/notes');
    await expect(loginButton(page)).toBeVisible();
    await page.getByRole('link', { name: 'Private' }).click();
    await expectAppAt(page, '/private?id=7#a');
    expect(loads()).toBe(1);
  });

  for (const [name, open] of [
    ['a link', (page: Page) => page.goto('/').then(() => page.getByRole('link', { name: 'Private' }).click())],
    ['its address', (page: Page) => page.goto('/private?id=7#a')],
  ] as const) {
    test(`a page behind a ${router} guard, opened by ${name}, shows after the sign-in, and not after a sign-out`, async ({
      page,
    }) => {
      await mockGateServer(page);
      await useGateApp(page, { signInRequired: false });
      await useAppRouter(page, router);
      await open(page);
      await expect(page).toHaveURL(`${appOrigin}/signin`);
      await signInWithPassword(page);
      await expectAppAt(page, '/private?id=7#a');

      await loginButton(page).click();
      await expect(page).toHaveURL(`${appOrigin}/signin`);
      expect(await askedPage(page)).toBeNull();
      await signInWithPassword(page);
      await expectAppAt(page, '/');
    });
  }
}

test('a disabled flow has no link and no screen', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page, { screens: { signIn: 'ours', signUp: 'disabled', forgotPassword: 'disabled' } });
  await page.goto('/notes');
  await expect(signInForm(page)).toBeVisible();
  await expect(page.getByRole('link')).toHaveCount(0);
  await page.goto('/signup');
  await expect(page).toHaveURL(`${appOrigin}/signin`);
  await expect(signInForm(page)).toBeVisible();
});

test('the step-up dialog opens over the app and keeps the page', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await signedIn(page);
  await page.route('**/api/protected', (route) =>
    route.fulfill({
      status: 403,
      json: { error: 'upgrade_required', acr_values: '2', available_factors: ['totp'], totp_digits: 6 },
    }),
  );
  await page.goto('/notes');
  await page.getByRole('button', { name: 'Load protected' }).click();
  await expect(page.getByTestId('upgrade-dialog')).toBeVisible();
  await expect(page).toHaveURL(`${appOrigin}/notes`);
});

test("the theme of the provider wins over the admin panel's, in the sign-in and in the app", async ({ page }) => {
  await mockGateServer(page);
  await oweSecondFactor(page);
  await useGateApp(page, { theme: { colors: { primary: '#5b21b6' }, radius: '12px' } });
  await page.goto('/notes');
  await expect(signInForm(page)).toBeVisible();
  await fillCredentials(page);
  await expect(signInForm(page)).toHaveCSS('background-color', 'rgb(91, 33, 182)');
  await expect(signInForm(page)).toHaveCSS('border-radius', '12px');
  await expect(page.getByLabel('Email', { exact: true })).toHaveCSS('border-radius', '12px');

  await signInForm(page).click();
  await expect(page.locator('.passflow-form-container')).toHaveCSS('border-radius', '12px');
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
  await expect(app(page)).toHaveCSS('border-top-color', 'rgb(91, 33, 182)');
  await expect(app(page)).toHaveCSS('border-radius', '12px');
});
