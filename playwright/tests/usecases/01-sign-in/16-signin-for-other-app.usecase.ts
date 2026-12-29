import { expect } from '../../../fixture';
import { expectAtOtherApp, serveApp, serveOtherApp, signInWithPassword, totpWithoutDeviceTrust } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { corsHeaders, factorPaths, installEnrollmentBoundary, onFactorPost } from '../../enrollment-contract.helpers';
import { api, appOrigin, expectAppAt, gateAppId, signedIn, signInForm, useGateApp } from '../../sign-in-gate.helpers';
import { callback, mockHostedParent, parent } from '../../two-factor-parent.helpers';

const otherApp = 'third-party-app';
const request = `?${new URLSearchParams({ appid: otherApp, parent_challenge_id: parent })}`;
const returned = `${callback}?code=rp-code&state=rp-state`;
let clients: (string | undefined)[] = [];
let codes: unknown[] = [];

usecase({
  id: 'signin-for-other-app',
  title: "Sign in to another app on this app's sign-in page",
  surface: 'sdk',
  family: 'sign-in',
  description:
    'A third-party app starts an OpenID Connect sign-in, and the server opens the sign-in page of this app for it. The user signs in with a password and an authenticator code and goes back to the third-party app. Their session in this app stays.',
  docs: 'https://docs.usepassflow.com/guides/apps/hosted-login',
  config: {
    app: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      pkce_enabled: true,
      public_client: true,
      two_factor_settings: { policy: 'required', enabled_methods: ['totp'] },
      screens: { hosted_login: true, base_url: '<app>', sign_in: '/signin' },
    },
    props: { PassflowProvider: { signInRequired: true } },
    url: '<app>/signin?appid=<third-party-app-id>&parent_challenge_id=<request-id>',
    account: 'has an authenticator app set up, so the sign-in asks for its code',
  },
  mocksFrom: ['two-factor-parent.helpers.ts', 'enrollment-contract.helpers.ts', 'sign-in-gate.helpers.ts'],
  mocks: async (page, config) => {
    clients = [];
    codes = [];
    page.on('request', (sent) => {
      const url = new URL(sent.url());
      // The page that stands in for the third-party app reads settings of its own.
      if (url.origin !== api || !sent.frame().url().startsWith(appOrigin)) return;
      if (sent.method() === 'OPTIONS' || url.pathname.startsWith('/oidc/requests/')) return;
      clients.push(sent.headers()['x-passflow-clientid']);
    });
    await installEnrollmentBoundary(page);
    await totpWithoutDeviceTrust(page);
    await mockHostedParent(page);
    await serveOtherApp(page, callback);
    await onFactorPost(page, factorPaths.totp, (route) => {
      codes.push(route.request().postDataJSON());
      return route.fulfill({ headers: corsHeaders, json: { redirect_url: returned } });
    });
    await useGateApp(page, { screens: null });
    await serveApp(page, config.app, { public_client: true });
  },
  steps: [
    {
      title: 'Prerequisite: be signed in to this app',
      run: async (page) => {
        await signedIn(page);
        await page.goto('/notes');
        await expectAppAt(page, '/notes');
        expect(new Set(clients)).toEqual(new Set([gateAppId]));
      },
    },
    {
      title: 'Open the sign-in page for the third-party app',
      run: async (page) => {
        clients = [];
        await page.goto(`/signin${request}`);
        await expect(signInForm(page)).toBeVisible();
      },
    },
    {
      title: 'Sign in with email and password',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page).toHaveURL((url) => url.pathname === '/two-factor-verify');
        await expect(page.getByRole('textbox', { name: 'Verification code', exact: true })).toBeVisible();
      },
    },
    {
      title: 'Type the authenticator code and return to the third-party app',
      run: async (page) => {
        await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');
        await expectAtOtherApp(page, returned);
        expect(codes).toEqual([expect.objectContaining({ parent_challenge_id: parent, code: '123456' })]);
        expect(new Set(clients)).toEqual(new Set([otherApp]));
      },
    },
    {
      title: 'Open this app again, still signed in',
      run: async (page) => {
        clients = [];
        await page.goto('/notes');
        await expectAppAt(page, '/notes');
        await expect.poll(() => new Set(clients)).toEqual(new Set([gateAppId]));
      },
    },
  ],
});
