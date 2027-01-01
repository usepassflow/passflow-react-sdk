import { expect } from '../../../fixture';
import {
  expectCookieRequests,
  expectNoTokenKept,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import {
  address,
  expectNoDeparture,
  expectSignedIn,
  formSelector,
  type HostedServer,
  watchFor,
} from '../../hosted-page.helpers';

let server: HostedServer;
let expectNoForm: () => Promise<void>;

usecase({
  id: 'hosted-session-already-signed-in',
  title: 'Open the hosted login when already signed in',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A person who signed in on the hosted login earlier opens the sign-in page again. The page asks the server about the session cookie and says "You\'re signed in" without showing the form.',
  summary: 'The page finds the session and says "You\'re signed in" without showing the form.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#a-visitor-who-is-already-signed-in',
  config: {
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/signin?appid=<app-id>',
    account: `has a live hosted session in this browser; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-entry.spec.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 'previous-person');
    expectNoForm = await watchFor(page, formSelector);
  },
  steps: [
    {
      title: 'Open the sign-in page with a live session',
      run: async (page) => {
        await page.goto(address('/signin'));
        await expectSignedIn(page);
        await expectNoForm();
        await expectNoDeparture(page, server);
        expect(server.requests('/auth/login')).toEqual([]);
        expectCookieRequests(server);
        await expectNoTokenKept(page);
      },
    },
  ],
});
