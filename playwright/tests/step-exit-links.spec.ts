import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { button, installApp, openApp, owed } from './cookie-app.helpers';
import { appOrigin } from './email-verification.helpers';
import { screen } from './enrollment-contract.helpers';
import { statusPath } from './enrollment-link-session.helpers';
import { address, expectFactor, factor, mockHosted, mount, submit } from './hosted-page.helpers';
import { mockRoute } from './push-runtime.helpers';
import { mockHostedParent, parent } from './two-factor-parent.helpers';

const context = { state: 'opaque +/= value', keep: 'a&b', redirectto: '/web/done?next=1' };
const identifiers = { email: 'prior@example.com', phone: '+447700900123', username: 'prior_user' };
const stale = {
  challenge_id: 'pending',
  otp: '135790',
  token: 'old-token',
  redirect_url: 'https://old.example.test/',
  error: 'error.otp.incorrect',
  message: 'Old diagnostic',
};
const manual = { type: 'passwordless', challenge_type: 'otp', challenge_id: 'manual', email: identifiers.email };
const parentQuery = { parent_challenge_id: parent };

async function setupReads(page: Page) {
  await mockRoute(page, statusPath, 'GET', () => ({ json: { enabled: false } }));
  await mockRoute(page, '/v2/user/2fa/methods', 'GET', () => ({ json: { registered_methods: [], total_count: 0 } }));
}

async function cancel(page: Page) {
  await expect(screen(page, 'setup-start')).toBeVisible();
  await button(page, 'Cancel').click();
}

async function edit(page: Page) {
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible();
  await page.getByRole('button', { name: /edit|change|^$/i }).click();
}

// Use the standalone setup route so an old error does not replace the
// step with the flow's general redirect error before the person can cancel.
for (const keepContext of [true, false]) {
  test(
    keepContext
      ? 'Cancel keeps the app query and all three identifiers but not the old attempt'
      : 'Cancel leaves no question mark when the entire query belonged to the attempt',
    async ({ page }) => {
      await installApp(page, { json: true });
      await setupReads(page);
      await mockRoute(page, '/auth/login', 'POST', () => ({ json: { ...owed, requires_2fa: true } }));
      const keep: Record<string, string> = keepContext ? { ...context, ...identifiers } : {};
      await openApp(page, 'setup', { ...keep, ...stale });
      await button(page, 'Start session').click();
      await cancel(page);

      await expect(page).toHaveURL((url) => url.origin === appOrigin && url.pathname === '/web/signin');
      const after = new URL(page.url());
      expect([...after.searchParams.entries()].sort()).toEqual(Object.entries(keep).sort());
      if (!keepContext) expect(after.href).toBe(`${appOrigin}/web/signin`);
    },
  );
}

test('editing a manual code address opens sign-up with app context but no identity or old attempt', async ({ page }) => {
  await installApp(page, { json: true });
  await openApp(page, 'manual', {
    ...context,
    ...identifiers,
    ...manual,
    token: stale.token,
    redirect_url: stale.redirect_url,
    message: stale.message,
  });
  await edit(page);
  await expect(page).toHaveURL((url) => url.origin === appOrigin && url.pathname === '/web/signup');
  const after = new URL(page.url()).searchParams;
  for (const [key, value] of Object.entries(context)) expect(after.getAll(key), key).toEqual([value]);
  for (const key of Object.keys({ ...identifiers, ...stale })) expect(after.has(key), key).toBe(false);
});

// A hosted session under an OIDC parent is distinct from cookie delivery.
test('Cancel in hosted second-factor setup preserves the parent request', async ({ page }) => {
  await mockHosted(page);
  await mockHostedParent(page);
  await setupReads(page);
  await mockRoute(page, '/auth/login', 'POST', () => ({ json: factor }));
  await page.goto(address('/signin', parentQuery));
  await submit(page);
  await expectFactor(page);
  // Use browser Back to open setup without losing the pending sign-in on reload.
  const setup = address('/two-factor-setup', parentQuery);
  await page.evaluate((setup) => {
    const current = location.href;
    history.replaceState(history.state, '', setup);
    history.pushState(history.state, '', current);
  }, setup);
  await page.goBack();
  await expect(page).toHaveURL(setup);
  await cancel(page);
  await expect(page).toHaveURL(
    (url) => url.pathname === `${mount}/signin` && url.searchParams.get('parent_challenge_id') === parent,
  );
});

test('editing the hosted manual code address keeps the parent request', async ({ page }) => {
  await mockHosted(page);
  await mockHostedParent(page);
  await page.goto(address('/verify-challenge-otp', { ...parentQuery, ...manual }));
  await edit(page);
  await expect(page).toHaveURL(
    (url) => url.pathname !== `${mount}/verify-challenge-otp` && url.searchParams.get('parent_challenge_id') === parent,
  );
});
