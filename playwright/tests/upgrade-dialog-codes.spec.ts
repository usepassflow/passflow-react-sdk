import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { jwt } from './email-verification.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { appOrigin, setupPasswordless } from './passwordless-approval.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const appId = 'step-up-app';
const email = 'j***@e***.com';
const phone = '+1 *** *** 0199';
const digits = '613907';
const partial = digits.slice(0, -1);
const wrongCode = 'Wrong code. Try again.';
const destinations = { email_otp: email, sms_otp: phone };
const factorLabels = { email_otp: 'Email code', sms_otp: 'Text message code', totp: 'Authenticator app' };
type Factor = keyof typeof factorLabels;
type StartBody = { method: keyof typeof destinations; resend?: boolean };
type Reply = { status: number; json: unknown };

const startReply = (method: StartBody['method'], challengeId = `${method}-first`, codeDigits?: number): Reply => ({
  status: 200,
  json: {
    method,
    challenge_id: challengeId,
    expires_at: '2099-11-04T17:12:00Z',
    code_sent_to: destinations[method],
    code_digits: codeDigits,
  },
});

const dialog = (page: Page) => page.getByTestId('upgrade-dialog');
const code = (page: Page) => dialog(page).getByTestId('upgrade-dialog-code');
const note = (page: Page) => dialog(page).getByTestId('upgrade-dialog-code-note');
const resend = (page: Page) => dialog(page).getByTestId('upgrade-dialog-resend');
const boxes = (page: Page) => dialog(page).locator('.passflow-field-otp');
const verify = (page: Page) => dialog(page).getByRole('button', { name: 'Verify', exact: true });

async function openStepUp(
  page: Page,
  factors: Factor[],
  options: { start?: (body: StartBody) => Reply | Promise<Reply>; commit?: Reply } = {},
) {
  await setupPasswordless(page, { pkce: false });
  await page.addInitScript(
    ({ access, refresh }) => {
      localStorage.setItem('access', access);
      localStorage.setItem('refresh', refresh);
    },
    {
      access: jwt({ type: 'access', aud: [appId], scopes: ['openid'] }),
      refresh: jwt({ type: 'refresh', aud: [appId] }),
    },
  );
  let challenged = false;
  await page.route('**/api/protected', (route) => {
    if (challenged) return route.fulfill({ status: 200, json: {} });
    challenged = true;
    return route.fulfill({
      status: 403,
      // Six authenticator digits, so the authenticator code is typed into boxes.
      json: { error: 'upgrade_required', acr_values: '2', available_factors: factors, totp_digits: 6 },
    });
  });
  const starts: StartBody[] = [];
  await page.route('**/auth/upgrade/start', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as StartBody;
    starts.push(body);
    await route.fulfill(await (options.start?.(body) ?? startReply(body.method)));
  });
  const commits: unknown[] = [];
  await page.route('**/auth/refresh', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as { upgrade?: unknown };
    if (!body.upgrade) return route.fallback();
    commits.push(body.upgrade);
    await route.fulfill(
      options.commit ?? {
        status: 200,
        json: {
          access_token: jwt({ type: 'access', aud: [appId], acr: '2' }),
          refresh_token: jwt({ type: 'refresh', aud: [appId] }),
        },
      },
    );
  });
  await page.goto(`${appOrigin}/step-up`);
  await page.getByRole('button', { name: 'Load protected', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  return { starts, commits };
}

async function factorRow(page: Page, factor: Factor) {
  const row = dialog(page).getByRole('button', { name: new RegExp(`^${factorLabels[factor]}\\b`) });
  if (!(await row.isVisible())) await dialog(page).getByTestId('upgrade-dialog-alternatives').click();
  await expect(row).toBeVisible();
  return row;
}

async function pick(page: Page, factor: Factor) {
  await (await factorRow(page, factor)).click();
}

// REQ-1, REQ-4
for (const method of ['email_otp', 'sms_otp'] as const) {
  test(`starts ${method} exactly once on open without any code input`, async ({ page }) => {
    const { starts } = await openStepUp(page, [method, 'totp']);

    await expect(note(page)).toHaveText(`Code sent to ${destinations[method]}`);
    await expect(code(page)).toHaveValue('');
    expect(starts.map((body) => body.method)).toEqual([method]);
    expect(starts[0]?.resend).not.toBe(true);
    // StrictMode runs the opening twice; a second start would have been sent by now.
    await waitForRequestsSoFar(page);
    expect(starts).toHaveLength(1);
  });
}

// REQ-1, REQ-5
test('an authenticator-first prompt does not start delivery on open', async ({ page }) => {
  const { starts } = await openStepUp(page, ['totp', 'email_otp']);

  await expect(code(page)).toBeVisible();
  await expect(resend(page)).toHaveCount(0);
  await expect(note(page)).toBeEmpty();
  await waitForRequestsSoFar(page);
  expect(starts).toEqual([]);
});

// REQ-2, REQ-4, REQ-5
test('picking email then text sends exactly one code for each choice', async ({ page }) => {
  const { starts } = await openStepUp(page, ['totp', 'email_otp', 'sms_otp']);

  await pick(page, 'email_otp');
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  expect(starts.map((body) => body.method)).toEqual(['email_otp']);
  await pick(page, 'sms_otp');
  await expect(note(page)).toHaveText(`Code sent to ${phone}`);
  await expect(resend(page)).toHaveText('Send a new code');
  expect(starts.map((body) => body.method)).toEqual(['email_otp', 'sms_otp']);
});

// REQ-4, REQ-6
for (const newId of [true, false]) {
  test(`resend keeps the typed code while waiting, then ${newId ? 'empties the boxes for the new code' : 'keeps the live code'}`, async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { starts } = await openStepUp(page, ['email_otp', 'totp'], {
      start: async ({ method, resend: isResend }) => {
        if (!isResend) return startReply(method);
        await hold;
        return startReply(method, newId ? `${method}-second` : `${method}-first`);
      },
    });
    await expect(note(page)).toHaveText(`Code sent to ${email}`);
    await code(page).fill(partial);
    try {
      await resend(page).click();
      await expect
        .poll(() => starts)
        .toEqual([
          expect.objectContaining({ method: 'email_otp' }),
          expect.objectContaining({ method: 'email_otp', resend: true }),
        ]);
      await expect(resend(page)).toHaveText('Sending…');
      await expect(resend(page)).toHaveAttribute('aria-disabled', 'true');
      await expect(note(page)).toHaveText(`Code sent to ${email}`);
      await expect(verify(page)).toBeDisabled();
      await expect(code(page)).toHaveValue(partial);
    } finally {
      release();
    }
    await expect(note(page)).toHaveText(newId ? `New code sent to ${email}` : 'Your code is still on its way');
    await expect(resend(page)).toHaveText('Send a new code');
    await expect(code(page)).toHaveValue(newId ? '' : partial);
    await expect(code(page)).toBeFocused();
  });
}

