import { catalogueEntry } from '../../../catalogue/runner';

catalogueEntry({
  kind: 'reference',
  id: 'ref-hosted-other-address',
  title: 'Hosted login opened at another address',
  family: 'reference',
  description:
    'Someone opens a hosted page, such as sign-in, at another address than the one in general.host. It shows no form, only "This page has another address" and a button to the right one. The server adds that screen, from v0.182.1 on, so it does not run here.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#this-page-has-another-address',
  config: {
    server: { general: { host: 'https://<login-host>' } },
    url: 'https://<another-host>/web/signin',
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/hosted-page-address.spec.ts',
});
