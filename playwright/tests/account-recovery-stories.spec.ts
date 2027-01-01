import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';

test.use({ locale: 'en-US', timezoneId: 'UTC' });

/** A play that fails leaves the story on screen, so its error is read from Storybook's channel. */
const playFailure = (page: Page) =>
  page.evaluate(() => {
    type Channel = { last: (event: string) => [{ message?: string }] | undefined };
    const channel = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: Channel }).__STORYBOOK_ADDONS_CHANNEL__;
    const failure = channel.last('playFunctionThrewException') ?? channel.last('unhandledErrorsWhilePlaying');
    return failure ? String(failure[0]?.message ?? 'a play failed') : null;
  });

const openStory = async (page: Page, name: string, theme: 'light' | 'dark' = 'light') => {
  const globals = `a11y.manual:!true;theme:${theme === 'dark' ? 'Dark' : 'Light'}`;
  await page.goto(
    `${storybookUrl}/iframe.html?id=components-loginscreen-account-recovery--${name}&viewMode=story&globals=${globals}`,
  );
  await waitForStoryRendered(page);
  await expect(page.locator('html')).toHaveClass(new RegExp(`storybook-passflow-${theme}`));
  expect(await playFailure(page)).toBeNull();
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
const says = (page: Page, ...lines: string[]) =>
  Promise.all(lines.map((line) => expect(page.getByRole('main')).toContainText(line)));
const saysNot = (page: Page, ...lines: string[]) =>
  Promise.all(lines.map((line) => expect(page.getByRole('main')).not.toContainText(line)));
const isUnder = async (lower: Locator, upper: Locator) => {
  const [low, up] = [await lower.boundingBox(), await upper.boundingBox()];
  expect(low?.y ?? 0).toBeGreaterThanOrEqual((up?.y ?? Number.NaN) + (up?.height ?? 0));
};

const firstWords = [
  "Use this only if you can't log in in any way. Your old passkeys, security keys and password, and logins with Google or another provider, will stop working.",
  "Can you still log in another way? Then don't do this.",
];
const codesGoOn = 'Codes and links to your verified email or phone go on working where the app offers them.';
const passkeyAdvice = 'Lost a passkey: log in and remove it in your profile.';
const passwordAdvice = 'Lost a password: use Forgot password.';
const providerAdvice = 'A Google or other provider login you no longer trust: ask us to remove it.';
const notHere = 'Does another app not accept your new login? Use Forgot password there, or ask its administrator.';
const recoveryLink = (page: Page) => page.getByRole('link', { name: 'I have trouble signing in', exact: true });

const stories: Record<string, (page: Page) => Promise<unknown>> = {
  'sign-in-with-recovery': async (page) => {
    await expect(recoveryLink(page)).toHaveAttribute('href', '/recovery?client_id=app');
    await isUnder(recoveryLink(page), page.getByRole('link', { name: 'Sign Up', exact: true }));
    await expect(page.getByRole('link', { name: 'Forgot Password?' })).toBeVisible();
  },
  'sign-in-providers-with-recovery': async (page) => {
    await isUnder(recoveryLink(page), page.getByRole('link', { name: 'Sign Up', exact: true }));
    await isUnder(recoveryLink(page), page.getByRole('button', { name: /google/i }));
  },
  who: async (page) => {
    await title(page, 'Get back into your account');
    await expect(page.getByText(codesGoOn, { exact: true })).toHaveCount(1);
    await says(
      page,
      ...firstWords,
      passkeyAdvice,
      passwordAdvice,
      providerAdvice,
    );
    await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toHaveValue('');
    await expect(button(page, 'Continue')).toBeEnabled();
    await expect(button(page, 'Back to login')).toBeVisible();
    await saysNot(page, 'Use a phone number');
  },
  'who-passkey-only': async (page) => {
    await says(page, passkeyAdvice);
    await saysNot(page, passwordAdvice, providerAdvice);
    await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeVisible();
    await expect(button(page, 'Use a phone number')).toBeVisible();
    await expect(button(page, 'Use a username')).toBeVisible();
  },
  'who-phone': async (page) => {
    await expect(page.getByLabel('Phone number', { exact: true })).toBeVisible();
    await saysNot(page, passkeyAdvice, providerAdvice);
  },
  'who-error': (page) => expect(page.getByRole('alert')).toHaveText('Too many tries. Try again later.'),
  how: async (page) => {
    await title(page, 'How can you prove it is you?');
    await expect(page.getByRole('list').getByRole('button')).toHaveText([
      'Email me a code',
      'Use a recovery code One of the codes you saved',
      'Ask an administrator We tell them that you need help',
      'I have a token from an administrator',
    ]);
    await expect(button(page, 'Back')).toBeVisible();
  },
  'how-token-only': async (page) => {
    await expect(page.getByRole('list').getByRole('button')).toHaveText(['I have a token from an administrator']);
    await expect(page.getByRole('list').getByRole('button')).toBeFocused();
  },
  'how-sending': async (page) => {
    await expect(button(page, 'Email me a code')).toHaveAttribute('aria-busy', 'true');
    await expect(button(page, 'I have a token from an administrator')).toBeDisabled();
    const sending = await button(page, 'Email me a code').boundingBox();
    const other = await button(page, 'I have a token from an administrator').boundingBox();
    expect(sending?.height).toBe(other?.height);
    await expect(button(page, 'Back')).toBeDisabled();
  },
  'how-rate-limited': async (page) => {
    await expect(page.getByRole('alert')).toHaveText('Too many tries. Try again in 5 minutes.');
    await expect(button(page, 'Email me a code')).toBeEnabled();
  },
  'email-code': async (page) => {
    await title(page, 'Check your email');
    await says(
      page,
      'If ann@example.com is the verified address of an account, a code is on its way. It works for 10 minutes.',
      'Send a new code',
    );
    await expect(button(page, 'Continue')).toBeDisabled();
  },
  'email-code-sending': async (page) => {
    await expect(button(page, 'Sending…')).toBeDisabled();
    await expect(button(page, 'Continue')).toBeDisabled();
    await expect(button(page, 'Back')).toBeDisabled();
  },
  'email-code-unnamed-address': (page) =>
    says(page, 'If this account has a verified email address, a code is on its way. It works for 10 minutes.'),
  'email-code-wrong': (page) => expect(page.getByRole('alert')).toHaveText('That code is wrong or no longer works.'),
  'recovery-code': async (page) => {
    await title(page, 'Enter a recovery code');
    await expect(page.getByRole('textbox', { name: 'Recovery code' })).toBeFocused();
    await expect(button(page, 'Continue')).toBeDisabled();
  },
  token: async (page) => {
    await title(page, 'Enter your recovery token');
    await expect(page.getByRole('textbox', { name: 'Recovery token' })).toHaveValue('');
  },
  'token-from-link': async (page) => {
    await expect(page.getByRole('textbox', { name: 'Recovery token' })).toHaveValue('ABCD-EFGH-JKMN-PQRS');
    await expect(button(page, 'Continue')).toBeEnabled();
  },
  'token-refused': (page) =>
    expect(page.getByRole('alert')).toHaveText(
      'That token is wrong or no longer works. Ask your administrator for a new one.',
    ),
  asked: async (page) => {
    await title(page, 'We told the administrator');
    await says(
      page,
      'If we found your account, an administrator got your request. They contact you to check that it is you.',
    );
    await expect(button(page, 'Back to login')).toBeVisible();
  },
  'second-factor': async (page) => {
    await title(page, 'One more check');
    await says(page, 'Your account has a second factor. Use one of these.');
    const list = page.getByRole('list', { name: 'Second factors' });
    await expect(list.getByRole('button')).toHaveText([
      'Authenticator app',
      'Text a code to +61*****12',
      'Email a code',
      'Recovery code',
    ]);
    const note = page.getByText(
      "A passkey or a security key can't be used here. You have none of these? Only an administrator can help.",
      { exact: true },
    );
    await isUnder(note, list);
    await isUnder(button(page, 'Cancel'), note);
  },
  'second-factor-authenticator': (page) =>
    expect(page.getByRole('textbox', { name: 'Code from your authenticator app' })).toBeVisible(),
  'second-factor-sent-code': async (page) => {
    await expect(page.getByRole('textbox', { name: 'Code sent to +61*****12' })).toBeVisible();
    await expect(button(page, 'Use another way')).toBeVisible();
  },
  'second-factor-sending-code': async (page) => {
    await expect(button(page, 'Sending…')).toBeDisabled();
    await expect(button(page, 'Continue')).toBeDisabled();
    await expect(button(page, 'Use another way')).toBeDisabled();
  },
  'second-factor-nothing': async (page) => {
    await title(page, 'Only an administrator can help');
    await says(page, "Your account has a second factor, and we can't check it here. Ask an administrator for a recovery token.");
    await expect(button(page, 'Ask an administrator')).toBeVisible();
  },
  'no-login-left': (page) =>
    says(page, "This app needs a second factor that you can't set up here. Nothing was changed on your account."),
  'set-up': async (page) => {
    await title(page, 'Set up a new login');
    await expect(page.getByRole('strong')).toHaveText('Your old logins stop working');
    await says(
      page,
      'Your old logins stop working when you finish: your passkeys, security keys you log in with, your password, and logins with Google or another provider. You are logged out everywhere.',
      codesGoOn,
      'Can you still log in another way? Then stop here.',
      'You have 10 minutes.',
    );
    await saysNot(page, ...firstWords, passkeyAdvice);
    await expect(button(page, 'What to do instead')).toHaveAttribute('aria-expanded', 'false');
    await expect(button(page, 'Create a passkey')).toHaveAccessibleDescription(
      'Your fingerprint, face or PIN logs you in. An app with its own login page may ask for its own passkey.',
    );
    await isUnder(button(page, 'Set a password'), button(page, 'Create a passkey'));
  },
  'set-up-advice-open': async (page) => {
    await expect(button(page, 'What to do instead')).toHaveAttribute('aria-expanded', 'true');
    await says(page, ...firstWords, passkeyAdvice, passwordAdvice, providerAdvice);
    await expect(page.getByText(codesGoOn, { exact: true })).toHaveCount(1);
  },
  'set-up-advice-open-plain': async (page) => {
    await says(page, ...firstWords);
    await saysNot(page, passkeyAdvice, passwordAdvice, providerAdvice);
  },
  'set-up-passkey-only': async (page) => {
    await expect(button(page, 'Create a passkey')).toBeVisible();
    await expect(button(page, 'Set a password')).toHaveCount(0);
  },
  'set-up-password-only': async (page) => {
    await expect(button(page, 'Set a password')).toBeEnabled();
    await expect(button(page, 'Create a passkey')).toHaveCount(0);
    await saysNot(page, 'fingerprint', 'login page');
  },
  'set-up-passkey-for-this-page': async (page) => {
    await expect(button(page, 'Create a passkey')).toHaveAccessibleDescription(
      'Your fingerprint, face or PIN logs you in. This passkey works on this login page. Another login page of this app may not accept it.',
    );
    await expect(button(page, 'Set a password')).toHaveCount(0);
  },
  'set-up-busy': async (page) => {
    await expect(button(page, 'Create a passkey')).toHaveAttribute('aria-busy', 'true');
    await expect(button(page, 'Set a password')).toBeDisabled();
    await expect(button(page, 'Cancel')).toBeDisabled();
  },
  'set-up-passkey-not-verified': async (page) => {
    await expect(page.getByRole('alert')).toHaveText(
      'This passkey did not check that it is you. Create one that asks for your fingerprint, face or PIN.',
    );
    await expect(button(page, 'Create a passkey')).toBeEnabled();
  },
  password: async (page) => {
    await title(page, 'Set a password');
    await isUnder(button(page, 'Back'), button(page, 'Save new password'));
  },
  'done-passkey': async (page) => {
    await title(page, 'Your new login is ready');
    await says(
      page,
      'You added a passkey. These old logins stopped working: passkeys, password. You were logged out everywhere.',
      codesGoOn,
      notHere,
    );
    await saysNot(page, 'can connect again', 'recovery code');
  },
  'done-nothing-removed': async (page) => {
    await says(page, 'You added a passkey. You were logged out everywhere.', codesGoOn);
    await saysNot(page, 'old logins');
  },
  'done-provider-removed': (page) =>
    says(
      page,
      'These old logins stopped working: passkeys, security keys, password, Google, Apple, another provider. You were logged out everywhere.',
      'A Google login with your verified email address can connect again in an app that allows it.',
      'An Apple login with your verified email address can connect again in an app that allows it.',
      'A provider login with your verified email address can connect again in an app that allows it.',
    ),
  'done-codes-left': (page) => says(page, 'You have 6 recovery codes left.'),
  'done-one-code-left': (page) => says(page, 'You have 1 recovery code left.'),
  'done-no-codes': (page) =>
    says(
      page,
      'You set a password. These old logins stopped working: passkeys, password. You were logged out everywhere.',
      'You have no recovery codes left. You need your authenticator app to log in.',
    ),
  incomplete: async (page) => {
    await title(page, 'Your new login is saved');
    await says(page, 'Your new login method is saved, but an old one may still work. Contact the service.');
    await saysNot(page, 'stopped working', 'logged out', codesGoOn);
    await expect(button(page, 'Log in')).toBeVisible();
  },
  ended: async (page) => {
    await title(page, 'This recovery has ended');
    await says(page, 'Start again to get back into your account.');
    await expect(button(page, 'Start again')).toBeVisible();
  },
  'ended-after-finish': async (page) => {
    await title(page, "We can't tell if your new login was saved");
    await says(page, 'Try to log in with it first. If that does not work, start again.');
    await saysNot(page, 'Nothing was changed');
    await isUnder(button(page, 'Start again'), button(page, 'Log in'));
  },
  'save-codes-offer': async (page) => {
    await title(page, 'Save your recovery codes');
    await says(page, 'If you lose your passkey, one of these codes helps you get back in. Each works once.');
    await isUnder(button(page, 'Not now'), button(page, 'Show my codes'));
  },
  'save-codes': async (page) => {
    await expect(page.getByRole('listitem')).toHaveCount(6);
    await says(page, 'Use one if you lose your passkey.');
  },
  'password-changed': async (page) => {
    await title(page, 'Your password is changed');
    await says(page, 'Log in with your new password.');
    await expect(button(page, 'Log in')).toBeVisible();
  },
  'password-changed-login-refused': async (page) => {
    await title(page, 'Your password is changed');
    await says(page, "You can't log in to this app right now. Ask its administrator.");
    await expect(button(page, 'Log in')).toBeVisible();
  },
};

for (const [name, check] of Object.entries(stories)) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${name} shows its state in ${theme} and passes axe`, async ({ page }) => {
      await openStory(page, name, theme);
      await check(page);
      const { violations } = await auditStory(page);
      expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
    });
  }
}

test('every story of the recovery has a check', async ({ page }) => {
  const index = await page.request.get(`${storybookUrl}/index.json`);
  const { entries } = (await index.json()) as { entries: Record<string, { type: string }> };
  const prefix = 'components-loginscreen-account-recovery--';
  const names = Object.entries(entries)
    .filter(([id, { type }]) => type === 'story' && id.startsWith(prefix))
    .map(([id]) => id.slice(prefix.length));
  expect(names.sort()).toEqual(Object.keys(stories).sort());
});

test('an empty or wrong email keeps the person at the field, and typing clears the message', async ({ page }) => {
  await openStory(page, 'who');
  const email = page.getByRole('textbox', { name: 'Email', exact: true });
  await button(page, 'Continue').click();
  await expect(page.getByRole('alert')).toHaveText('Email is required');
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription('Email is required');

  await email.fill('ann');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await email.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Invalid email');
});

test('another kind of login opens an empty field with the focus', async ({ page }) => {
  await openStory(page, 'who-passkey-only');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('ann@example.com');
  await button(page, 'Use a username').click();

  const username = page.getByRole('textbox', { name: 'Username', exact: true });
  await expect(username).toBeFocused();
  await expect(username).toHaveValue('');
  await button(page, 'Continue').click();
  await expect(page.getByRole('alert')).toHaveText('Username is required');

  await button(page, 'Use a phone number').click();
  await expect(page.getByLabel('Phone number', { exact: true })).toBeFocused();
  await button(page, 'Continue').click();
  await expect(page.getByRole('alert')).toHaveText('Phone number is required');
  await page.getByLabel('Phone number', { exact: true }).pressSequentially('555');
  await button(page, 'Continue').click();
  await expect(page.getByRole('alert')).toHaveText('Invalid phone number');
});

test('the set-up step works with the keyboard, from its warning on', async ({ page }) => {
  await openStory(page, 'set-up-passkey-only');
  await expect(page.getByRole('note')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'What to do instead')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText(passkeyAdvice, { exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText(passkeyAdvice, { exact: true })).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(button(page, 'Create a passkey')).toBeFocused();
});
