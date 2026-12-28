import { usecase } from '../../../usecases/runner';

usecase({
  kind: 'reference',
  id: 'ref-hosted-other-address',
  title: 'Hosted login opened at another address',
  family: 'reference',
  description:
    'A hosted page opened at another address than general.host goes at once to the same page on the right one, since v0.195.1. Before, it had a screen with a button. A tab sent on less than 10 seconds ago shows an error, not a second redirect. Needs a real server: not run here.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login#a-page-opened-at-another-address',
  config: {
    server: { general: { host: 'https://<login-host>' } },
    url: 'https://<another-host>/web/signin',
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/hosted-page-address.spec.ts',
});
