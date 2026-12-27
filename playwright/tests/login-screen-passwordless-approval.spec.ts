import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
const parentCopy = {
  RefusedParentExpired: 'This sign-in request has expired. Start again.',
  RefusedParentNotFound: "We couldn't find this sign-in request. Start again.",
  RefusedParentCompleted: 'This sign-in request was already completed. Start again.',
  RefusedParentPasskeyOnly: 'This sign-in request has expired. Start again.',
};
const requestOver: Record<string, { message: string; button: string }> = {
  RequestOverReturn: {
    message: 'This sign-in request has expired. Go back to the service to sign in.',
    button: 'Return to Acme Portal',
  },
  RequestOverReturnUnnamedApp: {
    message: 'This sign-in request has expired. Go back to the service to sign in.',
    button: 'Return to the service',
  },
  RequestOverExpired: {
    message: 'This sign-in request has expired. Start again, or go back to the service and sign in there.',
    button: 'Start again',
  },
  RequestOverNotFound: {
    message: "We couldn't find this sign-in request. Start again, or go back to the service and sign in there.",
    button: 'Start again',
  },
  RequestOverCompleted: {
    message: 'This sign-in request was already completed. Start again, or go back to the service and sign in there.',
    button: 'Start again',
  },
};
const WAITING_COPY = 'Open the link we sent on any device and choose Sign in.';
const messages: Record<string, string> = {
  PasswordlessWaiting: WAITING_COPY,
  PasswordlessWaitingResendReady: WAITING_COPY,
  PasswordlessWaitingResendBusy: WAITING_COPY,
  PasswordlessWaitingResendFailed: "We couldn't send a new link. Try again.",
  PasswordlessWaitDenied: 'This sign-in was denied. Start again.',
  PasswordlessWaitExpired: 'This link expired. Start again.',
  PasswordlessWaitCompleted: 'This sign-in was already used. Start again.',
  PasswordlessWaitFailed: 'Sign-in failed. Start again.',
  PasswordlessApproval: 'Acme Portal',
  PasswordlessApprovalLoading: 'Loading the sign-in request…',
  PasswordlessApprovalNoLocation: 'Acme Portal',
  PasswordlessApprovalLocationCredit: 'Acme Portal',
  PasswordlessApprovalError: "We couldn't record your answer. Try again.",
  PasswordlessApprovalConnectionError: 'Check your connection and try again.',
  PasswordlessApprovalBusy: 'Acme Portal',
  PasswordlessApprovalApproved: 'Approved. Return to the tab that started sign-in. You can close this tab.',
  PasswordlessApprovalDenied: 'Denied. No one was signed in. You can close this tab.',
  PasswordlessApprovalInvalidLink: 'This link is not valid. Start again from the page where you signed in.',
  PasswordlessApprovalUnavailable: 'This sign-in cannot be approved here. Start again.',
  PasswordlessApprovalExpired: 'This link expired. Start again from the page where you signed in.',
  PasswordlessApprovalAlreadyDecided: 'This sign-in was already decided.',
  PasswordlessApprovalTooManyCodes: 'Too many wrong codes. This sign-in was denied. Start again.',
  PasswordlessApprovalLoadFailed: 'Check your connection and try again.',
  ...parentCopy,
  ...Object.fromEntries(Object.entries(requestOver).map(([story, { message }]) => [story, message])),
};
const approvalForms = new Set([
  'PasswordlessApproval',
  'PasswordlessApprovalNoLocation',
  'PasswordlessApprovalLocationCredit',
  'PasswordlessApprovalError',
  'PasswordlessApprovalConnectionError',
  'PasswordlessApprovalBusy',
]);

const auditStory = (page: Page) => new AxeBuilder({ page }).analyze();

