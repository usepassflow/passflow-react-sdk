import {
  expectCookieRequests,
  expectNoTokenKept,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
  signInWithPassword,
} from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { app, expectForm, expectNoDeparture, expectSignedIn, type HostedServer, mount } from '../../hosted-page.helpers';

let server: HostedServer;

catalogueEntry({
  id: 'hosted-session-signin',
  title: 'Hosted session: sign in with no app waiting',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A person opens the hosted login page by itself, so no app waits for them. After the sign-in the page says "You\'re signed in". The server keeps the session in a cookie, and the page gets no tokens.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#how-it-works',
  config: {
    server: { login_web_app: { storage: { type: 'default' }, default: { app_id: '<app-id>', scopes: ['openid'] } } },
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/signin',
    account: HOSTED_SESSION_SERVER,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-entry.spec.ts'],
  mocks: async (page, config) => {
    // Its /settings names the default login app, so the page finds its app without an id.
    server = await hostedSession(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in page',
      run: async (page) => {
        await page.goto(`${mount}/signin`);
        await expectForm(page);
      },
    },
    {
      title: 'Sign in and stay on the page',
      run: async (page) => {
        await signInWithPassword(page);
        await expectSignedIn(page);
        await expect(page).toHaveURL(`${mount}/signin`);
        expect(server.requests('/auth/login').map((login) => login.headers()['x-passflow-clientid'])).toEqual([app]);
        expectCookieRequests(server, '/auth/login');
        await expectNoDeparture(page, server);
        await expectNoTokenKept(page);
      },
    },
  ],
});
