import { usecase } from '../../../usecases/runner';

usecase({
  kind: 'reference',
  id: 'ref-device-error-pages',
  title: 'Device sign-in turned off',
  family: 'reference',
  description:
    'An admin turns off device sign-in while a user still has a code. The page refuses the code and says to sign in another way. The server gives out no new codes. The server decides this, so it does not run here.',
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
