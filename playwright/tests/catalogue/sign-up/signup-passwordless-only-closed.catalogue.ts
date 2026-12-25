import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';

catalogueEntry({
  id: 'signup-passwordless-only-closed',
  title: 'Sign-up closed: no password on a passwordless app',
  surface: 'sdk',
  family: 'sign-up',
  description:
    'The app signs users in with passkeys and email links only, and new accounts may not be passwordless. No way to sign up is left, so the sign-in form has no Sign Up link and the sign-up page says that the app creates no accounts.',
  docs: 'https://docs.usepassflow.com/guides/authentication/magic-links#step-3-decide-whether-a-new-email-may-register',
  config: {
    app: {
      auth_strategies: [
        { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } },
        { type: 'passkey', strategy: {} },
      ],
      registration_allowed: true,
      passwordless_registration_allowed: false,
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['registration-flags.spec.ts'],
  mocks: async (page, config) => {
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form, which offers no sign-up',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveCount(0);
      },
    },
    {
      title: 'Open the sign-up page directly',
      run: async (page) => {
        await page.goto('/web/signup');
        await expect(page.getByTestId('sign-up-closed')).toContainText('This app does not create new accounts');
        await expect(page.getByRole('textbox')).toHaveCount(0);
        await expect(page.getByRole('button', { name: /^Sign Up/ })).toHaveCount(0);
      },
    },
  ],
});
