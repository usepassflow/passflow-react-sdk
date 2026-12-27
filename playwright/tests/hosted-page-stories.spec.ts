import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { fillCredentials } from './passwordless-approval.helpers';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

async function openStory(page: Page, story: string, group = '') {
  const id = 'components-loginscreen' + group + '--' + story;
  await page.goto(`http://localhost:6107/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
  return page.locator('#storybook-root');
}

async function expectAccessible(page: Page) {
  const { violations } = await auditStory(page);
  expect(violations.map(({ id, help }) => id + ': ' + help)).toEqual([]);
}

// REQ-stories
for (const [name, slug, screen, title, message, actions] of [
  ['SessionLoading', 'session-loading', 'session-loading', 'Checking your session', 'One moment.', []],
  [
    'SessionError', 'session-error', 'session-error', 'We could not check your session',
    'Something went wrong. Try again later.', ['Try again'],
  ],
  [
    'SessionErrorSignInAgain', 'session-error-sign-in-again', 'session-error', 'We could not check your session',
    'This account cannot be used here.', ['Try again', 'Sign in again'],
  ],
  [
    'LandingFailed', 'landing-failed', 'landing-failed', 'We could not sign you in',
    'Sign-in failed. Start again.', ['Sign in again'],
  ],
  [
    'JoinedSignedOut', 'joined-signed-out', 'joined-signed-out', "You've joined the workspace",
    'Sign in again to continue.', ['Sign in again'],
  ],
  [
    'JoinedAddressRefused', 'joined-address-refused', 'joined-refused', "You've joined the workspace",
    'This service does not allow the address it was asked to return to. Contact your administrator.', [],
  ],
  [
    'StartFromApp', 'start-from-app', 'start-from-app', 'Start the sign-in from the service',
    'Open the service you want to use and sign in from there.', [],
  ],
  [
    'SignInSetupError', 'sign-in-setup-error', 'sign-in-setup', 'We could not finish your sign-in',
    'This service is not set up correctly. Contact its administrator.', [],
  ],
] as const) {
  test(`LoginScreen · ${name} · shows the specified actions`, async ({ page }) => {
    const story = await openStory(page, slug);
    await expect(story.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const status = story.getByTestId(screen);
    await expect(status).toBeVisible();
    await expect(story.getByText(message, { exact: true })).toBeVisible();
    await expect(story.getByRole('button')).toHaveCount(actions.length);
    for (const label of actions) {
      const action = story.getByRole('button', { name: label, exact: true });
      await expect(action).toBeVisible();
      await expect(action).toBeEnabled();
    }
    if (name === 'JoinedSignedOut') {
      await expect(story.getByText('If your password no longer works, choose Forgot Password.', { exact: true })).toBeVisible();
    }
    if (name === 'StartFromApp') await expect(status.getByRole('link')).toHaveCount(0);
    await expectAccessible(page);
  });
}

// REQ-stories
for (const [name, slug] of [
  ['InvitationWithoutIdentity', 'invitation-without-identity'],
  ['InvitationPersonChanged', 'invitation-person-changed'],
] as const) {
  test(`LoginScreen · ${name} · offers invitation actions without identity`, async ({ page }) => {
    const story = await openStory(page, slug);
    await expect(story.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
    await expect(story.getByText('Review the invitation before continuing.')).toBeVisible();
    await expect(story.getByTestId('invitation-join')).toBeVisible();
    await expect(story.getByText('Alex Morgan sent this invitation.')).toBeVisible();
    await expect(story.getByText(/signed in as|test\+1@test\.com/i)).toHaveCount(0);
    await expect(story.getByText('Continue with this account, or switch accounts?', { exact: true })).toHaveCount(
      name === 'InvitationPersonChanged' ? 0 : 1,
    );
    const accept = story.getByTestId('invitation-accept');
    await expect(accept).toBeVisible();
    await expect(accept).toHaveAccessibleName(/join|accept invitation/i);
    await expect(accept).toBeEnabled();
    await expect(story.getByRole('button', { name: /switch account|use another account/i })).toBeEnabled();
    await expect(story.getByRole('button', { name: 'Create a new account' })).toBeEnabled();
    if (name === 'InvitationPersonChanged') {
      await expect(story.getByRole('alert')).toHaveText('Your sign-in changed or could not be checked. Reopen this page.');
    } else {
      await expect(story.getByRole('alert')).toHaveCount(0);
    }
    await expectAccessible(page);
  });
}

test('LoginScreen · InvitationAccount · names the account', async ({ page }) => {
  const story = await openStory(page, 'invitation-account');
  await expect(story.getByText("You're signed in as maria@example.com.", { exact: true })).toBeVisible();
  await expect(story.getByText('Continue with this account, or switch accounts?', { exact: true })).toBeVisible();
  await expectAccessible(page);
});

// REQ-stories
test('LoginScreen · InvitationPersonSwitched · names the new account and offers Accept', async ({ page }) => {
  const story = await openStory(page, 'invitation-person-switched');
  await expect(story.getByRole('alert')).toHaveText('Your sign-in changed. Check the account before you accept.');
  await expect(story.getByText("You're signed in as maria@example.com.", { exact: true })).toBeVisible();
  await expect(story.getByText('Continue with this account, or switch accounts?', { exact: true })).toBeVisible();
  await expect(story.getByTestId('invitation-accept')).toBeEnabled();
  await expectAccessible(page);
});

for (const [name, slug, box, sentence] of [
  ['InvitationLongAccount', 'invitation-long-account', '.passflow-form-container', (account: string) => `You're signed in as ${account}.`],
  ['ConsentLongAccount', 'consent-long-account', '.passflow-form-main-container', (account: string) => `Signed in as ${account}`],
] as const) {
  for (const width of [320, 1280]) {
    test(`LoginScreen · ${name} · wraps the whole account at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const story = await openStory(page, slug);
      const account = `${'maximilian'.repeat(8)}longname@example.com`;
      await expect(story.getByText(sentence(account), { exact: true })).toBeVisible();

      // The screen clips what is too wide, so the drawn lines are measured too, not only the page.
      const fits = await story.getByText(account, { exact: true }).evaluate((element, selector) => {
        const outer = element.closest(selector)?.getBoundingClientRect();
        const wrapper = element.closest('#passflow-wrapper');
        if (!outer || !wrapper) throw new Error('expected the screen around the account');
        return {
          lines: [...element.getClientRects()].every(({ left, right }) => left >= outer.left && right <= outer.right),
          box: outer.left >= 0 && outer.right <= window.innerWidth,
          screen: wrapper.scrollWidth <= wrapper.clientWidth,
          page: document.documentElement.scrollWidth <= window.innerWidth,
        };
      }, box);
      expect(fits).toEqual({ lines: true, box: true, screen: true, page: true });
      await expectAccessible(page);
    });
  }
}

// REQ-stories
test('LoginScreen · UrlErrorOnForm · keeps the form usable', async ({ page }) => {
  const story = await openStory(page, 'url-error-on-form');
  await expect(story.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
  await expect(story.getByRole('alert')).toContainText(
    "We couldn't continue this authentication request. Return to the service and try again.",
  );
  await expect(story.getByRole('button', { name: /^google$/i })).toBeEnabled();
  await expectAccessible(page);
  await fillCredentials(page);
  await expect(story.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
});

test('LoginScreen · InvitationNotJoined · says to open the invitation again', async ({ page }) => {
  const story = await openStory(page, 'invitation-not-joined');
  await expect(story.getByRole('alert')).toContainText('To join, open your invitation link again.');
  await expectAccessible(page);
});

// REQ-hint
for (const [group, name, slug, actions] of [
  ['-consent-client', 'Consent Client · NoScopeOn', 'no-scope-on', ['Allow']],
  ['-device-access', 'Device Access · NoScopeOn', 'no-scope-on', ['Approve this device']],
  ['-device-access', 'Device Access · OneTapNoScopeOn', 'one-tap-no-scope-on', ['Approve', 'Approve with a Passkey']],
] as const) {
  test(`${name} · announces the hint in an existing status region`, async ({ page }) => {
    const story = await openStory(page, slug, group);
    const email = story.getByRole('switch', { name: 'See your email address', exact: true });
    const hint = 'Turn on at least one permission to continue.';
    const status = story.getByRole('status');
    await expect(email).not.toBeChecked();
    await email.press('Space');
    await expect(email).toBeChecked();
    if (slug === 'one-tap-no-scope-on') {
      await expect(story.getByRole('button', { name: 'Approve with a Passkey' })).toBeEnabled();
      await expect(story.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
      await fillCredentials(page);
    }
    for (const label of actions) {
      const action = story.getByRole('button', { name: label, exact: true });
      await expect(action).toBeEnabled();
      await expect(action).not.toHaveAccessibleDescription(hint);
    }

    // A locator alone would match a replacement node inserted with its text already set.
    const empty = await status.filter({ hasText: /^\s*$/ }).elementHandles();
    expect(empty.length).toBeGreaterThan(0);
    await email.press('Space');
    const announcement = status.filter({ hasText: hint });
    await expect(announcement).toBeVisible();
    await expect(announcement).toHaveText(hint);
    expect(await announcement.evaluate((node, previous) => previous.some((el) => el === node), empty)).toBe(true);
    for (const label of actions) {
      const action = story.getByRole('button', { name: label, exact: true });
      await expect(action).toBeDisabled();
      await expect(action).toHaveAccessibleDescription(hint);
    }
  });
}
