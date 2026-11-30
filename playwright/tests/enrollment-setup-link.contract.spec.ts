import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { corsHeaders, rateCopy, screen } from './enrollment-contract.helpers';
import { jwt } from './email-verification.helpers';
import {
  assertLinkRequests, linkBoundary, linkBeginPath, linkConfirmPath, linkSession, linkUrl,
  openLink, statusPath, storeExpiredSession, validationPath,
} from './enrollment-link-session.helpers';
import {
  begin, enterSetupCode, expectCodes, failure, ok, showCodes,
} from './enrollment-runtime.helpers';
import { waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

test('TEST-L0 REQ-14 link validation loading is visible and validates once under StrictMode', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const requests = await linkBoundary(page, { holdValidation: held });
  try {
    await page.goto(linkUrl);
    await expect(screen(page, 'link-loading')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toHaveCount(0);
    assertLinkRequests(requests, { phase: 'mount' });
    release();
    await expect(screen(page, 'setup-start')).toBeVisible();
    assertLinkRequests(requests, { phase: 'mount' });
  } finally { release(); }
});

test('TEST-L1 REQ-14 expired stored access plus refresh cannot trigger provider, user, settings or refresh requests', async ({ page }) => {
  await storeExpiredSession(page);
  const requests = await linkBoundary(page);
  await openLink(page);
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
  // Stop before Sign in: that user action legitimately leaves the restricted session.
  assertLinkRequests(requests, { phase: 'mount' });
});

test('TEST-L2 REQ-14 REQ-15 validation has no bearer, begin/confirm use only link session, codes survive confirm', async ({ page }) => {
  await storeExpiredSession(page);
  const requests = await linkBoundary(page);
  await openLink(page);
  await showCodes(page);
  await expectCodes(page);
  await expect(page.getByRole('button', { name: "I've Saved These Codes", exact: true })).toBeEnabled();
  await expect(screen(page, 'link-error')).toHaveCount(0);
  await expect(screen(page, 'setup-start')).toHaveCount(0);
  assertLinkRequests(requests, { phase: 'confirmed' });
  expect(requests.find((r) => r.path === validationPath)?.authorization).toBeUndefined();
  for (const path of [linkBeginPath, linkConfirmPath]) {
    expect(requests.find((r) => r.path === path)?.authorization).toBe('Bearer ' + linkSession);
  }
  expect(requests.find((r) => r.path === linkConfirmPath)?.body).toMatchObject({ code: '123456' });
});

// An app with recovery codes off answers the confirm with no codes: the link goes on to sign-in without a codes screen.
for (const [name, answer] of [
  ['an empty list', { enabled: true, recovery_codes: [] }],
  ['no field', { enabled: true }],
] as const) {
  test(`TEST-L7 a confirm with ${name} for recovery codes skips the codes screen and goes to sign-in`, async ({ page }) => {
    const requests = await linkBoundary(page, { confirm: ok(answer) });
    await openLink(page);
    await begin(page);
    await enterSetupCode(page);
    await expect(page).toHaveURL((url) => url.pathname === '/web/signin' && url.searchParams.get('appid') === 'link-app');
    await expect(screen(page, 'recovery-codes')).toHaveCount(0);
    // The sign-in page reads its own settings once it shows, so only the link's requests are counted.
    const linkPaths = [validationPath, linkBeginPath, linkConfirmPath];
    expect(requests.filter((r) => linkPaths.includes(r.path)).map((r) => r.path)).toEqual(linkPaths);
  });
}

for (const withParent of [false, true]) {
  test(`TEST-L3 REQ-16 ALREADY_USED says already used and signs in ${withParent ? 'retaining parent context' : 'from an emailed appid-only link'}`, async ({ page }) => {
    const requests = await linkBoundary(page, {
      validation: failure('error.2fa.setup.token.already_used', 400),
    });
    await page.goto(linkUrl + (withParent ? '&parent_challenge_id=link-parent&otp=discard&token=discard' : ''));
    await expect(screen(page, 'link-error')).toBeVisible();
    await expect(page.getByText('This link was already used. Sign in.', { exact: true })).toBeVisible();
    await expect(page.getByText(/contact.*administrator/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
    // Emailed links have only appid. A parent-context link also runs the provider
    // exchange; its contract here is URL retention, not the restricted request list.
    if (!withParent) assertLinkRequests(requests, { phase: 'mount' });
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL((url) =>
      url.pathname === '/web/signin' && url.searchParams.get('appid') === 'link-app' &&
      url.searchParams.get('parent_challenge_id') === (withParent ? 'link-parent' : null) &&
      !url.searchParams.has('otp') && !url.searchParams.has('token'));
  });
}

for (const scenario of [
  { name: 'EXPIRED_TOKEN', reply: failure('error.2fa.setup.token.expired', 400) },
  { name: 'REVOKED_TOKEN', reply: failure('error.2fa.setup.token.revoked', 400) },
  { name: 'INVALID_TOKEN', reply: ok({ valid: false }) },
  { name: 'RATE_LIMITED', reply: failure('error.2fa.setup.token.rate.limit.exceeded', 429) },
  { name: 'SERVER_ERROR', reply: failure('error.server', 500) },
]) {
  test(`TEST-L4 REQ-12 REQ-14 ${scenario.name} shows link error and its sign-in action; retry only for server error`, async ({ page }) => {
    const requests = await linkBoundary(page, { validation: scenario.reply });
    await page.goto(linkUrl);
    const error = screen(page, 'link-error');
    // Core retries GET 429 after 1s, 2s and 4s before showing the error.
    await expect(error).toBeVisible({ timeout: scenario.name === 'RATE_LIMITED' ? 15000 : 5000 });
    // Only rate limiting has decided wording here. The other error categories
    // require a visible error state and the specified actions, not invented copy.
    if (scenario.name === 'RATE_LIMITED') await expect(error).toContainText(rateCopy);
    const signInLabel = scenario.name === 'RATE_LIMITED' ? 'Sign in' : 'Back to sign in';
    await expect(page.getByRole('button', { name: signInLabel, exact: true })).toBeEnabled();
    if (scenario.name === 'SERVER_ERROR') await expect(page.getByRole('button', { name: /try again/i })).toBeEnabled();
    else await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
    // Core may retry a GET 429, but may not begin, confirm, refresh or request settings.
    const validations = requests.filter((r) => r.path === validationPath).length;
    if (scenario.name === 'RATE_LIMITED') expect(validations).toBeGreaterThanOrEqual(1);
    else expect(validations).toBe(1);
    assertLinkRequests(requests, { phase: 'mount', validations });
  });
}

test('TEST-L5 REQ-14 server-error Try Again explicitly validates again despite the mount guard', async ({ page }) => {
  const requests = await linkBoundary(page, { validation: failure('error.server', 500) });
  await page.goto(linkUrl);
  await expect(screen(page, 'link-error')).toBeVisible();
  await page.getByRole('button', { name: /try again/i }).click();
  await expect.poll(() => requests.filter((r) => r.path === validationPath).length).toBe(2);
  await expect(screen(page, 'link-error')).toBeVisible();
  await expect(page.getByRole('button', { name: /try again/i })).toBeEnabled();
  assertLinkRequests(requests, { phase: 'mount', validations: 2 });
});

// Exercise the host's persisted cookie delivery mode before any app code runs.
// GET /user/me is optional, but must never use the link bearer when it occurs.
for (const cookieStatus of [200, 401] as const) {
  test(`TEST-L6 REQ-14 persisted cookie mode permits GET user/me ${cookieStatus} only without Authorization`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('passflow_delivery_mode:test_app_id', 'cookie'));
    const requests = await linkBoundary(page, { cookieStatus });
    await openLink(page);
    assertLinkRequests(requests, { phase: 'mount', cookieException: true });
    await begin(page);
    await enterSetupCode(page);
    await expectCodes(page);
    await expect(screen(page, 'link-error')).toHaveCount(0);
    assertLinkRequests(requests, { phase: 'confirmed', cookieException: true });
  });
}

// A link an administrator sent to replace the authenticator: validation answers reset: true.
const replaceTitle = 'Set Up a New Authenticator';
const replaceSubtitle = 'Your administrator sent you this link to replace your authenticator app.';
const enrolledCopy = 'Two-factor authentication is on for your account.';
const linkAnswer = { session_token: linkSession, user_id: 'link-user', expires_in: 300, app_id: 'link-app' };
const resetValidated = ok({ ...linkAnswer, reset: true });

// A live session in this browser, as an app's own signed-in page holds it.
const signedIn = (page: Page) =>
  page.addInitScript(
    ([access, refresh, id]) => {
      window.localStorage.setItem('access', access);
      window.localStorage.setItem('refresh', refresh);
      window.localStorage.setItem('id_token', id);
    },
    [
      jwt({ type: 'access', aud: ['test_app_id'], email: 'user@example.com' }),
      jwt({ type: 'refresh' }),
      jwt({ type: 'id_token', email: 'user@example.com' }),
    ] as const,
  );

// The user behind a replacement link is enrolled: a status read would say so.
const statusSaysEnrolled = (page: Page) =>
  page.route('**' + statusPath, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    await route.fulfill({
      headers: corsHeaders, json: { enabled: true, policy: 'required', recovery_codes_remaining: 8 },
    });
  });

