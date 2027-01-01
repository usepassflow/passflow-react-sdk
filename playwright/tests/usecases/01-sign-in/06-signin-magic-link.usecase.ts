import type { Page } from '@playwright/test';
import { expect } from '../../../fixture';
import { type EmailedLink, expectSignedInPkce, linkApproval, linkSignIn, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { approvalUrl, expectWaitingWithoutCode, OTP, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();
const app = {
  auth_strategies: [
    { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
    { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
  ],
  pkce_enabled: true,
};

// One approval drives both tabs: the decision in the link's tab is what the waiting tab's next poll reads.
let link: EmailedLink;
let linkTab: Page;

usecase({
  id: 'signin-magic-link',
  title: 'Sign in with a magic link',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user asks for a sign-in link by email and opens it in a new tab of the same browser. The user approves the sign-in there, and the tab that asked is signed in.',
  summary: 'The user opens the emailed link in a new tab, approves the sign-in there, and the first tab is signed in.',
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
      title: 'Open the link from the email in a new tab',
      run: async (page) => {
        linkTab = await page.context().newPage();
        await linkTab.emulateMedia({ reducedMotion: 'reduce' });
        await linkApproval(linkTab, link);
        await serveApp(linkTab, app);
        await linkTab.goto(approvalUrl());
        await expect(linkTab.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
        expect(link.approved).toBe(false);
        return linkTab;
      },
    },
    {
      title: 'Approve the sign-in',
      run: async () => {
        await linkTab.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(
          linkTab.getByText('Approved. Return to the tab that started sign-in. You can close this tab.'),
        ).toBeVisible();
        expect(link.decisions).toEqual([{ challenge_id: 'approval-row', otp: OTP, approve: true }]);
        return linkTab;
      },
    },
    {
      title: 'Return to the first tab, signed in',
      run: async (page) => {
        await linkTab.close();
        await page.clock.runFor(3_100);
        await expectSignedInPkce(page, answer);
        expect(link.exchanges).toEqual([expect.objectContaining({ authz_code: 'approved-authz-code' })]);
      },
    },
  ],
});
