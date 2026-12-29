import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { errorBody, jwt, password, tokens } from './email-verification.helpers';

// The tools an agent in the browser gets from the sign-in and sign-up forms, on a page with a fake model-context API.
type Tool = { name: string; execute: (args: unknown) => Promise<{ content: { text: string }[] }> };
type AgentWindow = { agentTools: Map<string, Tool> };

const strategies = [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }];
const invite_token = jwt({ type: 'invite', tenant_name: 'My Workspace', inviter_name: 'Alex Morgan' });

const open = async (page: Page, settings: Record<string, unknown> = {}) => {
  await page.addInitScript(() => {
    const tools = new Map<string, Tool>();
    (window as unknown as AgentWindow).agentTools = tools;
    Object.defineProperty(document, 'modelContext', {
      value: {
        registerTool: (tool: Tool, { signal }: { signal: AbortSignal }) => {
          tools.set(tool.name, tool);
          signal.addEventListener('abort', () => tools.get(tool.name) === tool && tools.delete(tool.name));
        },
      },
    });
  });
  await page.route('**/app/settings', (route) =>
    route.fulfill({
      json: { type: 'web', active: true, pkce_enabled: true, auth_strategies: strategies, defaults: {}, ...settings },
    }),
  );
  const query = new URLSearchParams({ to: '/in-app/home', app_id: 'test_app_id', invite_token });
  await page.goto(`/in-app/signin?${query}`);
  await expect.poll(() => toolNames(page)).toContain('sign_in_password');
};

const toolNames = (page: Page) => page.evaluate(() => [...(window as unknown as AgentWindow).agentTools.keys()]);

const call = (page: Page, name: string, args: Record<string, string> = {}) =>
  page.evaluate(
    async ([tool, input]) => (await (window as unknown as AgentWindow).agentTools.get(tool)?.execute(input))?.content[0]?.text,
    [name, args] as const,
  );

test('an agent opens the sign-up form and comes back, and the invitation stays in the address', async ({ page }) => {
  await open(page);

  expect(await call(page, 'open_sign_up')).toContain('The sign-up form is opening.');
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/in-app/signup');
  const address = new URL(page.url()).searchParams;
  expect([address.get('app_id'), address.get('invite_token')]).toEqual(['test_app_id', invite_token]);
  await expect.poll(() => toolNames(page)).toContain('open_sign_in');
  expect(await toolNames(page)).not.toContain('open_sign_up');

  expect(await call(page, 'open_sign_in')).toContain('The sign-in form is opening.');
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(page).toHaveURL(
    (url) => url.pathname === '/in-app/signin' && url.searchParams.get('invite_token') === invite_token,
  );
});

test('without a sign-up link there is no tool for it', async ({ page }) => {
  await open(page, { registration_allowed: false });
  await expect(page.getByRole('link', { name: 'Sign Up' })).toHaveCount(0);
  expect(await toolNames(page)).not.toContain('open_sign_up');
});

test('an agent signs in with one call, and the page moves on by itself', async ({ page }) => {
  await page.route('**/auth/login', (route) => route.fulfill({ json: tokens() }));
  await open(page);

  expect(await call(page, 'sign_in_password', { identifier: 'mailbox@example.com', password })).toBe(
    'The user is signed in. Nothing else is needed; the page moves on by itself.',
  );
  await expect(page.getByRole('button', { name: /mailbox@example\.com/ })).toBeVisible();
});

test('an agent is told of a rate limit in the words of the server', async ({ page }) => {
  const text = 'Too many requests. Please try again later.';
  await page.route('**/auth/login', (route) =>
    route.fulfill({ status: 429, json: errorBody('error.api.rate_limited', text, 429, '/auth/login') }),
  );
  await open(page);

  expect(await call(page, 'sign_in_password', { identifier: 'mailbox@example.com', password })).toBe(text);
});

test('an agent is told of a second factor that is still owed', async ({ page }) => {
  await page.route('**/auth/login', (route) =>
    route.fulfill({
      json: { requires_2fa: true, tfa_token: jwt({ type: 'tfa', challenge_id: 'pending' }), two_factor_methods: ['totp'] },
    }),
  );
  await open(page);

  expect(await call(page, 'sign_in_password', { identifier: 'mailbox@example.com', password })).toBe(
    'The sign-in needs a second factor. Ask the user to finish it on the page.',
  );
});
