import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

async function open(page: Page, story: string, theme: 'light' | 'dark') {
  const globals = 'a11y.manual:!true;theme:' + (theme === 'dark' ? 'Dark' : 'Light');
  await page.goto(`${storybookUrl}/iframe.html?id=${story}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  await expect(page.locator('html')).toHaveClass(new RegExp('storybook-passflow-' + theme));
}

const keyStories: Record<string, (p: Page) => Promise<void>> = {
  passkeys: (p) => expect(p.getByRole('list', { name: 'Passkeys' }).getByRole('listitem')).toHaveCount(2),
  'security-keys': (p) => expect(p.getByRole('region', { name: 'Security keys' }).getByText('YubiKey 5C')).toBeVisible(),
  both: async (p) => {
    await expect(p.getByRole('heading', { name: 'Passkeys', exact: true })).toBeVisible();
    await expect(p.getByRole('heading', { name: 'Security keys', exact: true })).toBeVisible();
  },
  empty: (p) => expect(p.getByRole('status')).toHaveText('No security keys yet.'),
  loading: (p) => expect(p.getByRole('status', { name: 'Security keys' })).toBeVisible(),
  busy: (p) => expect(p.getByRole('button', { name: 'Create a Passkey' })).toBeDisabled(),
  error: async (p) => {
    await expect(p.getByRole('alert')).toHaveText('Could not add the key.');
    await expect(p.getByRole('listitem')).toHaveCount(1);
  },
  'load-error': (p) => expect(p.getByRole('alert')).toHaveText('Could not load your keys. Try again later.'),
  'with-recovery-codes': async (p) => {
    await expect(p.getByRole('region', { name: 'Recovery codes' }).getByText('You have 3 recovery codes left.')).toBeVisible();
    await expect(p.getByRole('button', { name: 'Replace recovery codes' })).toBeEnabled();
  },
  'recovery-codes-without-button': async (p) => {
    const section = p.getByRole('region', { name: 'Recovery codes' });
    await expect(section.getByText(/log out and log in again with your passkey/)).toBeVisible();
    await expect(section.getByRole('button')).toHaveCount(0);
  },
  renaming: (p) => expect(p.getByRole('dialog', { name: 'Rename security key' }).getByRole('textbox', { name: 'Name' })).toBeVisible(),
  'renaming-empty': (p) => expect(p.getByRole('dialog').getByRole('button', { name: 'Save' })).toBeDisabled(),
};

const signIn = (p: Page) => p.getByRole('button', { name: 'Sign In with a Security Key' });
const authStories: typeof keyStories = {
  'security-key-sign-in': (p) => expect(signIn(p)).toBeDisabled(),
  'security-key-sign-up': async (p) => {
    if (!(await p.getByLabel('Email', { exact: true }).isVisible())) {
      await p.getByText('Passwordless experience', { exact: true }).click();
    }
    await expect(p.getByRole('button', { name: 'Sign Up with a Security Key' })).toBeDisabled();
  },
  'security-key-ready': (p) => expect(signIn(p)).toBeEnabled(),
  'security-key-phone': async (p) => {
    await expect(p.getByLabel('Phone number', { exact: true })).toBeVisible();
    await expect(signIn(p)).toBeVisible();
  },
  'submitting-security-key': async (p) => {
    const busy = signIn(p);
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(busy.locator('.passflow-button__spinner')).toBeVisible();
    await expect(p.getByRole('button', { name: 'Sign In with a Passkey' })).toBeDisabled();
    await expect(p.getByRole('button', { name: 'Sign In with a Passkey' })).not.toHaveAttribute('aria-busy', 'true');
  },
  'security-key-error': (p) => expect(p.getByRole('alert')).toHaveText(
    "We couldn't complete security key sign-in. Try again or use another sign-in method.",
  ),
};

for (const theme of ['light', 'dark'] as const) {
  for (const [prefix, stories, requirement] of [
    ['components-keylist', keyStories, 'REQ-3'], ['components-loginscreen', authStories, 'REQ-2'],
  ] as const) {
    for (const [name, check] of Object.entries(stories)) {
      test(`${requirement} ${name} exposes its documented state in ${theme} and passes axe`, async ({ page }) => {
        await open(page, prefix + '--' + name, theme);
        await check(page);
        const { violations } = await auditStory(page);
        expect(violations.map(({ id, help }) => id + ': ' + help)).toEqual([]);
      });
    }
  }
}
