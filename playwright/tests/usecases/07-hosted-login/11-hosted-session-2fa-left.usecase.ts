import { expect } from '../../../fixture';
import {
  answerPosts,
  expectCookieRequests,
  expectNoTokenKept,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
  signInWithPassword,
  totpWithoutDeviceTrust,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { factorPaths } from '../../enrollment-contract.helpers';
import { address, expectFactor, expectPrompt, factor, type HostedServer, verifyFactor } from '../../hosted-page.helpers';

let logins: unknown[] = [];
let server: HostedServer;

usecase({
  id: 'hosted-session-2fa-left',
  title: 'Leave or reload the second-factor screen',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A person signs in with a password while another session is live, and leaves the second-factor screen. A reload ends the sign-in and shows the form, with prompt=login. Back shows the form too, but Forward returns to the code. The older session never finishes the sign-in.',
  summary: 'A reload of the code screen ends that sign-in and shows the form again.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#leave-or-reload-the-second-factor-screen',
  config: {
    app: { two_factor_settings: { policy: 'required', enabled_methods: ['totp'] } },
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/signin?appid=<app-id>&prompt=login',
    account: `has a live hosted session of another account in this browser, and an authenticator app set up; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-steps.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 'previous-person');
    logins = await answerPosts(page, '/auth/login', factor);
    await totpWithoutDeviceTrust(page);
  },
  steps: [
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await page.goto(address('/signin', { prompt: 'login' }));
        await signInWithPassword(page);
        await expectFactor(page);
      },
    },
    {
      title: 'Reload the second-factor screen',
      run: async (page) => {
        await page.reload();
        await expectPrompt(page);
        // The older session is live all the while.
        expect(server.state.account).toBe('previous-person');
        await expectNoTokenKept(page);
      },
    },
    {
      title: 'Sign in again',
      run: async (page) => {
        await signInWithPassword(page);
        await expectFactor(page);
        expect(logins).toHaveLength(2);
      },
    },
    {
      title: 'Go back in the browser',
      run: async (page) => {
        await page.goBack();
        await expectPrompt(page);
        expect(server.state.account).toBe('previous-person');
        expect(server.requests(factorPaths.totp)).toEqual([]);
      },
    },
    {
      title: 'Go forward to the second factor',
      run: async (page) => {
        await page.goForward();
        await expectFactor(page);
        expect(logins).toHaveLength(2);
      },
    },
    {
      title: 'Type the code and finish the sign-in',
      run: async (page) => {
        await verifyFactor(page);
        // The second-factor screen itself says so: the sign-in ends where it was finished.
        await expect(page.getByRole('heading', { name: "You're signed in", exact: true })).toBeVisible();
        expect(logins).toHaveLength(2);
        expect(server.state.account).toBe('new-person');
        // The code goes with the proof of the first factor, which only this tab's memory held.
        expect(server.requests(factorPaths.totp).map((code) => code.headers())).toEqual([
          expect.objectContaining({ 'x-passflow-csrf': '1', authorization: `Bearer ${factor.tfa_token}` }),
        ]);
        expectCookieRequests(server, '/auth/login');
        await expectNoTokenKept(page);
      },
    },
  ],
});
