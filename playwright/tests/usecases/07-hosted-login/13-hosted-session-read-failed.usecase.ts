import { expect } from '../../../fixture';
import {
  expectCookieRequests,
  expectNoTokenKept,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { address, expectSignedIn, formSelector, type HostedServer, readMessage } from '../../hosted-page.helpers';

let server: HostedServer;

usecase({
  id: 'hosted-session-read-failed',
  title: 'The session cannot be checked',
  surface: 'hosted',
  family: 'hosted',
  description:
    'The server fails while the page checks the session. The page shows the message with Try again and no form, because nobody knows yet whether the person is signed in.',
  summary: 'The page shows a message with Try again and no form, because it does not know yet who is signed in.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#a-session-the-page-could-not-read',
  config: {
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/signin?appid=<app-id>',
    account: `has a live hosted session, and the server answers its first check with 500; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-entry.spec.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 500);
  },
  steps: [
    {
      title: 'Open the sign-in page while the server fails',
      run: async (page) => {
        await page.goto(address('/signin'));
        await expect(page.getByRole('heading', { name: 'We could not check your session' })).toBeVisible();
        await expect(page.getByText(readMessage(500), { exact: true })).toBeVisible();
        await expect(page.getByRole('button')).toHaveText(['Try again']);
        await expect(page.locator(formSelector)).toHaveCount(0);
      },
    },
    {
      title: 'Try again when the server is back',
      run: async (page) => {
        server.state.account = 'previous-person';
        await page.getByRole('button', { name: 'Try again', exact: true }).click();
        await expectSignedIn(page);
        expectCookieRequests(server);
        await expectNoTokenKept(page);
      },
    },
  ],
});
