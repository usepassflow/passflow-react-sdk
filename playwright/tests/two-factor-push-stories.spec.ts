import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });
for (const theme of themes) {
  for (const [slug, clock, progress] of [
    ['waiting', '1:58', 'Waiting for approval…'],
    ['waiting-last-minute', '0:42', 'Waiting for approval…'],
    ['waiting-no-alternate', '1:58', 'Waiting for approval…'],
    ['verifying', '1:27', 'Finishing sign-in…'],
  ] as const) {
    test(`push ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(
        page,
        'components-loginscreen-two-factor-push--' + slug,
        theme,
        'Two-Factor Authentication',
      );
      await expect(root.getByRole('img', { name: 'Number to enter: 4 8 2 1 9 0' })).toHaveText(/482\s*190/);
      await expect(root.getByRole('timer')).toContainText(clock);
      await expect(root.getByRole('status')).toContainText(progress);
      const other = root.getByRole('button', { name: 'Use another way' });
      if (slug === 'waiting-no-alternate') await expect(other).toHaveCount(0);
      else if (slug === 'verifying') await expect(other).toBeDisabled();
      else await expect(other).toBeEnabled();
    });
  }
  for (const [slug, role, text, action] of [
    ['refused', 'alert', 'Sign-in refused in your other browser', 'Sign in again'],
    ['expired', 'status', 'request expired', 'Send a new request'],
    ['expired-sending', 'status', 'request expired', 'Sending…'],
    ['expired-resend-failed', 'alert', "We couldn't send a new request", 'Send a new request'],
    ['unavailable', null, "Sign-in approvals aren't available right now", 'Use another way'],
    ['failed', 'alert', "We couldn't finish your sign-in", 'Try again'],
    ['rate-limited', 'alert', 'Too many attempts', 'Back to sign in'],
    ['sign-in-over', 'status', 'Your sign-in has ended', 'Sign in again'],
  ] as const) {
    test(`push ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(
        page,
        'components-loginscreen-two-factor-push--' + slug,
        theme,
        'Two-Factor Authentication',
      );
      await expect(role ? root.getByRole(role) : root).toContainText(text);
      const button = root.getByRole('button', { name: action, exact: true });
      if (slug === 'expired-sending') await expect(button).toBeDisabled();
      else await expect(button).toBeEnabled();
    });
  }
  for (const [slug, error] of [
    ['form', ''],
    ['form-filled', ''],
    ['form-no-location', ''],
    ['busy', ''],
    ['wrong-number', 'Wrong number. 2 tries left.'],
    ['wrong-number-last-try', 'Wrong number. 1 try left.'],
    ['answer-failed', "We couldn't send your answer. Try again."],
  ] as const) {
    test(`approval ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(page, 'components-loginscreen-push-approval--' + slug, theme, 'Approve sign-in');
      await expect(root.getByRole('term').first()).toHaveText('Service');
      await expect(root.getByText('Acme Portal', { exact: true })).toBeVisible();
      const location = root.getByText('Lisbon, Portugal', { exact: true });
      if (slug === 'form-no-location') await expect(location).toHaveCount(0);
      else await expect(location).toBeVisible();
      const input = root.getByLabel('Number from the sign-in screen', { exact: true });
      await expect(input).toBeVisible();
      if (slug === 'busy') {
        await expect(input).toBeDisabled();
        await expect(root.getByRole('status')).toContainText('Sending…');
      }
      if (error) await expect(root.getByRole('alert')).toContainText(error);
      if (slug.startsWith('wrong-number')) await expect(input).toHaveAttribute('aria-invalid', 'true');
      const approve = root.getByRole('button', { name: 'Approve', exact: true });
      if (slug === 'form-filled' || slug === 'answer-failed') await expect(approve).toBeEnabled();
      else await expect(approve).toBeDisabled();
    });
  }
  for (const [slug, role, text] of [
    ['loading', 'status', 'Loading…'],
    ['approved', 'status', 'Approved. Go back to your sign-in screen.'],
    ['denied', 'status', "Sign-in refused. If you didn't start it, change your password."],
    ['already-approved', 'status', 'Sign-in already approved.'],
    ['already-refused', 'status', 'Sign-in already refused.'],
    ['already-answered', 'status', 'Sign-in request already answered.'],
    ['expired', 'alert', 'This sign-in request has ended.'],
    [
      'last-try-spent',
      'alert',
      'Wrong number 3 times, so this request has ended. Start the sign-in again on the other device.',
    ],
    ['cannot-approve', null, 'Open this request in the browser where you turned on sign-in approvals.'],
    ['rate-limited', 'alert', 'Too many tries.'],
    ['load-failed', 'alert', "We couldn't load the sign-in request."],
    ['invalid', 'alert', "This link isn't valid."],
  ] as const) {
    test(`approval ${slug} ${theme}`, async ({ page }) => {
      const root = await openPushStory(
        page,
        'components-loginscreen-push-approval--' + slug,
        theme,
        slug === 'loading' ? 'Approve sign-in' : 'Sign-in request',
      );
      await expect(role ? root.getByRole(role) : root).toContainText(text);
      await expect(root.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
    });
  }
}
