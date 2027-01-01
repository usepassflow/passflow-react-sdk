import type { Page } from '@playwright/test';
import { expect } from '../../../fixture';
import { type EmailedLink, expectSignedInPkce, linkApproval, linkSignIn, serveApp } from '../../../usecases/mocks';
import { openSecondBrowser, usecase } from '../../../usecases/runner';
import { approvalUrl, expectWaitingWithoutCode, OTP, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();
const app = {
  auth_strategies: [
    { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
    { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
  ],
  pkce_enabled: true,
};

// One approval drives both browsers: the second one's decision is what the first one's next poll reads.
let link: EmailedLink;
let otherPage: Page;

usecase({
  id: 'signin-magic-link-other-browser',
  title: 'Approve a magic link in another browser',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user asks for a sign-in link in one browser and opens it in another. The other browser approves the sign-in, and the first one is signed in.',
  summary: 'The user opens the emailed link in a second browser, approves there, and the first browser is signed in.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#how-it-works',
  config: { app, props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } } },
  mocksFrom: ['passwordless-approval.helpers.ts', 'passwordless-device-approval.spec.ts', 'passwordless-waiting.spec.ts'],
  mocks: async (page, config) => {
    link = await linkSignIn(page, answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.clock.install();
        await page.goto('/web/signin');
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
        expect(link.starts).toEqual([expect.objectContaining({ email: 'mailbox@example.com', challenge_type: 'magic_link' })]);
      },
    },
    {
      title: 'Open the link in another browser',
      run: async (page) => {
        otherPage = await openSecondBrowser(page);
        await linkApproval(otherPage, link);
        await serveApp(otherPage, app);
        await otherPage.goto(approvalUrl());
        await expect(otherPage.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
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
        await expectSignedInPkce(page, answer);
        expect(link.exchanges).toEqual([expect.objectContaining({ authz_code: 'approved-authz-code' })]);
      },
    },
  ],
});
