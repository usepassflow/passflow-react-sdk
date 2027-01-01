import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, codeInput, codeStep, jwt, password, successUrl } from './email-verification.helpers';
import {
  factorPaths,
  failState,
  installEnrollmentBoundary,
  onState,
  screen,
  signInToFactor,
} from './enrollment-contract.helpers';
import {
  address,
  app,
  checkPath,
  exchangePath,
  expectForm,
  factor,
  invite,
  joinPath,
  mockHosted,
  mount,
  own,
  submit,
  urlError,
  urlErrorText,
} from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { expiresAt, MATCH_CODE, setupPasswordless } from './passwordless-approval.helpers';
import { mockHostedParent, parent } from './two-factor-parent.helpers';

type Query = Record<string, string>;
const residual = {
  code: 'old-code',
  error_description: 'Failed at provider',
  error_uri: 'https://id.example.test/help',
  message: 'An old diagnostic',
};
const errors = { ...residual, ...urlError };
const attempt = {
  challenge_id: 'old-challenge',
  expires_at: expiresAt,
  match_code: MATCH_CODE,
  otp: '135790',
  flow: 'signin',
  token: 'old-token',
  redirect_url: successUrl,
};
const identity = { reason: 'expired', email: 'prior@example.com', phone: '+447700900123', username: 'prior_user' };
const context = { state: 'opaque +/= value', keep: 'a&b', prompt: 'select_account' };
const parentContext = { ...context, parent_challenge_id: parent };
const back = (page: Page) => page.getByRole('button', { name: 'Go back', exact: true });
const web = (path: string, query: Query) => appOrigin + '/web' + path + '?' + new URLSearchParams(query);

function expectQuery(url: URL, keep: Query, drop: Query) {
  for (const [key, value] of Object.entries(keep)) expect(url.searchParams.getAll(key), key).toEqual([value]);
  for (const key of Object.keys(drop)) expect(url.searchParams.has(key), key).toBe(false);
}

async function expectSignIn(page: Page, prefix: string, keep: Query, drop: Query) {
  await expect(page).toHaveURL((url) => url.origin === appOrigin && url.pathname === prefix + '/signin');
  await expectForm(page);
  await expect(back(page)).toHaveCount(0);
  await waitForRequestsSoFar(page);
  expectQuery(new URL(page.url()), keep, drop);
}

// Exercise leftovers on the pending step, not a fresh /signin callback. A document
// reload would discard the pending factor, so return to the step via browser history.
async function withParentLeftovers(page: Page) {
  const step = new URL(page.url());
  for (const [name, value] of Object.entries(attempt)) {
    if (!step.searchParams.has(name)) step.searchParams.set(name, value);
  }
  for (const [name, value] of Object.entries(residual)) step.searchParams.set(name, value);
  await page.evaluate((url) => {
    const current = location.href;
    history.replaceState(history.state, '', url);
    history.pushState(history.state, '', current);
  }, step.href);
  await page.goBack();
  await expect(page).toHaveURL(step.href);
  expectQuery(new URL(page.url()), { ...residual, parent_challenge_id: parent }, { error: '' });
}

// Observe browser traffic across document changes as well as same-document links.
function observe(page: Page) {
  const posts: string[] = [];
  const navigations: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST') posts.push(new URL(req.url()).pathname);
    if (req.isNavigationRequest()) navigations.push(req.url());
  });
  return {
    noSubmissions() {
      for (const path of [
        exchangePath,
        '/oidc/token',
        '/auth/validate',
        '/auth/password/reset',
        '/auth/passwordless/complete',
        factorPaths.totp,
        checkPath,
        joinPath,
      ])
        expect(posts, path).not.toContain(path);
      expect(navigations.filter((url) => !url.startsWith(appOrigin + '/') || url.startsWith(successUrl))).toEqual([]);
    },
    posts,
  };
}

test('An error screen has no links, and Go back opens the form with the target, invitation and identity kept', async ({
  page,
}) => {
  await setupPasswordless(page, { pkce: false });
  const traffic = observe(page);
  const keep = { ...context, ...identity, redirectto: '/web/destination', invite_token: invite() };
  await page.goto(web('/signin', { ...keep, ...attempt, ...errors }));
  await expect(back(page)).toBeVisible();
  for (const name of ['Sign Up', 'Forgot Password?']) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
  }
  await back(page).click();
  await expectSignIn(page, '/web', keep, { ...errors, ...attempt });
  traffic.noSubmissions();
});

test('Go back drops an address of another site that carries its own error', async ({ page }) => {
  await setupPasswordless(page, { pkce: false });
  const traffic = observe(page);
  const keep = { appid: 'login-app', ...context };
  const bad = { redirectto: 'https://return.example.test/done?error=failed' };
  await page.route('https://return.example.test/**', (route) => route.abort());
  await page.goto(appOrigin + '/hosted/signin?' + new URLSearchParams({ ...keep, ...bad }));
  await back(page).click();
  await expectSignIn(page, '/hosted', keep, { ...bad, ...errors });
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(keep);
  traffic.noSubmissions();
});

