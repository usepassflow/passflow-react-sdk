import { catalogueEntry } from '../../../catalogue/runner';

catalogueEntry({
  kind: 'reference',
  id: 'ref-device-error-pages',
  title: 'Device sign-in error and "mode disabled" pages',
  family: 'reference',
  description:
    'The app has every device sign-in mode off. The server gives it no code, and a code given out before the change opens a page that says the sign-in stopped, with nothing to approve. The server decides this, so it does not run here.',
  docs: 'https://docs.usepassflow.com/guides/oauth/cli-apps#which-screen-the-user-sees',
  config: {
    app: {
      type: 'cli',
      cli_settings: {
        allow_loopback: true,
        allow_qr_device_code: false,
        allow_qr_full_login: false,
        allow_qr_passkey: false,
        allow_qr_approval: false,
      },
    },
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/device-ui-enforcement.spec.ts',
});