test('TEST-L8 a replacement link opens the new-authenticator start with no status read, signed out', async ({ page }) => {
  const requests = await linkBoundary(page, { validation: resetValidated });
  await statusSaysEnrolled(page);
  await page.goto(linkUrl);

  await expect(screen(page, 'setup-start')).toBeVisible();
  await expect(page.getByText(replaceTitle, { exact: true })).toBeVisible();
  await expect(page.getByText(replaceSubtitle, { exact: true })).toBeVisible();
  await expect(screen(page, 'setup-enrolled')).toHaveCount(0);
  await expect(page.getByText(enrolledCopy, { exact: true })).toHaveCount(0);
  assertLinkRequests(requests, { phase: 'mount' });

  await begin(page);
  await expect(page.getByRole('img', { name: '2FA QR Code', exact: true })).toBeVisible();
  expect(requests.filter((r) => r.path === statusPath)).toEqual([]);
  expect(requests.find((r) => r.path === linkBeginPath)?.authorization).toBe('Bearer ' + linkSession);
});

test('TEST-L9 control: a signed-in browser on a plain link reads the status and shows the enrolled screen', async ({ page }) => {
  await signedIn(page);
  const requests = await linkBoundary(page);
  await statusSaysEnrolled(page);
  await page.goto(linkUrl);

  await expect(screen(page, 'setup-enrolled')).toBeVisible();
  await expect(page.getByText(enrolledCopy, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toHaveCount(0);
  await expect(page.getByText(replaceTitle, { exact: true })).toHaveCount(0);
  expect(requests.filter((r) => r.path === statusPath).length).toBeGreaterThanOrEqual(1);
});

test('TEST-L10 a replacement link opens the new-authenticator start with no status read, in a signed-in browser', async ({ page }) => {
  await signedIn(page);
  const requests = await linkBoundary(page, { validation: resetValidated });
  await statusSaysEnrolled(page);
  await page.goto(linkUrl);

  await expect(screen(page, 'setup-start')).toBeVisible();
  await expect(page.getByText(replaceTitle, { exact: true })).toBeVisible();
  await expect(page.getByText(replaceSubtitle, { exact: true })).toBeVisible();
  await expect(screen(page, 'setup-enrolled')).toHaveCount(0);
  await expect(page.getByText(enrolledCopy, { exact: true })).toHaveCount(0);

  await begin(page);
  await expect(page.getByRole('img', { name: '2FA QR Code', exact: true })).toBeVisible();
  await enterSetupCode(page);
  await expectCodes(page);
  await expect(screen(page, 'setup-enrolled')).toHaveCount(0);
  expect(requests.filter((r) => r.path === statusPath)).toEqual([]);
  // The link session, not the stored one, sets up the new authenticator.
  for (const path of [linkBeginPath, linkConfirmPath]) {
    const sent = requests.filter((r) => r.path === path);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.authorization).toBe('Bearer ' + linkSession);
  }
});

test('TEST-L11 a plain link keeps the usual start copy', async ({ page }) => {
  await linkBoundary(page);
  await openLink(page);

  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
  await expect(page.getByText(replaceTitle, { exact: true })).toHaveCount(0);
  await expect(page.getByText(replaceSubtitle, { exact: true })).toHaveCount(0);
});

test('TEST-L12 the replace-start story shows the replacement copy and Get Started', async ({ page }) => {
  const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
  await page.goto(storybookUrl + '/iframe.html?id=components-loginscreen--two-factor-setup-start-replace&viewMode=story');
  await waitForStoryRendered(page);

  await expect(screen(page, 'setup-start')).toBeVisible();
  await expect(page.getByText(replaceTitle, { exact: true })).toBeVisible();
  await expect(page.getByText(replaceSubtitle, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
});
