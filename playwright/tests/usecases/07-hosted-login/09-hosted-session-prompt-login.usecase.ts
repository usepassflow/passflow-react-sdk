import { expect } from '../../../fixture';
import {
  expectCookieRequests,
  expectNoTokenKept,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
  signInWithPassword,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { address, expectPrompt, expectSignedIn, type HostedServer } from '../../hosted-page.helpers';

let server: HostedServer;

usecase({
  id: 'hosted-session-prompt-login',
  title: 'Ask a signed-in user to sign in again',
  surface: 'hosted',
  family: 'hosted',
  description:
    'The link has prompt=login, so the page shows the form to a person who is already signed in. The new sign-in, of the same person or another one, replaces the session.',
  summary: 'The link asks for a fresh sign-in, so the hosted login shows the form even to a signed-in user.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/single-sign-on#step-4-ask-for-a-fresh-or-stronger-sign-in-when-you-need-one',
  config: {
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/signin?appid=<app-id>&prompt=login',
    account: `has a live hosted session in this browser; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-entry.spec.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 'previous-person');
  },
  steps: [
    {
      title: 'Open the link with a live session',
      run: async (page) => {
        const read = page.waitForResponse('**/auth/session/info');
        await page.goto(address('/signin', { prompt: 'login' }));
        // The session is live, and the form shows all the same.
        expect(await (await read).json()).toMatchObject({ sub: 'previous-person' });
        await expectPrompt(page);
      },
    },
    {
      title: 'Sign in again',
      run: async (page) => {
        await signInWithPassword(page);
        await expectSignedIn(page);
        expect(server.requests('/auth/login')).toHaveLength(1);
        expect(server.state.account).toBe('new-person');
        expectCookieRequests(server, '/auth/login');
        await expectNoTokenKept(page);
      },
    },
  ],
});
