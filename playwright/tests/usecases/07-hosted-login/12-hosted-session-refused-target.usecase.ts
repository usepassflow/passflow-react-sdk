import { expect } from '../../../fixture';
import { HOSTED_SESSION_PROPS, HOSTED_SESSION_SERVER, hostedSession } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { address, expectNoDeparture, expectStopped, foreign, type HostedServer } from '../../hosted-page.helpers';

let server: HostedServer;

usecase({
  id: 'hosted-session-refused-target',
  title: 'A sign-in link to a foreign address',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A sign-in link names an address outside the hosted login in redirectto. The page shows no form and tells the person to start from the app.',
  summary:
    'The link names an address outside the hosted login, so the page shows no form and sends the person back to the app.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#a-sign-in-link-with-redirectto',
  config: {
    props: HOSTED_SESSION_PROPS,
    url: '<server>/web/signin?appid=<app-id>&redirectto=https://<another-site>/done',
    account: HOSTED_SESSION_SERVER,
  },
  mocksFrom: ['hosted-page.helpers.ts', 'hosted-page-entry.spec.ts'],
  mocks: async (page, config) => {
    server = await hostedSession(page, config.app);
  },
  steps: [
    {
      title: 'Open a link that names another site',
      run: async (page) => {
        await page.goto(address('/signin', { redirectto: foreign }));
        await expectStopped(page);
        await expectNoDeparture(page, server);
        expect(server.requests('/auth/login')).toEqual([]);
      },
    },
  ],
});
