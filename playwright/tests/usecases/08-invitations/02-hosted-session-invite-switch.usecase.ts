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
  foreign,
  type HostedServer,
  invite,
  joinPath,
} from '../../hosted-page.helpers';

const token = invite(foreign);
let server: HostedServer;

usecase({
  id: 'hosted-session-invite-switch',
  title: 'Accept an invitation with another account',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A person opens an invitation while signed in to the wrong account and chooses Switch account. The form keeps the invitation, and the new sign-in accepts it, so the first account does not join.',
  summary: 'The person chooses Switch account, signs in again, and the new account joins.',
  docsSection: 'Tenants',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#switch-account',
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
        await expectAtOtherApp(page, foreign);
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
