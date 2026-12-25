import { answerPosts, serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { password, tokens } from '../../email-verification.helpers';

const callback = 'https://app.example/callback';
// The link asks for no `id` scope, so the server sends no ID token.
const { id_token: _, ...answer } = tokens();
let checked: unknown[] = [];
let logins: unknown[] = [];

catalogueEntry({
  id: 'hosted-signin-handoff',
  title: 'Hosted login: sign in and return to the app',
  surface: 'hosted',
  family: 'hosted',
  description:
    'An app sends the user to the hosted login with its return address and a state. After the sign-in the server checks the address, and the browser goes back to the app with the access token and the state after the #.',
  docs: 'https://docs.usepassflow.com/get-started/walkthroughs/hosted-sign-in#part-2-the-address-passflow-returns-to',
  config: {
    app: { pkce_enabled: false, redirect_urls: [callback] },
    url: `<server>/web/signin?appid=<app-id>&redirectto=${callback}&scopes=openid,profile&state=<state>`,
    account:
      'the hosted login of the server hands tokens to the app, as in v0.181.6; that server adds an ID token only when the scopes list id',
  },
  mocksFrom: ['hosted-login-landing.spec.ts', 'email-verification.helpers.ts'],
  mocks: async (page, config) => {
    checked = [];
    logins = await answerPosts(page, '/auth/login', answer);
    await page.route(
      (url) => url.pathname === '/auth/redirect/check',
      (route) => {
        const { redirect_url } = route.request().postDataJSON();
        checked.push(redirect_url);
        return route.fulfill({ json: { redirect_url } });
      },
    );
    await page.route(`${callback}**`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>App callback</h1>' }));
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in link from the app',
      run: async (page) => {
        const query = new URLSearchParams({
          appid: 'test_app_id',
          redirectto: callback,
          scopes: 'openid,profile',
          state: 'catalogue-state',
        });
        await page.goto(`/hosted/signin?${query}`);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the email and password',
      run: async (page) => {
        await page.getByLabel('Email', { exact: true }).fill('mailbox@example.com');
        await page.getByLabel('Password', { exact: true }).fill(password);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled();
        expect(checked).toEqual([]);
      },
    },
    {
      title: 'Sign in and return to the app',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'App callback' })).toBeVisible();
        const landed = new URL(page.url());
        const fragment = new URLSearchParams(landed.hash.slice(1));
        expect(landed.origin + landed.pathname).toBe(callback);
        // The hosted login keeps its refresh token: the app did not ask for `offline`.
        expect(Object.fromEntries(fragment)).toEqual({
          access_token: answer.access_token,
          state: 'catalogue-state',
        });
        expect(checked).toEqual([callback]);
        expect(logins).toEqual([
          expect.objectContaining({ email: 'mailbox@example.com', password, scopes: ['openid', 'profile', 'offline'] }),
        ]);
      },
    },
  ],
});
