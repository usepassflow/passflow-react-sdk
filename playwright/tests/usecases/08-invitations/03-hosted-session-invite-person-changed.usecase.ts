import { expect } from '../../../fixture';
import {
  expectAtOtherApp,
  expectCookieRequests,
  expectNoTokenKept,
  expectSignedInAs,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
  serveOtherApp,
  signInWithPassword,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import {
  address,
  expectPrompt,
  expectSignedIn,
  foreign,
  type HostedServer,
  invite,
  joined,
  joinPath,
} from '../../hosted-page.helpers';

const token = invite(foreign);
let server: HostedServer;

usecase({
  id: 'hosted-session-invite-person-changed',
  title: 'Someone else signed in before the join',
  surface: 'hosted',
  family: 'hosted',
  description:
    'While an invitation is open, someone else signs in in another tab. Accept invitation checks the session first, joins nobody and names the account signed in now. Accept invitation then joins that account.',
  summary: 'Another account signed in meanwhile, so the page adds nobody to the tenant and shows who is signed in now.',
  docsSection: 'Tenants',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#the-signed-in-person-changed',
  config: {
    app: { redirect_urls: ['<app-callback>'] },
    resources: { invitation: { callback: '<app-callback>' } },
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/invitation?appid=<app-id>&invite_token=<invite-token>',
    account: `has a live hosted session in this browser and an unexpired invitation; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-invitations.spec.ts', 'hosted-page-account.helpers.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 'previous-person');
    await serveOtherApp(page, foreign);
  },
  steps: [
    {
      title: 'Open the invitation link, already signed in',
      run: async (page) => {
        await page.goto(address('/invitation', { invite_token: token }));
        await expect(page.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
        await expectSignedInAs(page, 'previous-person');
        await expect(page.getByRole('button', { name: 'Accept invitation', exact: true })).toBeEnabled();
        expect(server.requests(joinPath)).toEqual([]);
      },
    },
    {
      title: 'Sign in as someone else in another tab',
      run: async (page) => {
        const tab = await page.context().newPage();
        const other = await hostedSession(tab, {}, server.state.account);
        await tab.goto(address('/signin', { prompt: 'login' }));
        await expectPrompt(tab);
        await signInWithPassword(tab);
        await expectSignedIn(tab);
        // Both tabs send the same cookie.
        server.state.account = other.state.account;
        return tab;
      },
    },
    {
      title: 'Go back to the invitation and accept it',
      run: async (page) => {
        await page.bringToFront();
        await page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
        await expect(page.getByRole('alert')).toHaveText('Your sign-in changed. Check the account before you accept.');
        await expectSignedInAs(page, 'new-person');
        expect(server.requests(joinPath)).toEqual([]);
        expectCookieRequests(server);
        await expectNoTokenKept(page);
      },
    },
    {
      title: 'Check the account and accept again',
      run: async (page) => {
        await page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
        await expectAtOtherApp(page, joined('workspace'));
        expect(server.requests(joinPath).map((join) => join.postDataJSON())).toEqual([
          expect.objectContaining({ invite_token: token }),
        ]);
        await expectNoTokenKept(page);
      },
    },
  ],
});
