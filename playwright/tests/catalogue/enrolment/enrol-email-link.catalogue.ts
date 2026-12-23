import { serveApp } from '../../../catalogue/mocks';
import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { screen } from '../../enrollment-contract.helpers';
import { checkEmailCopy, paths, runtime } from '../../enrollment-runtime.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';

let http: Awaited<ReturnType<typeof runtime>>;

catalogueEntry({
  id: 'enrol-email-link',
  title: 'Get a second-factor setup link by email during sign-in',
  surface: 'sdk',
  family: 'enrolment',
  description:
    'The app requires a second factor, and the user has none but has a verified email. The sign-in emails a setup link and asks the user to sign in again after the setup.',
  docs: 'https://docs.usepassflow.com/reference/api/two-factor#post-auth2faenrollmentemail-link',
  config: {
    app: { two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'recovery_codes'] } },
    props: { PassflowFlow: { pathPrefix: '/web' } },
    account:
      'has a verified email and no second factor the app accepts: enrolment state "email_link" (server src/web/api/2fa_enrolment.go, enrolment)',
  },
  mocksFrom: ['enrollment-runtime.helpers.ts', 'enrollment-email-link.contract.spec.ts'],
  mocks: async (page, config) => {
    http = await runtime(page, 'email_link');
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
        await expect(screen(page, 'email-link')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Email me a setup link', exact: true })).toBeEnabled();
        http.readOnly();
      },
    },
    {
      title: 'Ask for the setup link',
      run: async (page) => {
        await page.getByRole('button', { name: 'Email me a setup link', exact: true }).click();
        await expect(page.getByText(checkEmailCopy, { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Send again', exact: true })).toBeEnabled();
        expect(http.count(paths.send)).toBe(1);
        expect(http.posts[0]?.authorization).toBe(`Bearer ${http.tfaToken}`);
      },
    },
  ],
});
