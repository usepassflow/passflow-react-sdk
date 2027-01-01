import { expect } from '../../../fixture';
import { serveApp, signInWithPassword } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { screen } from '../../enrollment-contract.helpers';
import { begin, completedData, endpoint, enterSetupCode, expectCodes, finish, ok, paths, runtime } from '../../enrollment-runtime.helpers';

const answer = tokens();
let http: Awaited<ReturnType<typeof runtime>>;

usecase({
  id: 'enrol-direct',
  title: 'Set up an authenticator app during sign-in',
  surface: 'sdk',
  family: 'enrolment',
  description:
    'The app requires a second factor and the user has none. The sign-in shows a QR code, checks the first code, shows the recovery codes and then signs the user in.',
  summary: 'The app needs a second factor, so the sign-in shows a QR code, checks the first code and shows the recovery codes.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-totp#step-2-add-the-authenticator-app-setup',
  config: {
    app: { two_factor_settings: { policy: 'required', enabled_methods: ['totp'] } },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    account:
      'has no second factor and no verified email: enrolment state "direct" (server src/web/api/2fa_enrolment.go, enrolment)',
  },
  mocksFrom: ['enrollment-runtime.helpers.ts', 'enrollment-direct.contract.spec.ts'],
  mocks: async (page, config) => {
    http = await runtime(page, 'direct');
    await endpoint(page, paths.confirm, [ok({ ...completedData, ...answer })]);
    await serveApp(page, config.app);
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(screen(page, 'setup-start')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
        http.readOnly();
      },
    },
    {
      title: 'Start the setup and scan the QR code',
      run: async (page) => {
        await begin(page);
        await expect(page.getByRole('img', { name: '2FA QR Code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Confirm with the first code and get the recovery codes',
      run: async (page) => {
        await enterSetupCode(page);
        await expectCodes(page);
      },
    },
    {
      title: 'Save the recovery codes and finish the sign-in',
      run: async (page) => {
        await finish(page);
        await expectSignedIn(page, answer);
        // The code that confirmed the setup finished the sign-in too.
        expect(http.posts.filter(({ path }) => path === paths.confirm).map(({ body }) => body.code)).toEqual(['123456']);
        expect(http.count(paths.verify)).toBe(0);
      },
    },
  ],
});