// TEST-16 / REQ-16: one named behavioural + axe case per new exported story.
for (const [story, message] of Object.entries(messages)) {
  test(`REQ-16 LoginScreen · ${story} · renders its supported state accessibly`, async ({ page }) => {
    const kebab = story.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    // Storybook's own audit stays off: two audits cannot run on one page at once.
    await page.goto(`http://localhost:6107/iframe.html?id=components-loginscreen--${kebab}&viewMode=story&globals=a11y.manual:!true`);
    await waitForStoryRendered(page);
    await expect(page.getByText(message, { exact: !story.startsWith('PasswordlessWaiting') })).toBeVisible();

    if (story in parentCopy) {
      await expect(page.getByRole('button', { name: 'Start again', exact: true })).toBeVisible();
      if (story !== 'RefusedParentPasskeyOnly') {
        await expect(page.getByLabel('Email', { exact: true })).not.toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByLabel('Password', { exact: true })).not.toHaveAttribute('aria-invalid', 'true');
      }
    }
    const over = requestOver[story];
    if (over) {
      await expect(page.getByRole('heading', { name: 'Sign-in not completed' })).toBeVisible();
      await expect(page.getByRole('button')).toHaveCount(1);
      await expect(page.getByRole('button', { name: over.button, exact: true })).toBeVisible();
    }
    if (story.startsWith('PasswordlessWaiting')) {
      await expect(page.getByText(/^\d{4}$/)).toHaveCount(0);
      await expect(page.getByTestId('passwordless-match-code')).toHaveCount(0);
      const resend = story.endsWith('ResendBusy')
        ? page.getByRole('button')
        : page.getByRole('button', { name: /^Resend email/ });
      await expect(resend).toBeVisible();
      if (story.endsWith('ResendFailed')) await expect(resend).toBeEnabled();
      else if (!story.endsWith('ResendReady')) await expect(resend).toBeDisabled();
      // ResendReady's story play already clicks Resend; do not assert its pre-click cooldown state.
    }
    if (story.startsWith('PasswordlessWait') && !story.startsWith('PasswordlessWaiting')) {
      await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
    }
    if (approvalForms.has(story)) {
      await expect(page.getByRole('term').first()).toHaveText('Service');
      await expect(page.getByText('Chrome', { exact: false })).toBeVisible();
      await expect(page.getByText('macOS', { exact: false })).toBeVisible();
      await expect(page.getByText('4 Nov 2026, 16:42', { exact: false })).toBeVisible();
      await expect(
        page.getByText("Choose Sign in only if you just started signing in. If you didn't, choose This wasn't me."),
      ).toBeVisible();
      await expect(page.getByRole('textbox')).toHaveCount(0);
      const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
      const notMe = page.getByRole('button', { name: "This wasn't me", exact: true });
      await expect(signIn).toBeVisible();
      await expect(notMe).toBeVisible();
      await expect(signIn).toHaveAttribute('type', 'submit');
      // Equally prominent: the two answers have the same size.
      const [signInBox, notMeBox] = [await signIn.boundingBox(), await notMe.boundingBox()];
      expect(signInBox && notMeBox).toBeTruthy();
      expect(Math.abs((signInBox?.width ?? 0) - (notMeBox?.width ?? -1))).toBeLessThanOrEqual(1);
      expect(Math.abs((signInBox?.height ?? 0) - (notMeBox?.height ?? -1))).toBeLessThanOrEqual(1);
      if (story === 'PasswordlessApprovalNoLocation') await expect(page.getByText('Lisbon, Portugal')).toHaveCount(0);
      else if (story === 'PasswordlessApprovalLocationCredit')
        await expect(page.getByText('Australia', { exact: false })).toBeVisible();
      else await expect(page.getByText('Lisbon, Portugal', { exact: false })).toBeVisible();
      if (story === 'PasswordlessApprovalBusy') {
        await expect(signIn).toBeDisabled();
        await expect(notMe).toBeDisabled();
        await expect(page.getByText('Sending your answer…')).toBeVisible();
      } else {
        await expect(signIn).toBeEnabled();
        await expect(notMe).toBeEnabled();
      }
      if (story === 'PasswordlessApprovalError' || story === 'PasswordlessApprovalConnectionError') {
        await expect(page.getByRole('alert')).toHaveText(message);
      }
      await expect(page.getByText(/jack@example.com|test\+1@test.com/)).toHaveCount(0);
    }
    if (story.startsWith('PasswordlessApproval') && !approvalForms.has(story)) {
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
    }
    // Keep the theme-transition guard; bounded polling handles transient audit overlap.
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
    );
    const audit = await auditStory(page);
    expect(audit.violations, `${story} accessibility`).toEqual([]);
  });
}

const CREDIT_TEXT = 'IP Geolocation by DB-IP';
const storyUrl = (story: string) =>
  `http://localhost:6107/iframe.html?id=components-loginscreen--${story.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}&viewMode=story`;

test('LoginScreen · PasswordlessApprovalLocationCredit · shows the location credit as a link that opens in a new tab', async ({
  page,
}) => {
  await page.goto(storyUrl('PasswordlessApprovalLocationCredit'));
  await waitForStoryRendered(page);
  await expect(page.getByText('Australia', { exact: false })).toBeVisible();
  const credit = page.getByRole('link', { name: CREDIT_TEXT, exact: true });
  await expect(credit).toBeVisible();
  await expect(credit).toHaveAttribute('href', 'https://db-ip.com');
  await expect(credit).toHaveAttribute('target', '_blank');
  await expect(credit).toHaveAttribute('rel', /(^|\s)noopener(\s|$)/);
});

for (const story of ['PasswordlessApproval', 'PasswordlessApprovalNoLocation']) {
  test(`LoginScreen · ${story} · shows no location credit link without a credit`, async ({ page }) => {
    await page.goto(storyUrl(story));
    await waitForStoryRendered(page);
    await expect(page.getByText('Acme Portal', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: CREDIT_TEXT })).toHaveCount(0);
  });
}
