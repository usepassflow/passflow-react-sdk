import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

test.use({ viewport: { width: 390, height: 844 } });

const openStory = async (page: Page, name: string) => {
  const id = `components-loginscreen-consent-client--${name}`;
  await page.goto(`http://localhost:6107/iframe.html?id=${id}&viewMode=story&globals=a11y.manual:!true`);
  await waitForStoryRendered(page);
};

const checkPhone = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const { violations } = await auditStory(page);
  expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
};

const receives = (page: Page) => page.getByRole('list', { name: 'This service will receive' });
const emailLabel = 'See your email address';
const email = (page: Page) => page.getByRole('switch', { name: emailLabel, exact: true });
const toggleEmail = (page: Page) => page.getByText(emailLabel, { exact: true }).click();
const hint = 'Turn on at least one permission to continue.';

test('a switch announces its claims only while on', async ({ page }) => {
  await openStory(page, 'claims-under-scopes');
  const row = page.getByTestId('consent-scope-email');
  const items = row.getByRole('list').getByRole('listitem');
  await expect(items).toHaveText(['email', 'email_verified']);
  await expect(email(page)).toHaveAccessibleDescription(/email.*email_verified/s);
  await expect(page.getByRole('switch', { name: 'See your name and profile picture' })).toHaveAccessibleDescription(/name/);
  await expect(page.getByRole('heading', { name: 'This service will receive' })).toBeVisible();
  await expect(receives(page).getByRole('listitem')).toHaveText(['email', 'Your subscription plan']);
  await expect(page.getByRole('switch')).toHaveCount(3);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await checkPhone(page);

  await email(page).press('Space');
  await expect(email(page)).not.toBeChecked();
  await expect(row.getByRole('list')).toHaveCount(0);
  await expect(email(page)).not.toHaveAccessibleDescription(/email_verified/);
  await expect(page.getByText('email_verified', { exact: true })).toBeHidden();
  await expect(receives(page).getByRole('listitem')).toHaveText(['email', 'Your subscription plan']);
  await toggleEmail(page);
  await expect(items).toHaveText(['email', 'email_verified']);
});

test('switches hide only their own copies of a claim', async ({ page }) => {
  await openStory(page, 'claims-same-entry-twice');
  const claim = (scope: string) => page.getByTestId(`consent-scope-${scope}`).getByRole('listitem');
  await expect(claim('email')).toHaveText('email');
  await expect(claim('notes:read')).toHaveText('tenants');
  await expect(claim('notes:write')).toHaveText('tenants');
  await expect(page.getByRole('switch', { name: 'Read notes' })).toHaveAccessibleDescription(/tenants/);
  await toggleEmail(page);
  await page.getByText('Read notes', { exact: true }).click();
  await expect(claim('email')).toHaveCount(0);
  await expect(claim('notes:read')).toHaveCount(0);
  await expect(claim('notes:write')).toHaveText('tenants');
  await expect(receives(page).getByRole('listitem')).toHaveText(['email', 'department']);
});

test('the received list names the selected tenants', async ({ page }) => {
  await openStory(page, 'tenants-received');
  await expect(receives(page).getByRole('listitem')).toHaveText('Only these tenants: acme, globex');
});

test('claims alone wrap without an empty-access notice', async ({ page }) => {
  await openStory(page, 'claims-only');
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(page.getByText(/not requesting access/i)).toHaveCount(0);
  const items = receives(page).getByRole('listitem');
  await expect(items).toHaveText([
    'mcp_session',
    'Your subscription plan',
    /^The plan, seats, billing region/,
    /^claim_x{80}$/,
  ]);
  for (const item of await items.all()) {
    expect(await item.evaluate((line) => line.scrollWidth - line.clientWidth)).toBeLessThanOrEqual(0);
  }
  await checkPhone(page);
});

test('Allow explains why it is disabled until a scope is selected', async ({ page }) => {
  await openStory(page, 'no-scope-on');
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await expect(allow).toBeDisabled();
  await expect(allow).toHaveAccessibleDescription(hint);
  await expect(page.getByText(hint, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Deny', exact: true })).toBeEnabled();
  await toggleEmail(page);
  await expect(allow).toBeEnabled();
  await expect(allow).not.toHaveAccessibleDescription(hint);
  await expect(page.getByText(hint, { exact: true })).toHaveCount(0);
  await toggleEmail(page);
  await expect(allow).toBeDisabled();
});

for (const story of [
  'verified',
  'verified-loopback',
  'unverified',
  'unverified-dynamic',
  'mcp-verified-local-client',
  'mcp-verified-web-client',
  'mcp-unverified-with-warnings',
  'old-server',
]) {
  test(`${story} has no disclosure section or claim sublists`, async ({ page }) => {
    await openStory(page, story);
    await expect(page.getByRole('button', { name: 'Allow', exact: true })).toBeVisible();
    await expect(page.getByText('This service will receive')).toHaveCount(0);
    await expect(receives(page)).toHaveCount(0);
    const scope = story.startsWith('mcp-') || story === 'old-server' ? 'email' : 'profile';
    const row = page.getByTestId(`consent-scope-${scope}`);
    await expect(row).toBeVisible();
    await expect(row.getByRole('list')).toHaveCount(0);
  });
}
