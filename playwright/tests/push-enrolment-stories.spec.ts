import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
for (const theme of themes) {
  for (const [slug, role, text, buttons] of [
    ['checking', 'status', 'Checking this browser…', []],
    ['unsupported', 'status', "This browser can't receive sign-in requests.", []],
    ['unavailable', 'status', "Sign-in approvals aren't turned on for this app.", []],
    ['idle', null, 'Get a notification in this browser', ['Turn on']],
    ['working', null, 'Turning on…', ['Turning on…']],
    ['permission-denied', 'alert', 'Notifications are blocked for this site.', ['Try again']],
    ['step-up', null, "Confirm it's you to turn on sign-in approvals.", ["Confirm it's you"]],
    ['enrolled', 'status', 'This browser gets sign-in requests.', ['Turn on again', 'Turn off']],
    ['turning-off', 'status', 'This browser gets sign-in requests.', ['Turn on again', 'Turning off…']],
    ['turn-off-error', 'alert', "We couldn't turn off sign-in approvals.", ['Turn on again', 'Turn off']],
    [
      'device-limit',
      'status',
      'Sign-in approvals are on in 10 browsers',
      ['Turn off Chrome, macOS', 'Turn off Safari, iOS', 'Turn off Firefox, Windows'],
    ],
    [
      'device-limit-turning-off',
      'status',
      'Sign-in approvals are on in 10 browsers',
      ['Turn off Chrome, macOS', 'Turn off Safari, iOS', 'Turn off Firefox, Windows'],
    ],
    [
      'device-limit-turn-off-error',
      'alert',
      "We couldn't turn off sign-in approvals.",
      ['Turn off Chrome, macOS', 'Turn off Safari, iOS', 'Turn off Firefox, Windows'],
    ],
    ['device-limit-no-list', 'status', 'Sign-in approvals are on in 10 browsers', []],
    ['error-retry', 'alert', "We couldn't turn on sign-in approvals.", ['Try again']],
    ['error-no-retry', 'alert', "This browser can't be set up for sign-in approvals.", []],
  ] as const) {
    test(`enrolment ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(page, 'components-pushenrolment--' + slug, theme, 'Sign-in approvals');
      await expect(role ? root.getByRole(role) : root).toContainText(text);
      await expect(root.getByRole('button')).toHaveCount(buttons.length);
      for (const name of buttons) {
        const action = root.getByRole('button', { name, exact: true });
        if (name.endsWith('…') || (slug === 'device-limit-turning-off' && name === 'Turn off Safari, iOS')) {
          await expect(action).toHaveAttribute('aria-busy', 'true');
        } else if (slug === 'turning-off' || slug === 'device-limit-turning-off') {
          await expect(action).toBeDisabled();
        } else {
          await expect(action).toBeEnabled();
        }
      }
    });
  }
}
