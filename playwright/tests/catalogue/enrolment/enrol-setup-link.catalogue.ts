import { catalogueEntry } from '../../../catalogue/runner';
import { expect } from '../../../fixture';
import { assertLinkRequests, type LinkRequest, linkBoundary, openLink } from '../../enrollment-link-session.helpers';
import { begin, enterSetupCode, expectCodes } from '../../enrollment-runtime.helpers';

let requests: LinkRequest[] = [];

catalogueEntry({
  id: 'enrol-setup-link',
  title: 'Set up the authenticator app from an emailed link',
  surface: 'sdk',
  family: 'enrolment',
  description:
    'The user opens the setup link from the email. The link allows only the setup: the page shows the QR code, checks the first code and shows the recovery codes. The user then signs in again.',
  docs: 'https://docs.usepassflow.com/reference/sdks/react#usetwofactorsetupmagiclink',
  config: {
    app: { two_factor_settings: { policy: 'required', enabled_methods: ['totp', 'recovery_codes'] } },
    props: { PassflowFlow: { pathPrefix: '/web' } },
    url: '<app>/web/two-factor-setup-magic-link/<token>?appid=<app-id>',
    account: 'holds an unused setup link and no second factor the app accepts',
  },
  mocksFrom: ['enrollment-link-session.helpers.ts', 'enrollment-setup-link.contract.spec.ts'],
  // No serveApp: linkBoundary refuses every request the link does not allow, app settings included, and records it.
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
      },
    },
  ],
});