for (const withParent of [false, true]) {
  test(`Go back from an error with an unreadable invitation ${withParent ? 'keeps the parent request' : 'asks for a new sign-in'}`, async ({
    page,
  }) => {
    await mockHosted(page, { account: 'previous-person' });
    if (withParent) await mockHostedParent(page);
    const traffic = observe(page);
    const bad = { invite_token: 'unreadable' };
    const keep = { ...(withParent ? parentContext : context), redirectto: own };
    await page.goto(address('/invitation', { ...keep, ...identity, ...attempt, ...bad, ...errors }));
    await expect(back(page)).toBeVisible();
    await back(page).click();
    if (withParent) await expectSignIn(page, mount, { ...keep, ...identity, prompt: 'login' }, { ...bad, ...errors, ...attempt });
    else await expectSignIn(page, mount, { ...keep, prompt: 'login' }, { ...bad, ...errors, ...attempt, ...identity });
    traffic.noSubmissions();
  });
}

for (const hosted of [true, false]) {
  const mode = hosted ? 'On the hosted page' : 'In an app';
  const prefix = hosted ? mount : '/web';
  const url = hosted ? address : web;
  // A top-level error on /web would present Go back, not links.
  const diagnostics = hosted ? errors : residual;

  for (const [label, path] of [
    ['Sign Up', '/signup'],
    ['Forgot Password?', '/forgot-password'],
  ] as const) {
    test(`${mode}, the ${label} link leaves only the redirect error behind`, async ({ page }) => {
      if (hosted) await mockHosted(page);
      else {
        await setupPasswordless(page, { pkce: false });
        await mockHostedParent(page);
      }
      const traffic = observe(page);
      const keep = {
        ...(hosted ? { ...context, invite_token: invite() } : parentContext),
        ...identity,
        ...attempt,
        redirectto: hosted ? own : '/web/destination',
      };
      await page.goto(url('/signin', { ...keep, ...diagnostics }));
      if (hosted) await expect(page.getByText(urlErrorText, { exact: true })).toBeVisible();
      const link = page.getByRole('link', { name: label, exact: true });
      await expect(link).toBeVisible();
      const href = await link.getAttribute('href');
      if (!href) throw Error('Expected a usable ' + label + ' link');
      expect(Object.fromEntries(new URL(href, page.url()).searchParams)).toEqual({
        ...keep,
        ...(hosted ? { appid: app } : {}),
        ...(path === '/forgot-password' ? { default_method: 'email_or_username' } : {}),
      });
      await link.click();
      await expect(page).toHaveURL((dest) => dest.origin === appOrigin && dest.pathname === prefix + path);
      if (path === '/signup') await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
      else await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeVisible();
      await waitForRequestsSoFar(page);
      expectQuery(new URL(page.url()), keep, errors);
      await expect(page.getByText(urlErrorText, { exact: true })).toHaveCount(0);
      traffic.noSubmissions();
      expect(traffic.posts).not.toContain('/auth/login');
    });
  }

  const steps = ['forgot password', 'password reset', 'second factor', 'magic link'] as const;
  const cases = [
    ...steps.map((step) => ({ step, withParent: false })),
    ...(hosted ? steps.slice(2).map((step) => ({ step, withParent: true })) : []),
  ];
  for (const { step, withParent } of cases) {
    const title = mode + (withParent ? ' under a parent' : '');
    test(`${title}, going back to sign-in from the ${step} step drops only that attempt`, async ({ page }) => {
      const traffic = observe(page);
      const keep = { ...(withParent ? parentContext : context), redirectto: hosted ? own : '/web/destination' };
      const source = withParent ? { ...keep, ...identity } : { ...keep, ...identity, ...attempt, ...diagnostics };
      if (hosted) await mockHosted(page);
      else await setupPasswordless(page, { pkce: false });
      if (withParent) await mockHostedParent(page);

      if (step === 'forgot password') {
        await page.goto(url('/forgot-password', { ...source, default_method: 'email_or_username' }));
        await expect(page.getByRole('button', { name: 'Send reset instructions' })).toBeVisible();
        await page.getByText('Sign In', { exact: true }).click();
      } else if (step === 'password reset') {
        await page.route('**/auth/password/change', (route) => route.fulfill({ json: codeStep('reset-code') }));
        await page.goto(url('/password/reset', { ...source, token: jwt({ type: 'password_reset' }) }));
        await page.getByLabel('New password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Save new password', exact: true }).click();
        await expect(codeInput(page)).toBeVisible();
        await page.getByRole('button', { name: 'Back to sign in' }).click();
        expect(traffic.posts.filter((path) => path === '/auth/password/change')).toHaveLength(1);
      } else if (step === 'second factor') {
        if (hosted) await page.route('**/auth/login', (route) => route.fulfill({ json: factor }));
        else await installEnrollmentBoundary(page);
        await onState(page, (route) => failState(route, 'error.not.implemented', 501));
        if (hosted) {
          await page.goto(address('/signin', source));
          await submit(page);
        } else {
          await signInToFactor(page, '?' + new URLSearchParams(source));
        }
        await expect(screen(page, 'unavailable')).toBeVisible();
        if (withParent) await withParentLeftovers(page);
        await page.getByRole('button', { name: /back to sign in/i }).click();
        expect(traffic.posts.filter((path) => path === '/auth/login')).toHaveLength(1);
      } else {
        await setupPasswordless(page, { pkce: true });
        await page.route('**/auth/passwordless/start', (route) =>
          route.fulfill({ json: { challenge_id: 'waiting', expires_at: expiresAt, match_code: MATCH_CODE } }),
        );
        await page.route('**/auth/passwordless/status', (route) => route.fulfill({ json: { status: 'denied' } }));
        await page.goto(url('/signin', source));
        await page.getByLabel('Email', { exact: true }).fill(identity.email);
        await page.getByRole('button', { name: 'Sign In with email link', exact: true }).click();
        await expect(page.getByText('This sign-in was denied. Start again.', { exact: true })).toBeVisible();
        if (withParent) await withParentLeftovers(page);
        await page.getByRole('button', { name: 'Start again', exact: true }).click();
        expect(traffic.posts).toContain('/auth/passwordless/status');
      }

      const judgesSession = hosted && !withParent;
      const removeIdentity = judgesSession || step === 'forgot password' || step === 'password reset';
      await expectSignIn(
        page,
        prefix,
        {
          ...keep,
          // After a reset the form always shows, whatever the address asked for before.
          ...(judgesSession || step === 'password reset' ? { prompt: 'login' } : {}),
          ...(removeIdentity ? {} : identity),
        },
        { ...errors, ...attempt, ...(removeIdentity ? identity : {}) },
      );
      traffic.noSubmissions();
    });
  }
}

