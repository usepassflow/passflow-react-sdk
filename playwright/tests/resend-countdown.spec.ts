import { expect, test } from '../fixture';

const storybookUrl = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const story = 'components-loginscreen-two-factor-sent-code--email-code-sent';

// The clock stands still from the moment the story mounts, so the countdown starts at exactly 30 seconds.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto(`${storybookUrl}/iframe.html?id=${story}&viewMode=story`);
  // Not the story helper: it polls on animation frames, which the paused clock holds back too.
  await expect(page.getByRole('button', { name: 'Send a new code' })).toBeVisible();
});

test('one jump of the clock moves the resend countdown by the whole jump', async ({ page }) => {
  const resend = page.getByRole('button', { name: 'Send a new code' });
  await expect(resend).toContainText('(30)');

  // Timers that come due during the jump run at most once: a countdown that counts its own ticks would lag behind.
  await page.clock.fastForward(12_000);
  await expect(resend).toContainText('(18)');
  await expect(resend).toHaveAttribute('aria-disabled', 'true');

  await page.clock.fastForward(18_000);
  await expect(resend).not.toContainText('(');
  await expect(resend).toHaveAttribute('aria-disabled', 'false');
});
