import { usecase } from '../../../usecases/runner';

usecase({
  kind: 'reference',
  id: 'ref-hosted-other-address',
  title: 'Hosted login opened at another address: on to the right one',
  family: 'reference',
  description:
    'Someone opens a hosted page, such as sign-in, at another address than the one in general.host. A server later than v0.193.1 sends the browser to the same page at the right address at once, with no screen in between. That needs a real server, so it does not run here.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#this-page-has-another-address',
  config: {
    server: { general: { host: 'https://<login-host>' } },
    url: 'https://<another-host>/web/signin',
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/hosted-page-address.spec.ts',
});
