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
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import {
  address,
  checkPath,
  foreign,
  type HostedServer,
  invite,
  joined,
  joinPath,
} from '../../hosted-page.helpers';

const token = invite(foreign);
let server: HostedServer;

usecase({
  id: 'hosted-session-invite-accept',
  title: 'Accept an invitation while signed in',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A signed-in person opens an invitation link. The page names the tenant and waits for Accept invitation. After the join the server checks the address in the invitation, and the browser goes to the app with the id of the joined tenant.',
  summary: 'The page names the tenant, and after Accept invitation the browser goes to the app as a member.',
  docsSection: 'Tenants',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#what-the-user-sees',
  config: {
    app: { redirect_urls: ['<app-callback>'] },
    resources: { invitation: { callback: '<app-callback>' } },
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/invitation?appid=<app-id>&invite_token=<invite-token>',
    account: `has a live hosted session in this browser and an unexpired invitation; ${HOSTED_SESSION_SERVER}`,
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
      title: 'Accept and go to the app',
      run: async (page) => {
        await page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
        await expectAtOtherApp(page, joined('workspace'));
        expect(server.requests(joinPath).map((join) => join.postDataJSON())).toEqual([
          expect.objectContaining({ invite_token: token }),
        ]);
        expect(server.requests(checkPath).map((check) => check.postDataJSON())).toEqual([
          expect.objectContaining({ redirect_url: foreign }),
        ]);
        expectCookieRequests(server, joinPath);
        await expectNoTokenKept(page);
      },
    },
  ],
});
