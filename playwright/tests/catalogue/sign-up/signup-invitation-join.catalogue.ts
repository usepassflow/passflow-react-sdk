import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn, jwt, password, tokens } from '../../email-verification.helpers';

const email = 'mailbox@example.com';
const inviteToken = jwt({ type: 'invite', email, tenant_name: 'My Workspace', inviter_name: 'Alex Morgan' });
const answer = tokens();
let registrations: unknown[] = [];

catalogueEntry({
  id: 'signup-invitation-join',
  title: 'Join a tenant from an invitation',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'A person with no account opens an invitation link. The page leads to sign-in, then to a sign-up form that names the tenant. The sign-up carries the invitation, so the new user joins the tenant.',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#step-2-let-the-user-accept',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      invite_only_registration: true,
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
    url: '<app>/web/invitation?invite_token=<invite-token>',
    account:
      'has no account yet, and holds an unexpired invitation for the email they sign up with (server src/web/api/registration.go, previewRegistrationInvite)',
  },
  mocksFrom: ['invitation-flow.spec.ts', 'signup.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    registrations = [];
    await page.route(
      (url) => url.pathname === '/auth/register',
      (route) => {
        registrations.push(route.request().postDataJSON());
        return route.fulfill({ json: answer });
      },
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the invitation link signed out',
      run: async (page) => {
        await page.goto(`/web/invitation?invite_token=${inviteToken}`);
        await expect(page.getByRole('heading', { name: 'Sign in to join My Workspace.' })).toBeVisible();
      },
    },
    {
      title: 'Go to sign-up',
      run: async (page) => {
        await page.getByRole('link', { name: 'Sign Up' }).click();
        await expect(page.getByRole('heading', { name: 'Create your account to join My Workspace.' })).toBeVisible();
        await expect(page.getByText('Alex Morgan invited you. Creating your account accepts the invitation.')).toBeVisible();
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
        await expectSignedIn(page, answer);
        expect(registrations).toEqual([expect.objectContaining({ invite_token: inviteToken })]);
      },
    },
  ],
});
