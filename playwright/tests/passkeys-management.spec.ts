import { expect, test } from '../fixture';
import { appOrigin, errorBody, jwt } from './email-verification.helpers';
import { setupKeyApp } from './security-keys.helpers';

for (const setting of ['off', 'sign_in', 'second_factor', undefined] as const) {
  test(`REQ-3 /passkeys reads and shows Security keys only when allowed: ${setting ?? 'omitted'}`, async ({ page }) => {
    await setupKeyApp(page, setting);
    await page.addInitScript(({ access, refresh, id }) => {
      localStorage.setItem('access', access);
      localStorage.setItem('refresh', refresh);
      localStorage.setItem('id_token', id);
    }, {
      access: jwt({ type: 'access', aud: ['test_app_id'], email: 'owner@example.com' }),
      refresh: jwt({ type: 'refresh' }),
      id: jwt({ type: 'id_token', email: 'owner@example.com' }),
    });
    const reads: string[] = [];
    // Use a refused read as a settled state. The setting, not the result of fetching keys, owns visibility.
    await page.route(/\/user\/(passkey|webauthn)(?:\?.*)?$/, (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === 'GET') reads.push(path);
      return route.fulfill({ status: 403, json: errorBody('error.denied', 'Private server detail', 403, path) });
    });
    await page.goto(appOrigin + '/passkeys');
    const security = page.getByRole('heading', { name: 'Security keys', exact: true });
    if (setting === 'off') {
      await expect(page.getByRole('heading', { name: 'Passkeys', exact: true })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveText('Could not load your keys. Try again later.');
      await expect(security).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Add a Security Key' })).toHaveCount(0);
      expect(reads.some((path) => path.endsWith('/user/webauthn'))).toBe(false);
    } else {
      await expect(page.getByRole('heading', { name: 'Passkeys', exact: true })).toBeVisible();
      await expect(security).toBeVisible();
      await expect(page.getByRole('region', { name: 'Security keys' }).getByRole('alert'))
        .toHaveText('Could not load your keys. Try again later.');
      expect(reads.some((path) => path.endsWith('/user/webauthn'))).toBe(true);
    }
    expect(reads.some((path) => path.endsWith('/user/passkey'))).toBe(true);
  });
}
