import { catalogueEntry } from '../../../catalogue/runner';

catalogueEntry({
  kind: 'reference',
  id: 'ref-cli-loopback',
  title: 'CLI sign-in through a local callback',
  family: 'reference',
  description:
    'The command-line app opens the sign-in in a browser on the same machine and listens on a port of 127.0.0.1. After the sign-in the browser hands it the code there. It needs a real command-line app, so it does not run here.',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#sign-in-with-a-browser-on-the-same-machine',
  config: {
    app: { type: 'cli', cli_settings: { allow_loopback: true }, redirect_urls: ['http://127.0.0.1/callback'] },
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/flow-a-loopback.spec.ts',
});
