import { HOSTED_SESSION_PROPS, HOSTED_SESSION_SERVER, hostedSession } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { address, expectNoDeparture, expectStopped, foreign, type HostedServer } from '../../hosted-page.helpers';

let server: HostedServer;

catalogueEntry({
  id: 'hosted-session-refused-target',
  title: 'Hosted session: a link to a foreign address is refused',
  surface: 'hosted',
  family: 'hosted',
  description:
    'A sign-in link names an address outside the hosted login in redirectto. The page shows no form and tells the person to start from the app, also with prompt=login and also when they are signed in. An app starts its sign-in at /oidc/authorize.',
  docs: 'https://docs.usepassflow.com/get-started/walkthroughs/hosted-sign-in#part-3-sign-in-with-a-code',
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
