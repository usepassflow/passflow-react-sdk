import { expect } from '../../../fixture';
import {
  expectCookieRequests,
  expectNoTokenKept,
  expectSignedInAs,
  HOSTED_SESSION_PROPS,
  HOSTED_SESSION_SERVER,
  hostedSession,
} from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { address, expectPrompt, type HostedServer, invite, joinPath } from '../../hosted-page.helpers';

const token = invite();
let server: HostedServer;

usecase({
  id: 'hosted-session-invite-sign-in-again',
  title: 'Sign in again after joining',
  surface: 'hosted',
  family: 'hosted',
  description:
    "A signed-in person accepts an emailed invitation, which also proves the account's unverified email. The server then ends every older session, so the page says they joined and offers a new sign-in.",
  summary: 'The emailed invitation verifies the address, so Passflow ends older sessions and the page offers a new sign-in.',
  docsSection: 'Tenants',
  docs: 'https://docs.usepassflow.com/guides/tenants/invitations#what-the-user-sees',
  config: {
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/invitation?appid=<app-id>&invite_token=<invite-token>',
    account: `has a live hosted session in this browser, an email that is not verified, and an unexpired invitation emailed to that address; ${HOSTED_SESSION_SERVER}`,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-invitation-endings.spec.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app, 'previous-person');
    await page.route(`**${joinPath}`, (route) => {
      server.state.account = null;
      return route.fulfill({ json: { tenant_id: 'workspace' } });
    });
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
      title: 'Accept the invitation',
      run: async (page) => {
        await page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
        await expect(page.getByRole('heading', { name: "You've joined the workspace", exact: true })).toBeVisible();
        await expect(page.getByText('Sign in again to continue.', { exact: true })).toBeVisible();
        expect(server.requests(joinPath).map((join) => join.postDataJSON())).toEqual([
          expect.objectContaining({ invite_token: token }),
        ]);
        expectCookieRequests(server, joinPath);
      },
    },
    {
      title: 'Choose Sign in again',
      run: async (page) => {
        await page.getByRole('button', { name: 'Sign in again', exact: true }).click();
        await expectPrompt(page);
        // The invitation is used, so the new sign-in does not send it.
        await expect(page).toHaveURL((url) => !url.searchParams.has('invite_token'));
        await expectNoTokenKept(page);
      },
    },
  ],
});
