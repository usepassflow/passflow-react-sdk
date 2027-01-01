import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, password, tokens } from '../../email-verification.helpers';

const answer = tokens();
let registrations: { create_tenant?: boolean }[] = [];

usecase({
  id: 'signup-create-tenant',
  title: 'A tenant of their own for every new user',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'With this setting the server creates a tenant for every new user, who becomes its owner. Nothing on the screen changes, and the sign-up request does not ask for a tenant.',
  summary: 'The sign-up looks the same, and Passflow makes each new user the owner of a new tenant.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/registration-policy#give-each-new-user-a-tenant-of-their-own',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      create_tenant_on_registration: 'always',
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['signup.spec.ts', 'email-verification.helpers.ts'],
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
      title: 'Open the sign-up form',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign up without asking for a tenant',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expectSignedIn(page, answer);
        expect(registrations).toEqual([expect.objectContaining({ user: { email: 'mailbox@example.com', password } })]);
        expect(registrations[0]?.create_tenant).not.toBe(true);
      },
    },
  ],
});
