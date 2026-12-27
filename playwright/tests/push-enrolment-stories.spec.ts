import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
const limitButtons = [
  'Turn off Chrome, macOS, Last seen Dec 3, 2026',
  'Turn off Safari, iOS, Last seen Nov 28, 2026',
  'Turn off Chrome, macOS, Last seen Oct 2, 2026',
] as const;
// The row being turned off says so in its link; the link is locked and carries no spinner.
const limitButtonsTurningOff = [
  limitButtons[0],
  'Turning off… Safari, iOS, Last seen Nov 28, 2026',
  limitButtons[2],
] as const;
for (const theme of themes) {
  for (const [slug, role, text, buttons] of [
    ['checking', 'status', 'Checking this browser…', []],
    ['unsupported', 'status', "This browser doesn't support sign-in approvals.", []],
    ['unavailable', 'status', "Sign-in approvals aren't set up. Contact customer support.", []],
    ['idle', null, 'Approve your sign-ins from this browser.', ['Turn on']],
    [
      'idle-other-app',
      'status',
      'Turning this on stops sign-in approvals for anyone else who uses this browser.',
      ['Turn on'],
    ],
    ['working', null, 'Turning on…', ['Turning on…']],
    ['permission-denied', 'alert', 'This browser blocks notifications for this site.', ['Try again']],
    ['step-up', null, "Confirm it's you to turn on sign-in approvals.", ["Confirm it's you"]],
    ['enrolled', 'status', 'Sign-in approvals are on in this browser.', ['Set up again', 'Turn off']],
    ['turning-off', 'status', 'Sign-in approvals are on in this browser.', ['Set up again', 'Turning off…']],
    ['turn-off-error', 'alert', "We couldn't turn off sign-in approvals.", ['Set up again', 'Turn off']],
    [
      'device-limit',
      'status',
      'The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one.',
      limitButtons,
    ],
    [
      'device-limit-turning-off',
      'status',
      'The sign-in approval screen already opens in 10 browsers, the most allowed.',
      limitButtonsTurningOff,
    ],
    ['device-limit-turn-off-error', 'alert', "We couldn't turn off sign-in approvals.", limitButtons],
    ['device-limit-no-list', 'status', 'The sign-in approval screen already opens in 10 browsers, the most allowed.', []],
    ['error-retry', 'alert', "We couldn't turn on sign-in approvals.", ['Try again']],
    ['error-no-retry', 'alert', "We couldn't turn on sign-in approvals in this browser.", []],
    ['framed', null, 'Approve your sign-ins from this browser.', ['Turn on']],
  ] as const) {
    test(`enrolment ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(page, 'components-pushenrolment--' + slug, theme, 'Sign-in approvals');
      await expect(role ? root.getByRole(role) : root).toContainText(text);
      await expect(root.getByRole('button')).toHaveCount(buttons.length);
      for (const name of buttons) {
        const action = root.getByRole('button', { name, exact: true });
        if (slug === 'device-limit-turning-off') {
          await expect(action).toBeDisabled();
          await expect(action).not.toHaveAttribute('aria-busy');
        } else if (name.endsWith('…')) {
          await expect(action).toHaveAttribute('aria-busy', 'true');
        } else if (slug === 'turning-off') {
          await expect(action).toBeDisabled();
        } else {
          await expect(action).toBeEnabled();
        }
      }
    });
  }
}
