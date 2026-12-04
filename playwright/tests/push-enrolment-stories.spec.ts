import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
for (const theme of themes) {
  for (const [slug, role, text, button] of [
    ['checking', 'status', 'Checking this browser…', null],
    ['unsupported', 'status', "This browser can't receive sign-in requests.", null],
    ['unavailable', 'status', "Sign-in approvals aren't turned on for this app.", null],
    ['idle', null, 'Get a notification in this browser', 'Turn on'],
    ['working', null, 'Turning on…', 'Turning on…'],
    ['permission-denied', 'alert', 'Notifications are blocked for this site.', 'Try again'],
    ['step-up', null, "Confirm it's you to turn on sign-in approvals.", "Confirm it's you"],
    ['enrolled', 'status', 'This browser gets sign-in requests.', 'Turn on again'],
    ['device-limit', 'status', 'Sign-in approvals are on in 10 browsers', null],
    ['error-retry', 'alert', "We couldn't turn on sign-in approvals.", 'Try again'],
    ['error-no-retry', 'alert', "This browser can't be set up for sign-in approvals.", null],
  ] as const) {
    test(`REQ-7 enrolment ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(page, 'components-pushenrolment--' + slug, theme, 'Sign-in approvals');
      await expect(role ? root.getByRole(role) : root).toContainText(text);
      await expect(root.getByRole('button')).toHaveCount(button ? 1 : 0);
      if (button) {
        const action = root.getByRole('button', { name: button, exact: true });
        if (slug === 'working') await expect(action).toHaveAttribute('aria-busy', 'true');
        else await expect(action).toBeEnabled();
      }
    });
  }
}
