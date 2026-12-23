import { catalogueEntry } from '../../../catalogue/runner';

catalogueEntry({
  kind: 'reference',
  id: 'ref-cli-copy-paste-code',
  title: 'CLI sign-in with a pasted code',
  family: 'reference',
  description:
    'After the sign-in the server shows a code on its own page (/oidc/oob), and the user pastes it into the terminal. The server renders that page, so it does not run here.',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#sign-in-with-a-pasted-code',
  config: {
    app: { type: 'cli', redirect_urls: ['<server>/oidc/oob'], cli_settings: { allow_copypaste_fallback: true } },
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/flow-a-oob.spec.ts',
});
