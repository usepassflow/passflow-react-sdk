import { expect } from '../../../fixture';
import { serveApp, signInWithPassword } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { active, appId, button, cookieSession, email, openApp } from '../../cookie-app.helpers';
import { appOrigin } from '../../email-verification.helpers';
import { exchangePath, formSelector, watchFor } from '../../hosted-page.helpers';
import { err, mockRoute } from '../../push-runtime.helpers';
import { expectSignedInCard } from '../../screen-frame.helpers';

const accountPage = '/cookie-app/return/account';
const accessCookie = `pf_at_${appId}`;
const refreshCookie = `pf_rt_${appId}`;
const answer = { ...cookieSession(), cookies: [accessCookie, refreshCookie], token_type: 'Bearer' };

let challenges: unknown[] = [];
let exchanges: unknown[] = [];
let reads: Record<string, string>[] = [];

usecase({
  id: 'signin-cookie-tokens',
  title: 'Sign in to an app that keeps tokens in cookies',
  surface: 'sdk',
  family: 'sign-in',
  description:
    'The form is the usual one, but the server puts the access and refresh tokens in HttpOnly cookies and the page gets only the ID token. After a reload the cookies keep the user signed in. Such an app cannot use the hosted sign-in yet.',
  summary: 'The user signs in as usual. After a reload, the HttpOnly cookies keep them signed in.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/cookie-token-delivery#how-it-works',
  config: {
    app: {
      type: 'web',
      token_delivery_method: 'cookie',
      cookie_settings: { layout: 'parent_domain', domain: '<shared-domain>' },
      origins: ['<app-origin>'],
      pkce_enabled: true,
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
    },
    props: {
      PassflowProvider: { signInRequired: false, backend: '/api', upgrade: { interceptFetch: true } },
      PassflowFlow: {
        pathPrefix: '/cookie-app/return',
        location: '<from the app router>',
        navigate: '<from the app router>',
        federatedLanding: 'login-page',
        redirectUrl: accountPage,
      },
    },
    account:
      'the server is v0.182.0 or later: it sends token_delivery in the app settings and keeps the refresh token out of the answer',
  },
  mocksFrom: ['cookie-app.helpers.ts', 'federated-return-exchange.spec.ts'],
  mocks: async (page, config) => {
    challenges = [];
    exchanges = [];
    reads = [];
    // A PKCE app gets a code for the password. The exchange of the code sets the cookies.
    await mockRoute(page, '/auth/login', 'POST', (request) => {
      challenges.push(request.postDataJSON().code_challenge);
      return { json: { token_delivery: 'cookie', cookies: [], token_type: 'Bearer', code: 'sign-in-code' } };
    });
    await mockRoute(page, exchangePath, 'POST', (request) => {
      exchanges.push(request.postDataJSON());
      const attributes = 'HttpOnly; SameSite=Strict';
      return {
        json: answer,
        headers: {
          'set-cookie': [
            `${accessCookie}=access; Path=/; ${appOrigin.startsWith('https:') ? 'HttpOnly; Secure; SameSite=None' : attributes}`,
            `${refreshCookie}=refresh; Path=/auth; ${attributes}`,
          ].join('\n'),
        },
      };
    });
    await page.route(
      (url) => url.pathname === '/user/me',
      async (route) => {
        const headers = await route.request().allHeaders();
        const cors = { 'access-control-allow-origin': appOrigin, 'access-control-allow-credentials': 'true' };
        if (route.request().method() === 'OPTIONS') {
          return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': 'x-passflow-csrf' } });
        }
        reads.push(headers);
        const signedIn = headers.cookie?.includes(`${accessCookie}=access`);
        const reply = signedIn ? { json: { id: 'email-code-test-user', email } } : err(401, 'error.api.request.token.invalid');
        return route.fulfill({ ...reply, headers: cors });
      },
    );
    await serveApp(page, config.app, { defaults: { scopes: ['openid', 'offline', 'email'] }, token_delivery: 'cookie' });
  },
  steps: [
    {
      title: 'Open the sign-in form in the app',
      run: async (page) => {
        await openApp(page, 'return', {}, accountPage);
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        await expect(page.getByText('No active session', { exact: true })).toBeVisible();
      },
    },
    {
      title: 'Sign in, then reload the page and stay signed in',
      run: async (page) => {
        await signInWithPassword(page);
        await expect(page).toHaveURL(appOrigin + accountPage);
        await expectSignedInCard(page, button(page, 'Request another code'));
        await expect(active(page)).toBeVisible();
        expect(challenges).toEqual([expect.any(String)]);
        expect(exchanges).toEqual([expect.objectContaining({ authz_code: 'sign-in-code' })]);
        // The page can read one token, the ID token.
        const kept = await page.evaluate(() => Object.values({ ...localStorage, ...sessionStorage }));
        expect(kept.filter((value) => value.includes('eyJ'))).toEqual([answer.id_token]);
        expect(await page.evaluate(() => document.cookie)).toBe('');

        reads = [];
        const expectNoForm = await watchFor(page, formSelector);
        await page.reload();
        await expect(active(page)).toBeVisible();
        await expectSignedInCard(page, button(page, 'Request another code'));
        await expectNoForm();
        expect(reads.length).toBeGreaterThan(0);
        for (const headers of reads) {
          expect(headers).toMatchObject({ cookie: `${accessCookie}=access`, 'x-passflow-csrf': '1' });
          expect(headers).not.toHaveProperty('authorization');
        }
      },
    },
  ],
});
