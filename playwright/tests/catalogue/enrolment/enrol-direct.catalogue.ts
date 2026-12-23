import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { screen } from '../../enrollment-contract.helpers';
import { begin, endpoint, enterSetupCode, expectCodes, finish, ok, paths, runtime } from '../../enrollment-runtime.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';

const answer = tokens();
let http: Awaited<ReturnType<typeof runtime>>;

catalogueEntry({
  id: 'enrol-direct',
  title: 'Set up the authenticator app during sign-in',
  surface: 'sdk',
  family: 'enrolment',
  description:
    'The app requires a second factor and the user has none. The sign-in shows a QR code, checks the first code, shows the recovery codes and then signs the user in.',
  docs: 'https://docs.usepassflow.com/guides/authentication/two-factor-totp#step-2-let-users-set-up-the-authenticator-app',
  config: {
    app: { two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'recovery_codes'] } },
    props: { PassflowFlow: { pathPrefix: '/web' } },
    account:
      'has no second factor and no verified email: enrolment state "direct" (server src/web/api/2fa_enrolment.go, enrolment)',
  },
  mocksFrom: ['enrollment-runtime.helpers.ts', 'enrollment-direct.contract.spec.ts'],
  mocks: async (page, config) => {
    http = await runtime(page, 'direct');
    await endpoint(page, paths.verify, [ok(answer)]);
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
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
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
        expect(http.count(paths.verify)).toBe(0);
      },
    },
    {
      title: 'Save the recovery codes and finish the sign-in',
      run: async (page) => {
        await finish(page);
        await expectSignedIn(page, answer);
        const codes = http.posts.filter(({ path }) => path === paths.confirm || path === paths.verify);
        expect(codes.map(({ path, body }) => ({ path, code: body.code }))).toEqual([
          { path: paths.confirm, code: '123456' },
          { path: paths.verify, code: '123456' },
        ]);
      },
    },
  ],
});
