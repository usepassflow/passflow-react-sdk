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
import {
  address,
  expectDestination,
  expectPrompt,
  foreign,
  type HostedServer,
  invite,
  joinPath,
} from '../../hosted-page.helpers';

const token = invite(foreign);
let server: HostedServer;

catalogueEntry({
  id: 'hosted-session-invite-switch',
  title: 'Hosted session: take an invitation with another account',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A person opens an invitation while signed in to the wrong account and chooses Switch account. The form keeps the invitation, and the new sign-in accepts it, so the first account does not join.',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#step-2-accept-on-a-page-of-your-own',
  config: {
    app: { redirect_urls: ['<app-callback>'] },
    resources: { invitation: { callback: '<app-callback>' } },
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/invitation?appid=<app-id>&invite_token=<invite-token>',
    account: `has a live hosted session of another account, and an unexpired invitation; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-invitations.spec.ts'],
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
      title: 'Choose Switch account',
      run: async (page) => {
        await page.getByRole('button', { name: 'Switch account', exact: true }).click();
        await expectPrompt(page);
        await expect(page).toHaveURL((url) => url.searchParams.get('invite_token') === token);
      },
    },
    {
      title: 'Sign in with the other account and go to the app',
      run: async (page) => {
        await signInWithPassword(page);
        await expectDestination(page, foreign);
        expect(server.requests('/auth/login').map((login) => login.postDataJSON())).toEqual([
          expect.objectContaining({ invite_token: token }),
        ]);
        expect(server.requests(joinPath)).toEqual([]);
        expectCookieRequests(server, '/auth/login');
        await expectNoTokenKept(page);
      },
    },
  ],
});
