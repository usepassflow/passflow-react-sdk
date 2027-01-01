import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';

const appId = 'test_app_id';

usecase({
  id: 'signup-registration-off',
  title: 'Sign-up turned off',
  surface: 'hosted',
  family: 'sign-up',
  description:
    'The app accepts no new registrations. The sign-in form has no Sign Up link, and the sign-up page says so and leads back to sign-in. The server also refuses any sign-up sent to it, which is not shown.',
  summary: 'The sign-in form has no Sign Up link, and the sign-up page says the app takes no new accounts.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/sign-up#step-1-turn-on-allow-registration',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      registration_allowed: false,
    },
    url: '<server>/web/signin?appid=<app-id>',
  },
  mocksFrom: ['registration-flags.spec.ts'],
  mocks: async (page, config) => {
    await serveApp(page, config.app, { defaults: {} });
  },
  steps: [
    {
      title: 'Open the sign-in form, which offers no sign-up',
      run: async (page) => {
        await page.goto(`/hosted/signin?appid=${appId}`);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveCount(0);
      },
    },
    {
      title: 'Open the sign-up page directly',
      run: async (page) => {
        await page.goto(`/hosted/signup?appid=${appId}`);
        await expect(page.getByRole('heading', { name: 'Registration not available', exact: true })).toBeVisible();
        await expect(page.getByTestId('sign-up-closed')).toContainText('Acme Portal is not accepting new registrations.');
        await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toHaveCount(0);
      },
    },
    {
      title: 'Go back to sign-in',
      run: async (page) => {
        await page.getByRole('link', { name: 'Sign In' }).click();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
        expect(new URL(page.url()).pathname).toBe('/hosted/signin');
      },
    },
  ],
});
