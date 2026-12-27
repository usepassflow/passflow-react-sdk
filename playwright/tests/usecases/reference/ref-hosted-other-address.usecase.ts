import { usecase } from '../../../usecases/runner';

usecase({
  kind: 'reference',
  id: 'ref-hosted-other-address',
  title: 'Hosted login opened at another address',
  family: 'reference',
  description:
    'A hosted page is opened at another address than general.host. Up to v0.193.1 it shows "This page has another address" and a button to the right one, as the server test checks. The direct redirect is not released yet. This needs a real server, so it does not run here.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#this-page-has-another-address',
  config: {
    server: { general: { host: 'https://<login-host>' } },
    url: 'https://<another-host>/web/signin',
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/hosted-page-address.spec.ts',
});
