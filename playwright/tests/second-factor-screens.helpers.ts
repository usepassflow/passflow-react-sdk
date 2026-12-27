import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { waitForStoryRendered } from './storybook.helpers';

// Never 6006 or 6007: another project's Storybook answers there.
export const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

export type Theme = 'light' | 'dark';
export type StoryGroup = {
  /** The Storybook title of the story file. */
  title: string;
  /** The id prefix Storybook derives from the title. */
  prefix: string;
  /** Story names as they appear in the id, in catalog order. */
  stories: readonly string[];
  /** Stories that fix their own theme: the theme switch does not apply to them. */
  pinned?: Readonly<Record<string, Theme>>;
};

export const recoveryCodes: StoryGroup = {
  title: 'Components/LoginScreen',
  prefix: 'components-loginscreen',
  stories: [
    'two-factor-recovery-codes',
    'two-factor-recovery-codes-busy',
    'two-factor-recovery-codes-error',
    'two-factor-recovery-codes-without-download',
    'two-factor-recovery-codes-dark-theme',
    'two-factor-custom-brand',
  ],
  pinned: { 'two-factor-recovery-codes-dark-theme': 'dark' },
};

export const trustedDevices: StoryGroup = {
  title: 'Components/TrustedDevices',
  prefix: 'components-trusteddevices',
  stories: [
    'loading',
    'empty',
    'list',
    'busy',
    'error',
    'revoke-error',
    'confirm-one',
    'confirm-all',
    'push-approvals',
    'confirm-push',
    'push-turning-off',
  ],
};

export const userRecovery: StoryGroup = {
  title: 'Components/UserRecovery',
  prefix: 'components-userrecovery',
  stories: [
    'actions',
    'actions-busy',
    'confirm-reset-link',
    'confirm-clear',
    'confirm-bypass-code',
    'busy',
    'reset-link-sent',
    'reset-link-not-sent',
    'cleared',
    'bypass-code',
    'bypass-code-copied',
    'bypass-code-copy-failed',
    'step-up',
    'error',
    'error-no-retry',
  ],
};

export const pushApproval: StoryGroup = {
  title: 'Components/LoginScreen/Push Approval',
  prefix: 'components-loginscreen-push-approval',
  stories: [
    'loading',
    'form',
    'form-no-location',
    'form-filled',
    'wrong-number',
    'wrong-number-last-try',
    'answer-failed',
    'busy',
    'approved',
    'denied',
    'already-approved',
    'already-refused',
    'already-answered',
    'expired',
    'last-try-spent',
    'cannot-approve',
    'rate-limited',
    'load-failed',
    'invalid',
  ],
};

export const twoFactorPush: StoryGroup = {
  title: 'Components/LoginScreen/Two Factor Push',
  prefix: 'components-loginscreen-two-factor-push',
  stories: [
    'waiting',
    'waiting-last-minute',
    'waiting-no-alternate',
    'verifying',
    'refused',
    'expired',
    'expired-sending',
    'expired-resend-failed',
    'unavailable',
    'failed',
    'rate-limited',
    'sign-in-over',
  ],
};

export const pushEnrolment: StoryGroup = {
  title: 'Components/PushEnrolment',
  prefix: 'components-pushenrolment',
  stories: [
    'checking',
    'unsupported',
    'unavailable',
    'idle',
    'idle-other-app',
    'working',
    'permission-denied',
    'step-up',
    'enrolled',
    'turning-off',
    'turn-off-error',
    'device-limit',
    'device-limit-turning-off',
    'device-limit-turn-off-error',
    'device-limit-no-list',
    'error-retry',
    'error-no-retry',
    'framed',
  ],
};

export const storyGroups = [recoveryCodes, trustedDevices, userRecovery, pushApproval, twoFactorPush, pushEnrolment] as const;

export const storyId = (group: StoryGroup, story: string) => `${group.prefix}--${story}`;

const themeGlobal = { light: 'Light', dark: 'Dark' } as const;

/**
 * Opens a story in a theme and resolves once it is drawn in that theme. `theme` undefined leaves the theme to the story.
 * The theme class reaches `<html>` after the first render; a story file can also ignore the theme in the address, so the
 * theme is then set through the preview channel.
 */
export const openStoryIn = async (page: Page, id: string, theme: Theme | undefined, expected: Theme) => {
  const globals = theme ? `theme:${themeGlobal[theme]};a11y.manual:!true` : 'a11y.manual:!true';
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  const themeClass = `storybook-passflow-${expected}`;
  await expect(page.locator('html')).toHaveClass(/\bstorybook-passflow-(light|dark|brand)\b/);
  if (theme && !(await page.evaluate((name) => document.documentElement.classList.contains(name), themeClass))) {
    await page.evaluate(
      (value) =>
        (
          window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (event: string, payload: unknown) => void } }
        ).__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: value } }),
      themeGlobal[theme],
    );
    await waitForStoryRendered(page);
  }
  await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${themeClass}\\b`));
  const root = page.locator('#storybook-root');
  await expect(root).not.toBeEmpty();
  return root;
};