test('after a wrong code the note no longer calls the resent code new', async ({ page }) => {
  await openStepUp(page, ['email_otp', 'totp'], {
    start: ({ method, resend: isResend }) => startReply(method, isResend ? `${method}-second` : `${method}-first`),
    commit: wrongAnswer,
  });
  await resend(page).click();
  await expect(note(page)).toHaveText(`New code sent to ${email}`);
  await code(page).fill(digits);

  await expect(dialog(page).getByText(wrongCode, { exact: true })).toBeVisible();
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  await expect(code(page)).toHaveAttribute('aria-invalid', 'true');
});

test('the last digit submits the code once, without Verify', async ({ page }) => {
  const { commits } = await openStepUp(page, ['email_otp', 'totp'], { commit: wrongAnswer });
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  await code(page).pressSequentially(digits);

  await expect(dialog(page).getByText(wrongCode, { exact: true })).toBeVisible();
  await waitForRequestsSoFar(page);
  expect(commits).toEqual([
    expect.objectContaining({ type: 'email_otp', assertion: { challenge_id: 'email_otp-first', code: digits } }),
  ]);
});

test('a wrong code empties the boxes and gives the field its focus back', async ({ page }) => {
  await openStepUp(page, ['email_otp', 'totp'], { commit: wrongAnswer });
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  await code(page).fill(digits);

  await expect(dialog(page).getByText(wrongCode, { exact: true })).toBeVisible();
  await expect(code(page)).toHaveValue('');
  await expect(code(page)).toBeFocused();
  await expect(verify(page)).toBeDisabled();
});

for (const [method, length] of [
  ['email_otp', 8],
  ['sms_otp', 4],
] as const) {
  test(`a ${method} code of ${length} digits gets ${length} boxes, submits on its last digit and keeps them after a wrong code`, async ({
    page,
  }) => {
    const { commits } = await openStepUp(page, [method, 'totp'], {
      start: () => startReply(method, undefined, length),
      commit: wrongAnswer,
    });
    await expect(boxes(page)).toHaveCount(length);
    const typed = '12345678'.slice(0, length);
    await code(page).pressSequentially(typed.slice(0, -1));
    await expect(code(page)).toHaveValue(typed.slice(0, -1));
    await expect(verify(page)).toBeDisabled();
    expect(commits).toEqual([]);

    await code(page).pressSequentially(typed.slice(-1));
    await expect(dialog(page).getByText(wrongCode, { exact: true })).toBeVisible();
    expect(commits).toEqual([
      expect.objectContaining({ type: method, assertion: { challenge_id: `${method}-first`, code: typed } }),
    ]);
    await expect(boxes(page)).toHaveCount(length);
    // The authenticator code keeps its own length.
    await pick(page, 'totp');
    await expect(boxes(page)).toHaveCount(6);
  });
}

