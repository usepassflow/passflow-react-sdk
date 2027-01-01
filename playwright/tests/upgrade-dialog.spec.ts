import AxeBuilder from '@axe-core/playwright';
// Coverage map: REQ-5 (FR5)
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const storyTitle = 'Components/UpgradeDialog';
const stories = [
  ['Challenge', 'challenge'],
  ['ChallengeAlternatives', 'challenge-alternatives'],
  ['ChallengeAwaitingCode', 'challenge-awaiting-code'],
  ['ChallengeRecoveryCodeContract', 'challenge-recovery-code-contract'],
  ['ChallengeWrongCode', 'challenge-wrong-code'],
  ['ChallengeFactorNotRegistered', 'challenge-factor-not-registered'],
  // REQ-8: delivery-code states join the catalog and accessibility audit.
  ['ChallengeCodeSent', 'challenge-code-sent'],
  ['ChallengeCodeSentNoAddress', 'challenge-code-sent-no-address'],
  ['ChallengeCodeSending', 'challenge-code-sending'],
  ['ChallengeCodeRequesting', 'challenge-code-requesting'],
  ['ChallengeNewCodeSent', 'challenge-new-code-sent'],
  ['ChallengeNewCodeSentNoAddress', 'challenge-new-code-sent-no-address'],
  ['ChallengeCodeStillOnItsWay', 'challenge-code-still-on-its-way'],
  ['ChallengeResendRefused', 'challenge-resend-refused'],
  ['ChallengeCodeNoNote', 'challenge-code-no-note'],
  ['ChallengeCodeFactors', 'challenge-code-factors'],
  ['ChallengeSubmitting', 'challenge-submitting'],
  ['ChallengeSingleFactor', 'challenge-single-factor'],
  ['PasskeySuggested', 'passkey-suggested'],
  ['Working', 'working'],
  ['Success', 'success'],
  ['SuccessManualClose', 'success-manual-close'],
  ['Insufficient', 'insufficient'],
  ['InsufficientSignInAgain', 'insufficient-sign-in-again'],
  ['InsufficientFreshness', 'insufficient-freshness'],
  ['LoginNotEnough', 'login-not-enough'],
  ['Cancelled', 'cancelled'],
  ['TransportFailureRetryable', 'transport-failure-retryable'],
  ['TransportFailureFinal', 'transport-failure-final'],
  ['NoUsableFactor', 'no-usable-factor'],
  // REQ-6: the held-factor and hosted step-up states join the catalog and accessibility audit.
  ['NoFactor', 'no-factor'],
  ['FactorsUnavailable', 'factors-unavailable'],
  ['StepUpRedirect', 'step-up-redirect'],
  ['StepUpRedirecting', 'step-up-redirecting'],
  ['StepUpRedirectUnavailable', 'step-up-redirect-unavailable'],
  ['Unavailable', 'unavailable'],
  ['Exhausted', 'exhausted'],
  ['RateLimited', 'rate-limited'],
  ['AttemptsExhausted', 'attempts-exhausted'],
  ['CustomTitle', 'custom-title'],
] as const;

