import { expect, test } from '../fixture';
import { appOrigin, jwt } from './email-verification.helpers';
import { mockGateServer, signInForm, useGateApp } from './sign-in-gate.helpers';
import { region, serverLink, tenantServer } from './tenant-members.helpers';

// With no `invitationUrl`, the link of a tenant's member list opens the invitation screen that the provider itself shows.

test('an invitation link opens in an app whose sign-in screens have a prefix', async ({ page, browser }) => {
  const token = jwt({ type: 'invite', email: 'ada@example.test', tenant_name: 'My Workspace' });
  await tenantServer(page, { answers: { 'POST /user/invite': { json: { link: serverLink(token), token } } } });
  await useGateApp(page, { pathPrefix: '/app', redirectUrl: '/app/' });
  await page.goto('/app/members');
  await region(page).getByRole('button', { name: 'Invite' }).click();
  const link = region(page).getByTestId('tenant-members-link');
  await expect(link).toHaveText(`${appOrigin}/app/invitation?invite_token=${token}`);

  const context = await browser.newContext();
  const invited = await context.newPage();
  await mockGateServer(invited);
  await useGateApp(invited, { pathPrefix: '/app', redirectUrl: '/app/' });
  await invited.goto((await link.textContent()) ?? '');
  await expect(invited.getByRole('heading', { name: 'Sign in to join My Workspace.' })).toBeVisible();
  await expect(signInForm(invited)).toBeVisible();
  await expect(invited).toHaveURL((url) => url.pathname === '/app/signin' && url.searchParams.get('invite_token') === token);
  await context.close();
});

test('an invitation link is the hosted one where the app has no invitation screen', async ({ page }) => {
  const token = jwt({ type: 'invite', email: 'ada@example.test' });
  await tenantServer(page, { answers: { 'POST /user/invite': { json: { link: serverLink(token), token } } } });
  await useGateApp(page, { screens: { signIn: 'ours' } });
  await page.goto('/members');
  await region(page).getByRole('button', { name: 'Invite' }).click();
  await expect(region(page).getByTestId('tenant-members-link')).toHaveText(serverLink(token));
});
