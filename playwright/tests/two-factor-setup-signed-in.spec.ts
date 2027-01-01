import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, corsHeaders, screen } from './enrollment-contract.helpers';
import { jwt } from './email-verification.helpers';
import { enterSetupCode, ok, recoveryCodes, type Reply, setupData } from './enrollment-runtime.helpers';

// An app's own page with no PassflowFlow: a signed-in user and the one drop-in two-factor setup.
const accountUrl = appOrigin + '/account';
const paths = {
  status: '/user/2fa/status',
  methods: '/v2/user/2fa/methods',
  begin: '/user/2fa/setup/begin',
  confirm: '/user/2fa/setup/confirm',
  codeStart: '/v2/user/2fa/setup/start',
  codeComplete: '/v2/user/2fa/setup/complete',
};
/** The reads the page makes on load. */
const reads: string[] = [paths.status, paths.methods];
const enrolledCopy = 'Two-factor authentication is on for your account.';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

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

/** One answer for every call, or one per call by its index. */
type Replies = Partial<Record<keyof typeof paths, Reply | ((index: number) => Reply)>>;

const userApi = async (page: Page, replies: Replies) => {
  const calls: string[] = [];
  await page.route('**/user/2fa/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
      });
      return;
    }
    const path = new URL(request.url()).pathname;
    calls.push(path);
    const key = (Object.keys(paths) as (keyof typeof paths)[]).find((name) => paths[name] === path);
    const answer = key ? replies[key] : undefined;
    const reply = typeof answer === 'function' ? answer(calls.filter((called) => called === path).length - 1) : answer;
    await route.fulfill({
      status: reply?.status ?? (reply ? 200 : 501),
      headers: corsHeaders,
      json: reply?.json ?? { error: { id: 'error.not.implemented', message: 'Not mocked', status: 501 } },
    });
  });
  return calls;
};

const notEnrolled = ok({ enabled: false, policy: 'optional', recovery_codes_remaining: 0 });
const enrolled = ok({ enabled: true, policy: 'optional', recovery_codes_remaining: 8 });

