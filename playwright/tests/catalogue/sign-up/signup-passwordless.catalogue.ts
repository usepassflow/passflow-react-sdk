import { expectSignedInPkce, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import {
  expectWaitingWithoutCode,
  expiresAt,
  MATCH_CODE,
  setupPasswordless,
  tokens,
} from '../../passwordless-approval.helpers';

const answer = tokens();

// What the waiting page's next poll reads: the user opening the emailed link flips it.
let opened = false;
let pendingPolls = 0;

catalogueEntry({
  id: 'signup-passwordless',
  title: 'Sign up without a password',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A new user types only an email and asks for a link. The page waits until the link from the email is opened and approved, then the user is signed in to the new account.',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#step-3-decide-whether-a-new-email-may-register',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
        { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
      ],
      registration_allowed: true,
      passwordless_registration_allowed: true,
      pkce_enabled: true,
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['passwordless-approval.helpers.ts', 'passwordless-waiting.spec.ts', 'signup.spec.ts'],
  mocks: async (page, config) => {
    opened = false;
    pendingPolls = 0;
    await setupPasswordless(page, { magic: true });
    await page.route(
      (url) => url.pathname === '/auth/passwordless/start',
      (route) => route.fulfill({ json: { challenge_id: 'sign-up-row', expires_at: expiresAt, match_code: MATCH_CODE } }),
    );
    await page.route(
      (url) => url.pathname === '/auth/passwordless/status',
      (route) => {
        if (!opened) pendingPolls += 1;
        return route.fulfill({ json: opened ? { status: 'approved', code: 'approved-authz-code' } : { status: 'pending' } });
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
        await expect.poll(() => pendingPolls).toBeGreaterThan(0);
      },
    },
    {
      title: 'Approve the link from the email, signed in',
      run: async (page) => {
        opened = true;
        await page.clock.runFor(3_100);
        await expectSignedInPkce(page, answer);
      },
    },
  ],
});
