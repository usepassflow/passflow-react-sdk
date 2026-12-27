import path from 'node:path';
import { expect, test } from '../fixture';

test('"Sign-in stopped" is ready for Enter: Try again has the focus and opens the code form', async ({ page }) => {
  await page.route('**/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/passflow-settings.json') }),
  );
  await page.route('**/app/settings', (route) =>
    route.fulfill({ path: path.join(__dirname, './responses/app-settings.json') }),
  );
  await page.route('**/oidc/device/info?**', (route) =>
    route.fulfill({ status: 500, json: { error: 'server_error', error_description: 'unavailable' } }),
  );

  await page.goto('http://localhost:5173/device?user_code=WDJB-MJHT');
  await expect(page.getByRole('heading', { name: 'Sign-in stopped' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
});
