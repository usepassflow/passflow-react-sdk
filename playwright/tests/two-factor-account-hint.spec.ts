import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { chooseRecoveryMethod, appOrigin, corsHeaders, factorChallenge, factorPaths, onFactorPost, screen } from './enrollment-contract.helpers';
import { land, ok, respond, runtime } from './enrollment-runtime.helpers';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const emailHint = 'Signing in as h***@example.com';
const recoverySubtitle = 'Enter one of your recovery codes, or a one-time code from your administrator';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const openStory = async (page: Page, id: string) => {
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story`);
  await waitForStoryRendered(page);
  await expect(page.locator('#storybook-root')).not.toBeEmpty();
};

const top = async (page: Page, text: string | RegExp) => {
  const box = await page.getByText(text, { exact: true }).boundingBox();
  expect(box).not.toBeNull();
  return box?.y ?? 0;
};

test.describe('account hint stories', () => {
  test('REQ-1 TotpAccountHint names the masked email above the code boxes', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-account--totp-account-hint');
    await expect(page.getByText(emailHint, { exact: true })).toBeVisible();
    const code = await page.getByRole('textbox', { name: 'Verification code' }).boundingBox();
    expect(await top(page, emailHint)).toBeLessThan(code?.y ?? 0);
  });

  test('the account is a line of the heading, and the trust switch sits above the card, which holds only the code', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-account--totp-account-hint');
    await expect(page.locator('.passflow-form-header').getByText(emailHint, { exact: true })).toBeVisible();
    const card = page.locator('.passflow-form-container');
    await expect(card.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
    await expect(card.getByRole('switch')).toHaveCount(0);

    const cardBox = await card.boundingBox();
    const trustBox = await page.getByText('Trust this device', { exact: true }).boundingBox();
    expect(await top(page, emailHint)).toBeLessThan(trustBox?.y ?? 0);
    expect((trustBox?.y ?? 0) + (trustBox?.height ?? 0)).toBeLessThanOrEqual(cardBox?.y ?? 0);
  });

  test('a passkey step with an error is one column: equal boxes and equal gaps', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-passkey--not-used');
    const boxes = await page.evaluate(() =>
      ['.passflow-form-main-container', '.passflow-switch-wrapper', '[role=alert]', '.passflow-button-passkey', '.passflow-form-actions'].map(
        (selector) => {
          const { top, bottom, left, width } = document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
          return { top, bottom, left, width };
        },
      ),
    );
    expect(boxes[2]?.width).toBeGreaterThan(0);
    expect(boxes[2]?.width).toBe(boxes[3]?.width);
    expect(boxes[2]?.left).toBe(boxes[3]?.left);
    const gaps = boxes.slice(1).map((box, index) => Math.round(box.top - (boxes[index]?.bottom ?? 0)));
    expect(new Set(gaps).size).toBe(1);
  });

  test('the method list is a list of buttons with no card, and Back is a link under it', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-methods--switch-failed');
    await expect(page.locator('.passflow-form-container')).toHaveCount(0);
    const list = page.getByRole('list', { name: 'Other ways to sign in' });
    await expect(list.getByRole('button')).toHaveText(['Passkey', 'Recovery code']);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveClass(/passflow-button--link/);

    const alertBox = await page.getByRole('alert').boundingBox();
    const listBox = await list.boundingBox();
    const backBox = await page.getByRole('button', { name: 'Back', exact: true }).boundingBox();
    expect((alertBox?.y ?? 0) + (alertBox?.height ?? 0)).toBeLessThanOrEqual(listBox?.y ?? 0);
    expect((listBox?.y ?? 0) + (listBox?.height ?? 0)).toBeLessThanOrEqual(backBox?.y ?? 0);
  });

  test('REQ-1 REQ-4 RecoveryAccountHint names the same account beside the recovery copy', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-account--recovery-account-hint');
    await expect(page.getByText(emailHint, { exact: true })).toBeVisible();
    await expect(page.getByText(recoverySubtitle, { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Recovery Code', exact: true })).toBeVisible();
  });

  test('REQ-1 PhoneAccountHint shows a masked phone number', async ({ page }) => {
    await openStory(page, 'components-loginscreen-two-factor-account--phone-account-hint');
    await expect(page.getByText('Signing in as ***-***-1234', { exact: true })).toBeVisible();
    await expect(page.getByText(/@example\.com/)).toHaveCount(0);
  });
});

test.describe('sign-in verify screen', () => {
  const verifyAnswers = async (page: Page, account_hint: string) => {
    await onFactorPost(page, factorPaths.challenge, (route) => respond(route, ok(factorChallenge({ account_hint }))));
    await onFactorPost(page, factorPaths.alternative, (route) => respond(route, ok(factorChallenge({
      account_hint, challenge_id: 'recovery-factor-challenge', method: 'recovery_codes', alternative_methods: ['totp'],
    }))));
  };

  test('REQ-1 the authenticator screen and the recovery screen both name the account', async ({ page }) => {
    await runtime(page, 'verify');
    await verifyAnswers(page, 'h***@example.com');
    await land(page, 'verify');

    await expect(page.getByText(emailHint, { exact: true })).toBeVisible();

    await chooseRecoveryMethod(page);
    await expect(page.getByRole('textbox', { name: 'Recovery Code', exact: true })).toBeVisible();
    await expect(page.getByText(emailHint, { exact: true })).toBeVisible();
  });

  test('REQ-1 no account line when the server sends no hint', async ({ page }) => {
    await runtime(page, 'verify');
    await land(page, 'verify');

    await expect(screen(page, 'verify').getByRole('textbox')).toBeVisible();
    await expect(page.getByText(/Signing in as/)).toHaveCount(0);

    await chooseRecoveryMethod(page);
    await expect(page.getByRole('textbox', { name: 'Recovery Code', exact: true })).toBeVisible();
    await expect(page.getByText(/Signing in as/)).toHaveCount(0);
  });
});

test.describe('challenge on an app page', () => {
  const challengeUrl = `${appOrigin}/two-factor-challenge`;
  type Switch = { challenge_id?: unknown; method?: unknown };

  const challengeApi = async (page: Page, answers: { challenge: Record<string, unknown>; alternative?: Record<string, unknown> }) => {
    const switches: Switch[] = [];
    await page.route('**/v2/auth/2fa/**', async (route: Route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: { ...corsHeaders, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
        });
        return;
      }
      const path = new URL(request.url()).pathname;
      if (path === '/v2/auth/2fa/challenge') {
        await route.fulfill({ headers: corsHeaders, json: answers.challenge });
        return;
      }
      if (path === '/v2/auth/2fa/alternative' && answers.alternative) {
        switches.push(request.postDataJSON() as Switch);
        await route.fulfill({ headers: corsHeaders, json: answers.alternative });
        return;
      }
      await route.fulfill({ status: 501, headers: corsHeaders, json: { error: 'Not mocked' } });
    });
    return switches;
  };

  const openMethods = async (page: Page) => {
    await page.getByRole('button', { name: 'Use different method', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Choose Verification Method' });
    await expect(dialog).toBeVisible();
    return dialog.getByRole('button', { name: /Code|App/ });
  };

  test('REQ-1 the hint shows and the method list starts with the suggestion, then follows the switch answer', async ({ page }) => {
    const switches = await challengeApi(page, {
      challenge: {
        challenge_id: 'first-challenge', method: 'totp', suggested_method: 'totp',
        alternative_methods: ['email_otp', 'sms_otp'], account_hint: 'h***@example.com',
      },
      alternative: {
        challenge_id: 'second-challenge', method: 'email_otp', suggested_method: 'sms_otp',
        alternative_methods: ['sms_otp', 'totp'], account_hint: 'h***@example.com', code_sent_to: 'h***@example.com',
      },
    });
    await page.goto(challengeUrl);

    await expect(page.getByText(emailHint, { exact: true })).toBeVisible();
    await expect(await openMethods(page)).toHaveText([/Authenticator App/, /Email Code/, /SMS Code/]);

    await page.getByRole('button', { name: /Email Code/ }).click();
    await expect(page.getByText('Code sent to h***@example.com', { exact: true })).toBeVisible();
    expect(switches).toEqual([{ challenge_id: 'first-challenge', method: 'email_otp' }]);
    await expect(page.getByText(emailHint, { exact: true })).toBeVisible();

    const methods = await openMethods(page);
    await expect(methods).toHaveText([/SMS Code/, /Email Code/, /Authenticator App/]);
    // The input follows the method in use, not the suggestion: the email row is the current one.
    await expect(methods.nth(1)).toBeDisabled();
    await expect(methods.nth(0)).toBeEnabled();
  });

  test('REQ-1 a suggestion that is not the method in use still leads the list', async ({ page }) => {
    await challengeApi(page, {
      challenge: {
        challenge_id: 'first-challenge', method: 'totp', suggested_method: 'email_otp',
        alternative_methods: ['sms_otp', 'email_otp'], account_hint: '***-***-1234',
      },
    });
    await page.goto(challengeUrl);

    await expect(page.getByText('Signing in as ***-***-1234', { exact: true })).toBeVisible();
    const methods = await openMethods(page);
    await expect(methods).toHaveText([/Email Code/, /Authenticator App/, /SMS Code/]);
    await expect(methods.nth(1)).toBeDisabled();
  });

  test('REQ-1 a challenge without a hint shows no account line', async ({ page }) => {
    await challengeApi(page, {
      challenge: { challenge_id: 'first-challenge', method: 'totp', suggested_method: 'totp', alternative_methods: [] },
    });
    await page.goto(challengeUrl);

    await expect(page.getByRole('textbox', { name: 'Enter the verification code' })).toBeVisible();
    await expect(page.getByText(/Signing in as/)).toHaveCount(0);
  });
});
