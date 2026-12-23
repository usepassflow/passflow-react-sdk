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
import { address, expectPrompt, expectSignedIn, foreign, type HostedServer, invite, joinPath } from '../../hosted-page.helpers';
import { reopen } from '../../hosted-page-account.helpers';

const token = invite(foreign);
let server: HostedServer;

catalogueEntry({
  id: 'hosted-session-invite-person-changed',
  title: 'Hosted session: the person changed before the join',
  surface: 'hosted',
  family: 'hosted',
  description:
    'While an invitation is open, someone else signs in in another tab. Accept invitation checks the session first, joins nobody and says to reopen the page. Sign-in approvals (on and off) and the bank-lock pages show the same text.',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#step-2-let-the-user-accept',
  config: {
    app: { redirect_urls: ['<app-callback>'] },
    resources: { invitation: { redirect_url: '<app-callback>' } },
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/invitation?appid=<app-id>&invite_token=<invite-token>',
    account: `has a live hosted session in this browser and an unexpired invitation; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-invitations.spec.ts', 'hosted-page-account.helpers.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 'previous-person');
  },
  steps: [
    {
      title: 'Open the invitation link, already signed in',
      run: async (page) => {
        await page.goto(address('/invitation', { invite_token: token }));
        await expect(page.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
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
        await expect(page.getByRole('alert')).toHaveText(reopen);
        expect(server.requests(joinPath)).toEqual([]);
        expectCookieRequests(server);
        await expectNoTokenKept(page);
      },
    },
  ],
});
