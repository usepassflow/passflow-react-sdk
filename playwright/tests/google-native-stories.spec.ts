import { expect, test } from '@playwright/test';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

// Storybook's own audit stays off: two audits cannot run on one page at once.
const url = (id: string) => `http://localhost:6107/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`;
const two = ['google', 'facebook'];
const many = [...two, 'github', 'microsoft'];
for (const [story, providers, state] of [
  ['two-providers', two, 'ready'],
  ['many-providers', many, 'ready'],
  ['disabled', two, 'disabled'],
  ['google-pending', two, 'pending'],
  ['google-pending-many', many, 'pending'],
] as const) {
  test(`REQ-7 ProvidersBox · ${story} · each provider is named and ${state}`, async ({ page }) => {
    await page.goto(url(`components-providersbox--${story}`));
    await waitForStoryRendered(page);
    const catalog = page.locator('#storybook-root');
    await expect(catalog.getByRole('button')).toHaveCount(providers.length);
    for (const name of providers) {
      const button = catalog.getByRole('button', { name, exact: true });
      if (state === 'ready') await expect(button).toBeEnabled();
      else await expect(button).toBeDisabled();
      if (name === 'google' && state === 'pending') await expect(button).toHaveAttribute('aria-busy', 'true');
      else await expect(button).not.toHaveAttribute('aria-busy', 'true');
    }
    if (state === 'pending') expect((await auditStory(page)).violations).toEqual([]);
  });
}
test('REQ-7 LoginScreen · CredentialsGooglePending · the password submit is disabled but not busy', async ({ page }) => {
  await page.goto(url('components-loginscreen--credentials-google-pending'));
  await waitForStoryRendered(page);
  await expect(page.getByRole('button', { name: 'google' })).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: 'facebook' })).toBeDisabled();
  await expect(page.getByLabel('Email')).toBeDisabled();
  const submit = page.getByRole('button', { name: /^sign in$/i });
  await expect(submit).toBeDisabled();
  await expect(submit).not.toHaveAttribute('aria-busy', 'true');
});
test('REQ-9 LoginScreen · ProvidersOnlyWithError · the refusal is visible', async ({ page }) => {
  await page.goto(url('components-loginscreen--providers-only-with-error'));
  await waitForStoryRendered(page);
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("We couldn't sign you in with Google.");
});
