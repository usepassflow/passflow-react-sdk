import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin, jwt, password, tokens } from './email-verification.helpers';
import { waitForRequestsSoFar } from './network.helpers';

// A link from an email carries a token that works once. When its flow has ended, Back must not open that address again:
// the page would send the token a second time by itself.
const SECRET = /[?&](token|invite_token|otp)=/;
const strategies = [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }];

/** Opens the app page at a screen of its flow, from another page, and records what is sent to sign in. */
const openLink = async (page: Page, router: string, screen: string, params: Record<string, string>, to?: string) => {
  const sent: string[] = [];
  await page.route('**/before', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Before</h1>' }));
  await page.route('**/app/settings', (route) =>
    route.fulfill({ json: { type: 'web', active: true, pkce_enabled: true, auth_strategies: strategies, defaults: {} } }),
  );
  await page.route('**/auth/redirect/check', (route) =>
    route.fulfill({ json: { redirect_url: route.request().postDataJSON().redirect_url } }),
  );
  for (const path of ['/auth/password/change', '/auth/login', '/auth/register']) {
    await page.route('**' + path, (route) => {
      sent.push(path);
      return route.fulfill({ json: tokens() });
    });
  }
  // The server answers a link with the address it was asked for.
  await page.route('**/auth/passwordless/complete', (route) => {
    sent.push('/auth/passwordless/complete');
    return route.fulfill({ json: { ...tokens(), redirect_url: to ?? `${appOrigin}/in-app` } });
  });
  await page.goto('/before');
  const own = new URLSearchParams({ router, ...(to && { to }) });
  const query = new URLSearchParams(params);
  await page.goto(router === 'hash' ? `/in-app?${own}#${screen}?${query}` : `/in-app${screen}?${own}&${query}`);
  return sent;
};

const invite_token = jwt({ type: 'invite', tenant_name: 'My Workspace', inviter_name: 'Alex Morgan' });
const links = {
  'password reset': {
    screen: '/password/reset',
    params: { token: jwt({ type: 'reset', email: 'mailbox@example.com' }) },
    finish: async (page: Page) => {
      await page.getByLabel('New password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Save new password' }).click();
    },
  },
  invitation: {
    screen: '/invitation',
    params: { invite_token },
    finish: async (page: Page) => {
      await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    },
  },
  'sign-in': {
    screen: '/verify-challenge-otp',
    params: { app_id: 'test_app_id', challenge_id: 'row-1', otp: '613907' },
    // The opened link signs in by itself.
    finish: async () => {},
  },
};

for (const router of ['browser', 'hash']) {
  // With no `to` the flow ends at the full address of the page, which a hash flow loads.
  for (const to of ['/in-app/home', undefined]) {
    for (const [name, link] of Object.entries(links)) {
      test(`${router} router, ending at ${to ?? 'a full address'}: Back after a used ${name} link does not open it again`, async ({
        page,
      }) => {
        const sent = await openLink(page, router, link.screen, link.params, to);
        await link.finish(page);
        await expect(page.getByRole('button', { name: /mailbox@example\.com/ })).toBeVisible();
        await expect(page).not.toHaveURL(SECRET);
        // Here the sign-in ends with a page load, and the used invitation leaves the address before that load is over.
        if (router === 'hash' && !to) await expect(page).toHaveURL('/in-app');
        expect(sent).toHaveLength(1);

        await page.goBack();

        await expect(page).toHaveURL('/before');
        await waitForRequestsSoFar(page);
        expect(sent).toHaveLength(1);
      });
    }
  }

  for (const reloads of [false, true]) {
    test(`${router} router: after an invited sign-up${reloads ? ' on a reloaded form' : ''}, Back and Forward do not open the used invitation`, async ({
      page,
    }) => {
      const sent = await openLink(page, router, '/invitation', { invite_token }, '/in-app/home');
      await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
      const signUp = page.getByRole('button', { name: 'Sign Up', exact: true });
      await expect(signUp).toBeVisible();
      if (reloads) await page.reload();
      await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
      await page.getByLabel('Password', { exact: true }).fill(password);
      await signUp.click();
      await expect(page.getByRole('button', { name: /mailbox@example\.com/ })).toBeVisible();
      await expect(page).not.toHaveURL(SECRET);

      const seen: string[] = [];
      for (const move of ['goBack', 'goForward'] as const) {
        for (let from = ''; from !== page.url() && seen.length < 10; ) {
          from = page.url();
          await page[move]();
          seen.push(page.url());
          if (page.url().endsWith('/before')) break;
        }
      }
      expect(seen).toContain(`${appOrigin}/before`);
      expect(seen.filter((url) => SECRET.test(url))).toEqual([]);
      await waitForRequestsSoFar(page);
      expect(sent).toEqual(['/auth/register']);
    });
  }

  test(`${router} router: Back from the sign-up form of an unused invitation opens its sign-in form`, async ({ page }) => {
    await openLink(page, router, '/invitation', { invite_token }, '/in-app/home');
    await page.getByRole('link', { name: 'Sign Up', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();

    await page.goBack();

    await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/signin\\?.*invite_token=${invite_token.replaceAll('.', '\\.')}`));
  });

  test(`${router} router: Back from the sign-in form of an invitation leaves, and a reload keeps the invitation`, async ({
    page,
  }) => {
    const sent = await openLink(page, router, '/invitation', { invite_token }, '/in-app/home');
    const form = page.getByLabel('Password', { exact: true });
    await expect(form).toBeVisible();

    await page.reload();
    await expect(form).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/signin\\?.*invite_token=${invite_token.replaceAll('.', '\\.')}`));

    await page.goBack();
    await expect(page).toHaveURL('/before');
    expect(sent).toEqual([]);
  });
}
