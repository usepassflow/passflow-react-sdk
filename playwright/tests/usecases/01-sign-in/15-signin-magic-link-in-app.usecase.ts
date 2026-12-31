import type { Page } from '@playwright/test';
import { expect } from '../../../fixture';
import { type EmailedLink, linkApproval, linkSignIn, serveApp } from '../../../usecases/mocks';
import { openSecondBrowser, usecase } from '../../../usecases/runner';
import { expectWaitingWithoutCode, OTP, tokens } from '../../passwordless-approval.helpers';
import { expectWithRequest, mockSignInRequests, requestQuery } from '../../server-screens.helpers';
import { expectAppAt, gateAppId, useGateApp } from '../../sign-in-gate.helpers';

const app = {
  auth_strategies: [
    { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
    { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
  ],
  pkce_enabled: true,
  public_client: true,
  redirect_urls: ['<app>/'],
  screens: { hosted_login: true, base_url: '<app>', sign_in: '/signin' },
};
const { parent_challenge_id } = requestQuery();
const emailed = { app_id: gateAppId, challenge_id: 'approval-row', otp: OTP, parent_challenge_id, flow: 'approval' };

let link: EmailedLink;
let otherPage: Page;

usecase({
  id: 'signin-magic-link-in-app',
  title: "Open the emailed link on the app's own address",
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user asks for a sign-in link on the form in the app. The email opens the sign-in address of the app, also in another browser, where the user approves the sign-in. The first browser is then signed in and shows the page the user asked for.',
  summary: 'The link opens the sign-in address of the app, where the user approves, and the first browser goes on.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#change-the-links-in-emails',
  config: {
    app,
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/signin?app_id=<app-id>&challenge_id=<challenge-id>&otp=<code>&parent_challenge_id=<request-id>&flow=approval',
  },
  mocksFrom: [
    'server-screens.spec.ts',
    'server-screens.helpers.ts',
    'passwordless-approval.helpers.ts',
    'passwordless-waiting.spec.ts',
  ],
  mocks: async (page, config) => {
    link = await linkSignIn(page, tokens());
    await useGateApp(page, { screens: null });
    const server = await mockSignInRequests(page);
    // Under a request, the approval answers with the way back to the app.
    await page.route(
      (url) => url.pathname === '/auth/passwordless/status',
      (route) => {
        if (link.approved) return route.fulfill({ json: { redirect_url: server.answer() } });
        link.pendingPolls += 1;
        return route.fulfill({ json: { status: 'pending' } });
      },
    );
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Open a page of the app signed out',
      run: async (page) => {
        await page.clock.install();
        await page.goto('/notes');
        await expectWithRequest(page, '/signin');
        await expect(page.getByRole('button', { name: 'Sign In with email link', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Ask for a sign-in link',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByRole('button', { name: 'Sign In with email link', exact: true }).click();
        await expectWaitingWithoutCode(page);
        await expect.poll(() => link.pendingPolls).toBeGreaterThan(0);
        expect(link.starts).toEqual([expect.objectContaining({ email: 'mailbox@example.com', parent_challenge_id })]);
      },
    },
    {
      title: 'Open the link in another browser',
      run: async (page) => {
        otherPage = await openSecondBrowser(page);
        await linkApproval(otherPage, link);
        await useGateApp(otherPage, { screens: null });
        const server = await mockSignInRequests(otherPage);
        await serveApp(otherPage, app, { public_client: true });
        await otherPage.goto(`/signin?${new URLSearchParams(emailed)}`);
        await expect(otherPage.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
        await expect(otherPage).toHaveURL((url) => url.pathname === '/verify-challenge-otp');
        expect(Object.fromEntries(new URL(otherPage.url()).searchParams)).toEqual(emailed);
        expect(server.starts).toHaveLength(0);
        expect(link.approved).toBe(false);
        return otherPage;
      },
    },
    {
      title: 'Approve in the other browser',
      run: async () => {
        await otherPage.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(
          otherPage.getByText('Approved. Return to the tab that started sign-in. You can close this tab.'),
        ).toBeVisible();
        expect(link.decisions).toEqual([{ challenge_id: 'approval-row', otp: OTP, approve: true }]);
        return otherPage;
      },
    },
    {
      title: 'Return to the first browser, signed in',
      run: async (page) => {
        await page.clock.runFor(3_100);
        await expectAppAt(page, '/notes');
      },
    },
  ],
});