for (const source of ['signup', 'invitation'] as const) {
  test(`Going to sign-in from ${source} keeps the invitation and the rest of the address`, async ({ page }) => {
    await setupPasswordless(page, { pkce: false });
    if (source === 'invitation') {
      await page.addInitScript(
        ({ access, id }) => {
          localStorage.setItem('access', access);
          localStorage.setItem('id_token', id);
        },
        {
          access: jwt({ type: 'access', aud: ['test_app_id'], scopes: ['openid', 'email'] }),
          id: jwt({ type: 'id_token', aud: ['test_app_id'], email: identity.email }),
        },
      );
    }
    const traffic = observe(page);
    const keep = { ...context, ...identity, ...attempt, invite_token: invite() };
    await page.goto(web('/' + source, { ...keep, ...residual }));
    if (source === 'invitation') await page.getByRole('button', { name: 'Switch account' }).click();
    else await page.getByRole('link', { name: 'Sign In', exact: true }).click();
    await expectSignIn(page, '/web', keep, errors);
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(keep);
    traffic.noSubmissions();
    expect(traffic.posts).not.toContain('/auth/login');
  });
}

// The setup during a pending sign-in: one Back away, without reloading the document that holds the pending factor.
async function openPendingSetup(page: Page, query: Query) {
  await installEnrollmentBoundary(page);
  await signInToFactor(page);
  await page.evaluate((url) => {
    const current = location.href;
    history.replaceState(null, '', url);
    history.pushState(null, '', current);
  }, web('/two-factor-setup', query));
  await page.goBack();
  await expect(screen(page, 'setup-start')).toBeVisible();
}

test('Cancel in the second-factor setup keeps the query and the identity', async ({ page }) => {
  const keep = { ...context, ...identity, redirectto: '/web/destination' };
  await openPendingSetup(page, { ...keep, ...attempt, ...residual });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expectSignIn(page, '/web', keep, { ...errors, ...attempt });
});

test('Cancel in the second-factor setup with nothing to keep leaves a bare address', async ({ page }) => {
  await openPendingSetup(page, attempt);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expectSignIn(page, '/web', {}, attempt);
  expect(page.url()).toBe(appOrigin + '/web/signin');
});

test('The second-factor setup with no sign-in pending goes to sign-in with the query', async ({ page }) => {
  await setupPasswordless(page, { pkce: false });
  const keep = { ...context, ...identity };
  await page.goto(web('/two-factor-setup', { ...keep, ...attempt, ...residual }));
  await expectSignIn(page, '/web', keep, { ...errors, ...attempt });
});

test('The address on the code screen goes to sign-in with the query and without the identity', async ({ page }) => {
  await setupPasswordless(page, { pkce: false });
  const keep = { ...context, invite_token: invite() };
  const pending = { ...attempt, ...residual, type: 'passwordless', challenge_type: 'otp' };
  await page.goto(web('/verify-challenge-otp', { ...keep, ...identity, ...pending }));
  await page.getByRole('button', { name: identity.email }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/web/signin');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('');
  expectQuery(new URL(page.url()), keep, { ...identity, ...attempt, ...errors });
});