test('a user already enrolled sees the enrolled state, not Get Started', async ({ page }) => {
  await signedIn(page);
  const calls = await userApi(page, { status: enrolled });
  await page.goto(accountUrl);
  await expect(screen(page, 'setup-enrolled')).toBeVisible();
  await expect(page.getByText(enrolledCopy, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toHaveCount(0);
  expect(calls.filter((path) => !reads.includes(path))).toEqual([]);
});

test('a user not enrolled gets Get Started', async ({ page }) => {
  await signedIn(page);
  await userApi(page, { status: notEnrolled });
  await page.goto(accountUrl);
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
  await expect(screen(page, 'setup-enrolled')).toHaveCount(0);
});

test('a status that cannot be read falls back to Get Started', async ({ page }) => {
  await signedIn(page);
  await userApi(page, { status: { status: 500, json: { error: { id: 'error.unexpected', message: 'boom', status: 500 } } } });
  await page.goto(accountUrl);
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
});

test('enrolment under the optional policy runs start, QR, code and recovery codes, then shows the enrolled state', async ({
  page,
}) => {
  await signedIn(page);
  const calls = await userApi(page, {
    status: notEnrolled,
    begin: ok(setupData()),
    confirm: ok({ success: true, enabled: true, recovery_codes: recoveryCodes }),
  });
  await page.goto(accountUrl);
  await page.getByRole('button', { name: 'Get Started', exact: true }).click();
  await expect(page.getByRole('img', { name: '2FA QR Code', exact: true })).toBeVisible();
  await enterSetupCode(page);
  await expect(screen(page, 'recovery-codes').getByRole('listitem')).toHaveText(recoveryCodes);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(screen(page, 'setup-enrolled')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toHaveCount(0);
  expect(calls.filter((path) => !reads.includes(path))).toEqual([paths.begin, paths.confirm]);
});

test('a step-up that ends in its dialog leaves the set-up as it was, and it can be pressed again', async ({ page }) => {
  await signedIn(page);
  const challenge = (body: Record<string, unknown>) => ({ status: 403, json: { error: 'upgrade_required', ...body } });
  const replies: Reply[] = [
    // Nothing on the account can answer: the dialog says so.
    challenge({ acr_values: '3', available_factors: [], sign_in_required: false }),
    // The person closes the dialog.
    challenge({ acr_values: '2', available_factors: ['totp'], totp_digits: 6 }),
    // With no refresh token, the login just made was not enough.
    challenge({ max_age: 600, available_factors: ['passkey'], sign_in_required: false }),
    { status: 500, json: { error: { id: 'error.unexpected', message: 'boom', status: 500 } } },
    ok(setupData()),
  ];
  await userApi(page, { status: notEnrolled, begin: (index) => replies[index] as Reply });
  await page.goto(accountUrl);
  const dialog = page.getByTestId('upgrade-dialog');
  const getStarted = page.getByRole('button', { name: 'Get Started', exact: true });
  const alerts = page.getByRole('alert');

  await getStarted.click();
  await expect(dialog.getByText("Extra security isn't set up", { exact: true })).toBeVisible();
  await expect(page.getByText(/was cancelled|Upgrade auth/i)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(alerts).toHaveCount(0);

  await getStarted.click();
  await dialog.getByTestId('upgrade-dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(getStarted).toBeEnabled();
  await expect(alerts).toHaveCount(0);

  await page.addInitScript(
    (access) => {
      window.localStorage.setItem('access', access);
      window.localStorage.removeItem('refresh');
    },
    jwt({ type: 'access', aud: ['test_app_id'], email: 'user@example.com', acr: '1', iat: Math.floor(Date.now() / 1000) }),
  );
  await page.reload();
  await getStarted.click();
  await expect(
    dialog.getByText('Your last login is not enough for this. Log in with your passkey.', { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Sign in again', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(getStarted).toBeEnabled();
  await expect(alerts).toHaveCount(0);

  // A failure of the set-up itself still shows.
  await getStarted.click();
  await expect(alerts).toBeVisible();

  await getStarted.click();
  await expect(page.getByRole('img', { name: '2FA QR Code', exact: true })).toBeVisible();
});

test('an app with recovery codes off goes from the code straight to the enrolled state', async ({ page }) => {
  await signedIn(page);
  await userApi(page, {
    status: notEnrolled,
    begin: ok(setupData()),
    confirm: ok({ success: true, enabled: true, recovery_codes: [] }),
  });
  await page.goto(accountUrl);
  await page.getByRole('button', { name: 'Get Started', exact: true }).click();
  await enterSetupCode(page);
  await expect(screen(page, 'setup-enrolled')).toBeVisible();
  await expect(screen(page, 'recovery-codes')).toHaveCount(0);
});

// A user whose second factor is an emailed or texted code, with no authenticator app.
const codeUser = (method: 'email_otp' | 'sms_otp', hint: string) =>
  ok({ registered_methods: [{ method, code_sent_to_hint: hint, recommended: true, requires_prepare: true }] });

const postBodies = (page: Page, path: string) => {
  const bodies: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === path) bodies.push(request.postDataJSON());
  });
  return bodies;
};

const getStarted = (page: Page) => screen(page, 'setup-start').getByRole('button', { name: 'Get Started', exact: true });
const getRecoveryCodes = (page: Page) =>
  screen(page, 'setup-start').getByRole('button', { name: 'Get recovery codes', exact: true });

test('a code user still sets up an authenticator app, with recovery codes beside it', async ({ page }) => {
  await signedIn(page);
  const calls = await userApi(page, {
    status: enrolled,
    methods: codeUser('email_otp', 'u***@example.com'),
    begin: ok(setupData()),
    confirm: ok({ success: true, enabled: true, recovery_codes: recoveryCodes }),
  });
  await page.goto(accountUrl);

  await expect(screen(page, 'setup-start').getByRole('button')).toHaveText(['Get Started', 'Get recovery codes']);
  await expect(screen(page, 'setup-enrolled')).toHaveCount(0);
  await getStarted(page).click();
  await expect(page.getByRole('img', { name: '2FA QR Code', exact: true })).toBeVisible();
  await enterSetupCode(page);
  await expect(screen(page, 'recovery-codes').getByRole('listitem')).toHaveText(recoveryCodes);
  expect(calls.filter((path) => !reads.includes(path))).toEqual([paths.begin, paths.confirm]);
});

test('a code user gets recovery codes by a code sent to the address', async ({ page }) => {
  await signedIn(page);
  const calls = await userApi(page, {
    status: enrolled,
    methods: codeUser('email_otp', 'u***@example.com'),
    codeStart: ok({ setup_id: 'setup-1', method: 'recovery_codes', code_sent_to: 'u***@example.com' }),
    codeComplete: ok({ confirmed: true, recovery_codes: recoveryCodes }),
  });
  const started = postBodies(page, paths.codeStart);
  const completed = postBodies(page, paths.codeComplete);
  await page.goto(accountUrl);
  await getRecoveryCodes(page).click();

  const entry = screen(page, 'recovery-by-code');
  await expect(entry.getByText('We sent a code to u***@example.com.', { exact: true })).toBeVisible();
  await expect(entry.getByRole('button', { name: 'Send a new code' })).toHaveAttribute('aria-disabled', 'true');
  await entry.getByRole('textbox', { name: 'Verification code' }).fill('123456');

  await expect(screen(page, 'recovery-codes').getByRole('listitem')).toHaveText(recoveryCodes);
  await expect(page.getByText("Use one if you can't get a code by email.", { exact: false })).toBeVisible();
  await expect(page.getByText(/authenticator/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(getStarted(page)).toBeEnabled();

  expect(started).toMatchObject([{ via: 'email_otp' }]);
  expect(completed).toMatchObject([{ setup_id: 'setup-1', code: '123456' }]);
  expect(calls.filter((path) => !reads.includes(path))).toEqual([paths.codeStart, paths.codeComplete]);
});

const codeStarted = (setupId: string, codeDigits: unknown) =>
  ok({ setup_id: setupId, method: 'recovery_codes', code_sent_to: 'u***@example.com', code_digits: codeDigits });
const recoveryBoxes = (page: Page) => screen(page, 'recovery-by-code').locator('.passflow-field-otp-slots .passflow-field-otp');

test('the code for recovery codes has the length the server says, also after a resend', async ({ page }) => {
  await page.clock.install();
  await signedIn(page);
  await userApi(page, {
    status: enrolled,
    methods: codeUser('email_otp', 'u***@example.com'),
    codeStart: (index) => (index === 0 ? codeStarted('setup-1', 8) : codeStarted('setup-2', 4)),
    codeComplete: ok({ confirmed: true, recovery_codes: recoveryCodes }),
  });
  const completed = postBodies(page, paths.codeComplete);
  await page.goto(accountUrl);
  await getRecoveryCodes(page).click();

  const entry = screen(page, 'recovery-by-code');
  const code = entry.getByRole('textbox', { name: 'Verification code' });
  const confirm = entry.getByRole('button', { name: 'Confirm', exact: true });
  await expect(recoveryBoxes(page)).toHaveCount(8);
  await code.pressSequentially('1234567');
  await expect(code).toHaveValue('1234567');
  await expect(confirm).toBeDisabled();
  expect(completed).toEqual([]);

  await page.clock.runFor(31_000);
  await entry.getByRole('button', { name: 'Send a new code' }).click();
  await expect(recoveryBoxes(page)).toHaveCount(4);
  await expect(code).toHaveValue('');
  await code.pressSequentially('6543');
  await expect(screen(page, 'recovery-codes').getByRole('listitem')).toHaveText(recoveryCodes);
  expect(completed).toMatchObject([{ setup_id: 'setup-2', code: '6543' }]);
});

test('a code for recovery codes with a length outside 4 to 8 counts as six digits', async ({ page }) => {
  await signedIn(page);
  await userApi(page, {
    status: enrolled,
    methods: codeUser('email_otp', 'u***@example.com'),
    codeStart: codeStarted('setup-1', 3),
  });
  await page.goto(accountUrl);
  await getRecoveryCodes(page).click();
  await expect(recoveryBoxes(page)).toHaveCount(6);
});

test('a code user without a stronger factor is told to sign in with one, and Back keeps authenticator setup', async ({
  page,
}) => {
  await signedIn(page);
  await userApi(page, {
    status: enrolled,
    methods: codeUser('email_otp', 'u***@example.com'),
    codeStart: {
      status: 403,
      json: { error: { id: 'error.2fa.recovery_codes.step_up_required', message: 'Step up', status: 403 } },
    },
  });
  await page.goto(accountUrl);
  await getRecoveryCodes(page).click();

  const stepUp = screen(page, 'recovery-by-code-step-up');
  await expect(stepUp).toContainText('Sign in again with a stronger factor first.');
  await expect(stepUp).toContainText('an authenticator app, a passkey or a texted code');
  await expect(stepUp).toContainText('set up an authenticator app here first');
  await stepUp.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(getStarted(page)).toBeEnabled();
});

test('a code user whose text quota is spent is told so and can try later', async ({ page }) => {
  await signedIn(page);
  await userApi(page, {
    status: enrolled,
    methods: codeUser('sms_otp', '***-***-1234'),
    codeStart: {
      status: 429,
      json: { error: { id: 'error.2fa.sms.quota.exceeded', message: 'Too many text messages', status: 429 } },
    },
  });
  await page.goto(accountUrl);
  await getRecoveryCodes(page).click();
  const alert = screen(page, 'setup-start').getByRole('alert');
  await expect(alert).toHaveText("You've reached this month's limit of text messages. Try again next month.");
  await expect(alert).not.toContainText(/sign in/i);
  await expect(getRecoveryCodes(page)).toBeEnabled();
  await expect(getStarted(page)).toBeEnabled();
});

test('a user with an authenticator app keeps the enrolled state even with a verified address', async ({ page }) => {
  await signedIn(page);
  await userApi(page, {
    status: enrolled,
    methods: ok({ registered_methods: [{ method: 'totp' }, { method: 'email_otp', code_sent_to_hint: 'u***@example.com' }] }),
  });
  await page.goto(accountUrl);
  await expect(screen(page, 'setup-enrolled')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get recovery codes', exact: true })).toHaveCount(0);
});

test.describe('a code user whose text quota refuses a new code in the code step', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test('gets no resend, and an expired code then only says it no longer works', async ({ page }) => {
    await signedIn(page);
    const quota = { status: 429, json: { error: { id: 'error.2fa.sms.quota.exceeded', message: 'Quota', status: 429 } } };
    const calls = await userApi(page, {
      status: enrolled,
      methods: codeUser('sms_otp', '***-***-1234'),
      codeStart: (index) =>
        index === 0 ? ok({ setup_id: 'setup-1', method: 'recovery_codes', code_sent_to: '***-***-1234' }) : quota,
      codeComplete: { status: 401, json: { error: { id: 'error.otp.expired', message: 'Expired', status: 401 } } },
    });
    await page.goto(accountUrl);
    await getRecoveryCodes(page).click();

    const entry = screen(page, 'recovery-by-code');
    const resend = entry.getByRole('button', { name: 'Send a new code' });
    await expect(resend).toBeVisible();
    await page.clock.runFor(31_000);
    await resend.click();
    await expect(entry.getByRole('alert')).toHaveText("You've reached this month's limit of text messages. Try again next month.");
    await expect(resend).toHaveCount(0);

    await entry.getByRole('textbox', { name: 'Verification code' }).fill('123456');
    await expect(entry.getByRole('alert')).toHaveText('This code no longer works.');
    await expect(resend).toHaveCount(0);
    await expect(entry.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
    expect(calls.filter((path) => path === paths.codeStart)).toHaveLength(2);
  });
});
