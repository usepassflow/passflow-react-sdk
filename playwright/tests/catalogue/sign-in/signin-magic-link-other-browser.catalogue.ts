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

// One approval drives both browsers: the second one's decision is what the first one's next poll reads.
let decided: 'pending' | 'approved' = 'pending';
let pendingPolls = 0;
let otherPage: Page;

catalogueEntry({
  id: 'signin-magic-link-other-browser',
  title: 'Approve a magic-link sign-in on another browser',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The user asks for a sign-in link in one browser and opens it in another. The other browser approves the sign-in, and the first one is signed in.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#approve-a-sign-in-on-another-browser',
  config: { app, props: { PassflowFlow: { pathPrefix: '/web' } } },
  mocksFrom: [
    'passwordless-approval.helpers.ts',
    'passwordless-device-approval.spec.ts',
    'passwordless-waiting.spec.ts',
  ],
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
      title: 'Open the link in another browser',
      run: async (page) => {
        const browser = page.context().browser();
        if (!browser) throw new Error('The page has no browser to open a second context in');
        const otherBrowser = await browser.newContext({
          locale: 'en-US',
          timezoneId: 'UTC',
          viewport: { width: 715, height: 900 },
        });
        otherPage = await otherBrowser.newPage();
        await otherPage.emulateMedia({ reducedMotion: 'reduce' });
        await setupPasswordless(otherPage, { magic: true });
        await otherPage.route(
          (url) => url.pathname === '/auth/passwordless/approval/info',
          (route) => route.fulfill({ json: info() }),
        );
        await otherPage.route(
          (url) => url.pathname === '/auth/passwordless/approval/decide',
          (route) => {
            decided = 'approved';
            return route.fulfill({ json: { state: 'approved' } });
          },
        );
        await serveApp(otherPage, app);
        await otherPage.goto(approvalUrl());
        await expect(otherPage.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
        expect(decided).toBe('pending');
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
        return otherPage;
      },
    },
    {
      title: 'Return to the first browser, signed in',
      run: async (page) => {
        await otherPage.context().close();
        await page.clock.runFor(3_100);
        await expectSignedInPkce(page, answer);
      },
    },
  ],
});
