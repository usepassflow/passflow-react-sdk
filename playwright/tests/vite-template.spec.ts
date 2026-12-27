import type { Locator, Page } from '@playwright/test';
import { grace, tenantId } from '../../src/test/tenant-members-fixtures';
import { expect, test } from '../fixture';
import { appOrigin } from './email-verification.helpers';
import { mockGateServer, signInForm, useGateApp } from './sign-in-gate.helpers';
import { membersUrl, region, tenantServer } from './tenant-members.helpers';
import { viteTemplateCss } from './vite-template.helpers';

// An app made from the stock Vite template centres its root and styles every h1 and h2.

const graceRow = (page: Page) => page.getByTestId(`tenant-members-row-${grace.id}`);
const addTemplate = (page: Page) => page.addStyleTag({ content: viteTemplateCss() });

const expectTitle = async (title: Locator) => {
  await expect(title).toHaveCSS('letter-spacing', 'normal');
  await expect(title).toHaveCSS('margin', '0px');
  await expect(title).toHaveCSS('font-weight', '700');
  await expect(title).toHaveCSS('color', 'rgb(30, 30, 30)');
};

const expectMembersAtStart = async (card: Locator) => {
  for (const part of [
    card.getByRole('heading', { name: 'Invite someone' }),
    card.getByText('Role', { exact: true }),
    card.getByTestId(`tenant-members-row-${grace.id}`).getByText('Grace Hopper', { exact: true }),
  ]) {
    await expect(part).toHaveCSS('text-align', 'start');
  }
  await expect(card.getByRole('heading', { name: 'Invite someone' })).toHaveCSS('letter-spacing', 'normal');
};

test('the members page keeps its own title and its left edge', async ({ page }) => {
  await tenantServer(page);
  await page.goto(membersUrl);
  await expect(graceRow(page)).toBeVisible();
  await addTemplate(page);
  const title = page.getByRole('heading', { name: 'Members', exact: true, level: 1 });
  await expectTitle(title);
  await expect(title).toHaveCSS('text-align', 'center');
  await expectMembersAtStart(region(page));
});

test('the members card in a page of the app keeps its own title and its left edge', async ({ page }) => {
  await tenantServer(page);
  await page.goto(`${appOrigin}/tenant-members/in-page?tenant_id=${tenantId}`);
  await expect(graceRow(page)).toBeVisible();
  await addTemplate(page);
  const card = region(page, `Members of ${tenantId}`);
  const title = card.getByRole('heading', { level: 2 });
  await expectTitle(title);
  await expect(title).toHaveCSS('text-align', 'start');
  await expectMembersAtStart(card);
});

test('the sign-in keeps its own title', async ({ page }) => {
  await mockGateServer(page);
  await useGateApp(page);
  await page.goto('/notes');
  await expect(signInForm(page)).toBeVisible();
  await addTemplate(page);
  await expectTitle(page.getByRole('heading', { level: 1 }));
});