test('a new code of another length changes the boxes and the last digit', async ({ page }) => {
  const { commits } = await openStepUp(page, ['email_otp', 'totp'], {
    start: ({ method, resend: isResend }) =>
      isResend ? startReply(method, `${method}-second`, 4) : startReply(method, undefined, 8),
  });
  await expect(boxes(page)).toHaveCount(8);
  await code(page).pressSequentially('1234');
  await resend(page).click();

  await expect(note(page)).toHaveText(`New code sent to ${email}`);
  await expect(boxes(page)).toHaveCount(4);
  await expect(code(page)).toHaveValue('');
  await code(page).pressSequentially('6543');
  await expect(dialog(page)).toHaveCount(0);
  expect(commits).toEqual([
    expect.objectContaining({ type: 'email_otp', assertion: { challenge_id: 'email_otp-second', code: '6543' } }),
  ]);
});

test('a resend the server refused keeps the length of the code already sent', async ({ page }) => {
  await openStepUp(page, ['email_otp', 'totp'], {
    start: ({ method, resend: isResend }) =>
      isResend
        ? { status: 429, json: { error: { id: 'error.rate.limited', message: 'Wait.' } } }
        : startReply(method, undefined, 8),
  });
  await expect(boxes(page)).toHaveCount(8);
  await resend(page).click();
  await expect(dialog(page).getByText('Wait.', { exact: true })).toBeVisible();
  await expect(boxes(page)).toHaveCount(8);
});

test('a code length outside 4 to 8 counts as six', async ({ page }) => {
  await openStepUp(page, ['email_otp', 'totp'], { start: ({ method }) => startReply(method, undefined, 9) });
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  await expect(boxes(page)).toHaveCount(6);
});

// REQ-7
test('a refused resend leaves the old code usable', async ({ page }) => {
  const refusal = 'Wait before asking for another code.';
  const { starts, commits } = await openStepUp(page, ['email_otp', 'totp'], {
    start: (body) =>
      body.resend ? { status: 429, json: { error: { id: 'error.rate.limited', message: refusal } } } : startReply(body.method),
  });
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  await code(page).fill(partial);
  await resend(page).click();

  await expect(dialog(page).getByText(refusal, { exact: true })).toBeVisible();
  await expect(code(page)).toHaveValue(partial);
  await expect(code(page)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(code(page)).toBeFocused();
  await page.keyboard.type(digits.slice(-1));
  await expect
    .poll(() => commits)
    .toEqual([expect.objectContaining({ type: 'email_otp', assertion: { challenge_id: 'email_otp-first', code: digits } })]);
  expect(starts).toHaveLength(2);
  expect(starts[1]).toMatchObject({ method: 'email_otp', resend: true });
});

const wrongAnswer = {
  status: 401,
  json: { error: { id: 'error.api.request.2fa_code.invalid', message: wrongCode } },
};

// REQ-2, REQ-3, REQ-4
test('a wrong SMS code reopens on SMS with its existing note and no new start', async ({ page }) => {
  const { starts, commits } = await openStepUp(page, ['totp', 'sms_otp'], { commit: wrongAnswer });
  await pick(page, 'sms_otp');
  await expect(note(page)).toHaveText(`Code sent to ${phone}`);
  await code(page).fill(digits);

  await expect(dialog(page).getByText(wrongCode, { exact: true })).toBeVisible();
  await expect(note(page)).toHaveText(`Code sent to ${phone}`);
  await expect(await factorRow(page, 'sms_otp')).toHaveAttribute('aria-pressed', 'true');
  expect(commits).toEqual([
    expect.objectContaining({ type: 'sms_otp', assertion: { challenge_id: 'sms_otp-first', code: digits } }),
  ]);
  await waitForRequestsSoFar(page);
  expect(starts.map((body) => body.method)).toEqual(['sms_otp']);
});

// REQ-2, REQ-3, REQ-5
test('a wrong authenticator code reopens on the authenticator and the email row still works', async ({ page }) => {
  const { commits } = await openStepUp(page, ['email_otp', 'totp'], { commit: wrongAnswer });
  await expect(note(page)).toHaveText(`Code sent to ${email}`);
  await pick(page, 'totp');
  await expect(resend(page)).toHaveCount(0);
  await expect(dialog(page).locator('.passflow-field-otp')).toHaveCount(6);
  await code(page).fill(digits);

  await expect(dialog(page).getByText(wrongCode, { exact: true })).toBeVisible();
  await expect(await factorRow(page, 'totp')).toHaveAttribute('aria-pressed', 'true');
  expect(commits).toEqual([expect.objectContaining({ type: 'totp', assertion: { code: digits } })]);
  await pick(page, 'email_otp');
  await expect(resend(page)).toHaveText('Send a new code');
  await expect(await factorRow(page, 'email_otp')).toHaveAttribute('aria-pressed', 'true');
});
