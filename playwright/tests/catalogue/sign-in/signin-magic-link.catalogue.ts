import type { Page } from '@playwright/test';
import { expectSignedInPkce, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import {
  approvalUrl,
  expectWaitingWithoutCode,
  expiresAt,
  info,
  MATCH_CODE,
  setupPasswordless,
  tokens,
} from '../../passwordless-approval.helpers';

const answer = tokens();
const app = {
  auth_strategies: [
    { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
    { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
  ],
  pkce_enabled: true,
};

// One approval drives both tabs: the decision in the link's tab is what the waiting tab's next poll reads.
let decided: 'pending' | 'approved' = 'pending';
let pendingPolls = 0;
let linkTab: Page;

catalogueEntry({
  id: 'signin-magic-link',
  title: 'Sign in with a magic link',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user asks for a sign-in link by email and opens it in a new tab of the same browser. The user approves the sign-in there, and the tab that asked is signed in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links',
  config: { app, props: { PassflowFlow: { pathPrefix: '/web' } } },
  mocksFrom: ['passwordless-approval.helpers.ts', 'passwordless-device-approval.spec.ts', 'passwordless-waiting.spec.ts'],
  mocks: async (page, config) => {
    decided = 'pending';
    pendingPolls = 0;
    await setupPasswordless(page, { magic: true });
    await page.route(
      (url) => url.pathname === '/auth/passwordless/start',
      (route) => route.fulfill({ json: { challenge_id: 'approval-row', expires_at: expiresAt, match_code: MATCH_CODE } }),
    );
    await page.route(
      (url) => url.pathname === '/auth/passwordless/status',
      (route) => {
        if (decided === 'pending') pendingPolls += 1;
        return route.fulfill({
          json: decided === 'approved' ? { status: 'approved', code: 'approved-authz-code' } : { status: 'pending' },
        });
      },
    );
    await page.route(
      (url) => url.pathname === '/auth/pkce_exchange',
      (route) => route.fulfill({ json: answer }),
    );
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
        await expect.poll(() => pendingPolls).toBeGreaterThan(0);
      },
    },
    {
      title: 'Open the link from the email in a new tab',
      run: async (page) => {
        linkTab = await page.context().newPage();
        await linkTab.emulateMedia({ reducedMotion: 'reduce' });
        await setupPasswordless(linkTab, { magic: true });
        await linkTab.route(
          (url) => url.pathname === '/auth/passwordless/approval/info',
          (route) => route.fulfill({ json: info() }),
        );
        await linkTab.route(
          (url) => url.pathname === '/auth/passwordless/approval/decide',
          (route) => {
            decided = 'approved';
            return route.fulfill({ json: { state: 'approved' } });
          },
        );
        await serveApp(linkTab, app);
        await linkTab.goto(approvalUrl());
        await expect(linkTab.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
        expect(decided).toBe('pending');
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
        return linkTab;
      },
    },
    {
      title: 'Return to the first tab, signed in',
      run: async (page) => {
        await linkTab.close();
        await page.clock.runFor(3_100);
        await expectSignedInPkce(page, answer);
      },
    },
  ],
});
