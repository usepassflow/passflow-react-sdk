import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { jwt, password, tokens } from '../../email-verification.helpers';
import { expectAppAt, useGateApp } from '../../sign-in-gate.helpers';

const email = 'mailbox@example.com';
const inviteToken = jwt({ type: 'invite', email, tenant_name: 'My Workspace', inviter_name: 'Nina' });
const answer = tokens();
let registrations: unknown[] = [];

usecase({
  id: 'signup-invitation-join',
  title: 'Sign up from an invitation',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A person with no account opens an invitation link, then the sign-up, whose form names the tenant. The sign-up carries the invitation, so the new user joins the tenant, and the app opens. An app that does not list this flow sends the link on to the hosted page.',
  summary: 'A person with no account opens the invitation, signs up on a form that names the tenant, and joins it.',
  docsSection: 'Tenants',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#what-the-user-sees',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      invite_only_registration: true,
    },
    props: { PassflowProvider: { signInRequired: true, screens: '<passflowScreens>' } },
    url: '<app>/invitation?invite_token=<invite-token>',
    account:
      'has no account yet, and holds an unexpired invitation for the email they sign up with (server src/web/api/registration.go, previewRegistrationInvite)',
  },
  mocksFrom: ['sign-in-gate.spec.ts', 'invitation-flow.spec.ts', 'signup.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    await useGateApp(page);
    registrations = await answerPosts(page, '/auth/register', answer);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the invitation link signed out',
      run: async (page) => {
        await page.goto(`/invitation?invite_token=${inviteToken}`);
        await expect(page.getByRole('heading', { name: 'Sign in to join My Workspace.' })).toBeVisible();
        await expect(page.getByText('Nina invited you. Signing in accepts the invitation.')).toBeVisible();
      },
    },
    {
      title: 'Go to sign-up',
      run: async (page) => {
        await page.getByRole('link', { name: 'Sign Up' }).click();
        await expect(page.getByRole('heading', { name: 'Create your account to join My Workspace.' })).toBeVisible();
        await expect(page.getByText('Nina invited you. Creating your account accepts the invitation.')).toBeVisible();
      },
    },
    {
      title: 'Type the invited email and a password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill(email);
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign up and join',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expectAppAt(page, '/');
        expect(registrations).toEqual([expect.objectContaining({ user: { email, password }, invite_token: inviteToken })]);
      },
    },
  ],
});