async function openStory(page: Page, id: string) {
  // Storybook's own audit stays off: two audits cannot run on one page at once.
  await page.goto(`${storybookUrl}/iframe.html?id=components-upgradedialog--${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  // Dialogs are portaled outside #storybook-root. An empty render must fail,
  // including Success: closing is not evidence that its visible state was audited.
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function auditStory(page: Page) {
  await expect(page.getByRole('dialog')).toBeVisible();
  const audit = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  // Reject both an empty render and an audit that evaluated no passing nodes.
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    audit.passes.some((result) => result.nodes.length > 0),
    'The accessibility audit must evaluate the rendered dialog',
  ).toBe(true);
  return audit;
}

test.describe('REQ-FR5 UpgradeDialog public story states', () => {
  for (const [name, id] of stories) {
    test(`REQ-FR5 UpgradeDialog · ${name} · catalogued state is accessible without runtime errors`, async ({
      page,
      request,
    }) => {
      const response = await request.get(`${storybookUrl}/index.json`);
      expect(response.ok()).toBe(true);
      const index = (await response.json()) as {
        entries: Record<string, { id: string; title: string; type: string }>;
      };
      expect(index.entries[`components-upgradedialog--${id}`]).toMatchObject({ title: storyTitle, type: 'story' });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await openStory(page, id);
      const audit = await auditStory(page);
      expect(audit.violations, name).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('REQ-FR5 ChallengeCancel · required cancel-action story is catalogued and accessible', async ({ page, request }) => {
    // §10.2 requires a challenge with onCancel, not the terminal Cancelled panel
    // (which has onDismiss). Audit the supported challenge without inventing a URL.
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openStory(page, 'challenge');
    const audit = await auditStory(page);
    expect(audit.violations, 'Challenge cancel-action state').toEqual([]);
    expect(errors).toEqual([]);

    const response = await request.get(`${storybookUrl}/index.json`);
    expect(response.ok()).toBe(true);
    const index = (await response.json()) as {
      entries: Record<string, { title: string; type: string; name: string }>;
    };
    expect(
      Object.values(index.entries).some(
        (entry) => entry.title === storyTitle && entry.type === 'story' && entry.name === 'Challenge Cancel',
      ),
      'Catalog gap (§10.2): ChallengeCancel — onCancel is a fn() spy; cancel resolves the caller cleanly. Cancelled is a different terminal state.',
    ).toBe(true);
  });

  test('REQ-FR5 ChallengeAlternatives · offers another factor without closing the prompt', async ({ page }) => {
    // Challenge is controlled; the catalog owns its expanded state separately.
    await openStory(page, 'challenge');
    await expect(page.getByRole('button', { name: /use another way/i })).toBeVisible();
    await openStory(page, 'challenge-alternatives');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Passkey\b/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Recovery code\b/ })).toBeVisible();
  });

  test('REQ-FR5 PasskeySuggested · never asks for a code', async ({ page }) => {
    await openStory(page, 'passkey-suggested');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('spinbutton')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Verify', exact: true })).toBeVisible();
  });

  test('InsufficientSignInAgain · offers Sign in again beside Close', async ({ page }) => {
    await openStory(page, 'insufficient-sign-in-again');
    await expect(page.getByRole('button', { name: 'Sign in again', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  });

  test('LoginNotEnough · says what helps, with Sign in again and no empty levels', async ({ page }) => {
    await openStory(page, 'login-not-enough');
    await expect(
      page.getByText('Your last login is not enough for this. Log in with your passkey or authenticator app.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('upgrade-dialog-bars')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign in again', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  });

  test('RateLimited · names the wait and asks for no code', async ({ page }) => {
    await openStory(page, 'rate-limited');
    await expect(page.getByText('Too many attempts. Try again in 30 seconds.', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  test('NoUsableFactor · says why, offers no factor and no sign-in', async ({ page }) => {
    await openStory(page, 'no-usable-factor');
    await expect(page.getByText("Extra security isn't set up", { exact: true })).toBeVisible();
    await expect(
      page.getByText(
        "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign in again', exact: true })).toHaveCount(0);
  });

  test('REQ-6 NoFactor · says to set up a second factor and offers only Close', async ({ page }) => {
    await openStory(page, 'no-factor');
    const shown = page.getByRole('dialog');
    await expect(shown.getByText('To continue, set up a second factor for your account first.', { exact: true })).toBeVisible();
    await expect(shown.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await expect(shown.getByRole('button', { name: 'Close', exact: true })).toHaveCount(1);
    await expect(shown.locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
    await expect(shown.getByRole('textbox')).toHaveCount(0);
    await expect(shown.getByRole('button', { name: 'Verify', exact: true })).toHaveCount(0);
    await expect(shown.getByRole('button', { name: /use another way/i })).toHaveCount(0);
  });

  test('REQ-6 FactorsUnavailable · ends with a message and Close, with no factor or retry', async ({ page }) => {
    await openStory(page, 'factors-unavailable');
    const shown = page.getByRole('dialog');
    await expect(shown.getByText('Verification could not be completed', { exact: true })).toBeVisible();
    await expect(
      shown.getByText("We couldn't load your account's security settings. Try again later.", { exact: true }),
    ).toBeVisible();
    await expect(shown.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await expect(shown.locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
    await expect(shown.getByRole('textbox')).toHaveCount(0);
  });

  test('REQ-6 StepUpRedirect · asks before leaving, with Continue and Cancel and no factor', async ({ page }) => {
    await openStory(page, 'step-up-redirect');
    const shown = page.getByRole('dialog');
    await expect(shown.getByText("Confirm it's you on the sign-in page", { exact: true })).toBeVisible();
    await expect(shown.getByTestId('upgrade-dialog-continue')).toBeEnabled();
    await expect(shown.getByTestId('upgrade-dialog-continue')).toHaveText('Continue');
    await expect(shown.getByTestId('upgrade-dialog-cancel')).toBeEnabled();
    await expect(shown.getByTestId('upgrade-dialog-cancel')).toHaveText('Cancel');
    await expect(shown.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
    await expect(shown.locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
    await expect(shown.getByRole('textbox')).toHaveCount(0);
    await expect(shown.getByRole('link')).toHaveCount(0);
  });

  test('REQ-6 StepUpRedirecting · both actions are disabled while the browser leaves', async ({ page }) => {
    await openStory(page, 'step-up-redirecting');
    const shown = page.getByRole('dialog');
    await expect(shown.getByTestId('upgrade-dialog-continue')).toBeDisabled();
    await expect(shown.getByTestId('upgrade-dialog-cancel')).toBeDisabled();
    await expect(shown.locator('[data-testid^="upgrade-dialog-factor-"]')).toHaveCount(0);
  });

  test('REQ-6 StepUpRedirectUnavailable · says the sign-in page cannot be opened, with Close', async ({ page }) => {
    await openStory(page, 'step-up-redirect-unavailable');
    const shown = page.getByRole('dialog');
    await expect(shown.getByText('Verification is unavailable', { exact: true })).toBeVisible();
    await expect(shown.getByText("The sign-in page for extra verification can't be opened.", { exact: true })).toBeVisible();
    await expect(shown.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await expect(shown.getByTestId('upgrade-dialog-continue')).toHaveCount(0);
    await expect(shown.getByRole('link')).toHaveCount(0);
  });

  test('REQ-FR5 ChallengeWrongCode · keeps the rejected-code prompt open', async ({ page }) => {
    await openStory(page, 'challenge-wrong-code');
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
