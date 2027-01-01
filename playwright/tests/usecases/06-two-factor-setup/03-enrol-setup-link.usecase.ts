import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import {
  assertLinkRequests,
  type LinkRequest,
  linkBoundary,
  linkConfirmPath,
  linkSession,
  linkToken,
  openLink,
} from '../../enrollment-link-session.helpers';
import { begin, enterSetupCode, expectCodes, finish } from '../../enrollment-runtime.helpers';

const app = { two_factor_settings: { policy: 'required', enabled_methods: ['totp'] } };
let requests: LinkRequest[] = [];

usecase({
  id: 'enrol-setup-link',
  title: 'Set up the authenticator app from the emailed link',
  surface: 'sdk',
  family: 'enrolment',
  description:
    'The user opens the setup link from the email. The link allows only the setup: the page shows the QR code, checks the first code and shows the recovery codes. Continue leads to the sign-in form, signed out.',
  summary: 'The link opens the setup only: the QR code, the first code and the recovery codes, then the sign-in form.',
  docsSection: 'Authentication',
  docs: 'https://docs.usepassflow.com/reference/sdks/react#usetwofactorsetupmagiclink',
  config: {
    app,
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
    url: '<app>/web/two-factor-setup-magic-link/<token>?appid=<app-id>',
    account: 'holds an unused setup link and no second factor the app accepts',
  },
  mocksFrom: ['enrollment-link-session.helpers.ts', 'enrollment-setup-link.contract.spec.ts'],
  // No serveApp here: linkBoundary refuses and records every request the link does not allow, app settings included.
  mocks: async (page) => {
    requests = await linkBoundary(page);
  },
  steps: [
    {
      title: 'Open the setup link from the email',
      run: async (page) => {
        await openLink(page);
        await expect(page.getByRole('button', { name: 'Get Started', exact: true })).toBeEnabled();
        assertLinkRequests(requests, { phase: 'mount' });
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
        await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
        assertLinkRequests(requests, { phase: 'confirmed' });
        expect(requests.find(({ path }) => path === linkConfirmPath)?.body).toEqual({ code: '123456' });
      },
    },
    {
      title: 'Continue to the sign-in form, signed out',
      run: async (page) => {
        const duringSetup = requests.length;
        // The setup is over: only now may the page read settings.
        await page.route(
          (url) => url.pathname === '/settings/password',
          (route) => route.fulfill({ json: {} }),
        );
        await serveApp(page, app);
        await finish(page);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        const url = new URL(page.url());
        expect(url.pathname).toBe('/web/signin');
        expect(url.searchParams.get('appid')).toBe('link-app');
        for (const token of [linkToken, linkSession]) expect(page.url()).not.toContain(token);
        expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
        const afterSetup = requests.slice(duringSetup);
        expect([...new Set(afterSetup.map(({ path }) => path))].sort()).toEqual(['/app/settings', '/settings/password']);
        for (const { authorization } of afterSetup) expect(authorization).toBeUndefined();
      },
    },
  ],
});
