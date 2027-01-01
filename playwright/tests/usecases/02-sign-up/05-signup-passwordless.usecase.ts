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
  registration_allowed: true,
  passwordless_registration_allowed: true,
  pkce_enabled: true,
};

// One approval drives both tabs: the decision in the link's tab is what the waiting tab's next poll reads.
let link: EmailedLink;
let linkTab: Page;

usecase({
  id: 'signup-passwordless',
  title: 'Sign up with a magic link',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user types only an email and asks for a link. The user opens the link from the email in a new tab and approves there, and the tab that asked is signed in to the new account.',
  summary: 'A new user types only an email and approves the sign-up from the emailed link in a new tab.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#step-3-decide-whether-a-new-email-may-register',
  config: { app, props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } } },
  mocksFrom: ['passwordless-approval.helpers.ts', 'passwordless-device-approval.spec.ts', 'passwordless-waiting.spec.ts'],
  mocks: async (page, config) => {
    link = await linkSignIn(page, answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.clock.install();
        await page.goto('/web/signup');
        await expect(page.getByRole('button', { name: 'Sign Up with email link', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Ask for a sign-up link',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByRole('button', { name: 'Sign Up with email link', exact: true }).click();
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
      title: 'Approve the sign-up',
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
