import { expect } from '../../../fixture';
import { answerPosts, serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { password, tokens } from '../../email-verification.helpers';
import { DEFAULT_LOGIN_APP, installDiscovery, SIGNED_IN } from '../../hosted-landing.helpers';

let logins: unknown[] = [];

usecase({
  id: 'hosted-app-discovery',
  title: 'Open the hosted login without an app id',
  surface: 'hosted',
  ownServer: true,
  family: 'hosted',
  description:
    'The sign-in page is opened with no app id on its address. The page asks the server for the default login app and signs the user in to it.',
  summary: 'The page asks Passflow for the default login app and signs the user in to it.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/reference/configuration/settings#login_web_app',
  config: {
    server: { login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', scopes: ['openid'] } } },
    url: '<server>/web/signin',
  },
  mocksFrom: ['hosted-landing.helpers.ts', 'hosted-login-landing.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    logins = await answerPosts(page, '/auth/login', tokens());
    await installDiscovery(page);
    await serveApp(page, config.app, { defaults: {} });
  },
  steps: [
    {
      title: 'Open the sign-in page with no app id',
      run: async (page) => {
        const appSettings = page.waitForRequest((request) => new URL(request.url()).pathname === '/app/settings');
        await page.goto('/hosted/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        expect((await appSettings).headers()['x-passflow-clientid']).toBe(DEFAULT_LOGIN_APP);
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
      },
    },
    {
      title: 'Sign in to the default app',
      run: async (page) => {
        const login = page.waitForRequest((request) => new URL(request.url()).pathname === '/auth/login');
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        expect((await login).headers()['x-passflow-clientid']).toBe(DEFAULT_LOGIN_APP);
        await expect(page.getByRole('heading', { name: SIGNED_IN })).toBeVisible();
        expect(logins).toEqual([expect.objectContaining({ email: 'mailbox@example.com', password })]);
      },
    },
  ],
});
