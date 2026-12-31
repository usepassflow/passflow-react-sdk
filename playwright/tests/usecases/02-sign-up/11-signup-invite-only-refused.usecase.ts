import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { errorBody, password } from '../../email-verification.helpers';

let registrations: unknown[] = [];

usecase({
  id: 'signup-invite-only-refused',
  title: 'Sign-up refused without an invitation',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'The app takes invited people only. The sign-up form still shows, the server refuses a sign-up with no invitation, and the form says that an invitation is needed.',
  summary: 'The app takes invited people only, so the form says an invitation is needed.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/registration-policy#close-sign-up-or-make-it-invite-only',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: true,
      invite_only_registration: true,
    },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['signup.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    registrations = await answerPosts(
      page,
      '/auth/register',
      errorBody(
        'error.app.registration.by.invitation.only',
        'registration is allowed by invitation only',
        403,
        '/auth/register',
      ),
      403,
    );
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-up form without an invitation',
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
      title: 'Sign up and get refused',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
        await expect(page.getByRole('alert')).toHaveText('You need an invitation to create an account here.');
        expect(new URL(page.url()).pathname).toBe('/web/signup');
        expect(registrations).toEqual([
          expect.objectContaining({ user: expect.objectContaining({ email: 'mailbox@example.com', password }) }),
        ]);
      },
    },
  ],
});
