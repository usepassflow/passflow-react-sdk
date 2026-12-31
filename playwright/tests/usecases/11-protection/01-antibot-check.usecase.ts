import { createHash } from 'node:crypto';
import { expect } from '../../../fixture';
import { serveApp } from '../../../usecases/mocks';
import { usecase } from '../../../usecases/runner';
import { expectSignedIn, tokens } from '../../email-verification.helpers';
import { corsHeaders, onFactorPost } from '../../enrollment-contract.helpers';
import { fillCredentials } from '../../passwordless-approval.helpers';

const answer = tokens();
const salt = 'usecase-salt';
const puzzle = {
  algorithm: 'SHA-256',
  app: 'test_app_id',
  exp: 4102444800,
  max: 8,
  salt,
  challenge: createHash('sha256').update(`${salt}:3`).digest('hex'),
  signature: 'server-signature',
};
const checking = 'Checking your browser…';

// The puzzle is held until the step after the one that shows the check.
let sendPuzzle = () => {};
let loginChecks: (string | undefined)[] = [];

usecase({
  id: 'antibot-check',
  title: 'The anti-bot check at sign-in',
  surface: 'sdk',
  family: 'protection',
  description:
    'On a human-only app the browser solves a small puzzle when the user signs in. The user does nothing: the form says it is checking the browser, then signs the user in.',
  summary: 'The form says it is checking the browser, solves the check by itself, and signs the user in.',
  docsSection: 'Apps and hosted login',
  docs: 'https://docs.usepassflow.com/guides/apps/bot-protection#step-1-make-the-app-human-only',
  config: {
    app: { bot_mode: 'human_only' },
    props: { PassflowProvider: { signInRequired: false }, PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['forced-challenge.spec.ts', 'enrollment-contract.helpers.ts'],
  mocks: async (page, config) => {
    loginChecks = [];
    const held = new Promise<void>((resolve) => {
      sendPuzzle = resolve;
    });
    await page.route(
      (url) => url.pathname === '/auth/anti-bot/challenge',
      async (route) => {
        const headers = {
          ...corsHeaders,
          'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
        };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        await held;
        return route.fulfill({ headers, json: puzzle });
      },
    );
    await onFactorPost(page, '/auth/login', (route) => {
      loginChecks.push(route.request().headers()['x-passflow-anti-bot']);
      return route.fulfill({ headers: corsHeaders, json: answer });
    });
    await serveApp(page, config.app, { bot_mode: 'human_only', anti_bot: { provider: 'builtin' } });
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
        await expect(page.getByText(checking)).toHaveCount(0);
      },
    },
    {
      title: 'Sign in while the browser is checked',
      run: async (page) => {
        await fillCredentials(page);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(page.getByRole('status').filter({ hasText: checking })).toBeVisible();
        expect(loginChecks).toEqual([]);
      },
    },
    {
      title: 'Pass the check and get signed in',
      run: async (page) => {
        sendPuzzle();
        await expectSignedIn(page, answer);
        expect(loginChecks).toEqual([expect.stringMatching(/.+/)]);
      },
    },
  ],
});
