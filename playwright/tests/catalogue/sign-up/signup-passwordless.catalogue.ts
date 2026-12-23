import { type EmailedLink, expectSignedInPkce, linkSignIn, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectWaitingWithoutCode, tokens } from '../../passwordless-approval.helpers';

const answer = tokens();

let link: EmailedLink;

catalogueEntry({
  id: 'signup-passwordless',
  title: 'Sign up with a magic link',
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
      },
    },
    {
      title: 'Approve the link from the email, signed in',
      run: async (page) => {
        // The user approves on the page the link opens; the waiting page's next poll reads it.
        link.approved = true;
        await page.clock.runFor(3_100);
        await expectSignedInPkce(page, answer);
      },
    },
  ],
});
