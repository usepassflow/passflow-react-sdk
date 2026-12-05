import { createHash } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { expect, test } from '../fixture';
import { corsHeaders } from './enrollment-contract.helpers';
import { errorBody, expectSignedIn, submitCredentials, tokens } from './email-verification.helpers';
import { fillCredentials, setupPasswordless } from './passwordless-approval.helpers';

// The server's attack protection can answer a sign-in on a bot_friendly app (no anti_bot block in its
// settings) with a 403 that names the check to pass. Every Passflow and vendor URL is mocked: vendor
// hosts are aborted, and a fake Turnstile global stands in for the real widget.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const antiBotCopy = 'We could not confirm you are human. Try again.';
const refusedCopy = 'Sign-ups from this network are paused. Contact the app owner.';
const forcedSiteKey = 'forced-turnstile-site-key';
const vendorHosts = /^https:\/\/(?:challenges\.cloudflare\.com|js\.hcaptcha\.com|www\.google\.com\/recaptcha|fpjscdn\.net|elements\.stytch\.com)\//;

/** A Turnstile stand-in installed before the app loads: the loader finds the global and adds no script. */
const installFakeTurnstile = async (page: Page) => {
  const sitekeys: string[] = [];
  await page.exposeFunction('__recordTurnstileSitekey', (sitekey: string) => {
    sitekeys.push(sitekey);
  });
  await page.addInitScript(() => {
    type Options = { sitekey: string; callback: (token: string) => void };
    const record = { render: 0, execute: 0, sitekeys: [] as string[] };
    const widgets = new Map<string, Options>();
    (window as unknown as { __fakeTurnstile: typeof record }).__fakeTurnstile = record;
    (window as unknown as { turnstile: unknown }).turnstile = {
      render: (container: HTMLElement, options: Options) => {
        record.render += 1;
        record.sitekeys.push(options.sitekey);
        void (window as unknown as { __recordTurnstileSitekey: (key: string) => Promise<void> }).__recordTurnstileSitekey(
          options.sitekey,
        );
        const id = `fake-turnstile-${record.render}`;
        widgets.set(id, options);
        const marker = document.createElement('span');
        marker.dataset.fakeWidgetId = id;
        marker.textContent = 'Turnstile (fake)';
        container.appendChild(marker);
        return id;
      },
      execute: (id: string) => {
        record.execute += 1;
        const token = `turnstile-token-${record.execute}`;
        setTimeout(() => widgets.get(id)?.callback(token), 0);
      },
      reset: () => undefined,
      remove: (id: string) => {
        widgets.delete(id);
        document.querySelector(`[data-fake-widget-id="${id}"]`)?.remove();
      },
    };
  });
  return sitekeys;
};

/** A cross-origin POST the test answers in order; preflights are allowed with whatever headers they ask for. */
async function answerPosts(page: Page, path: string, answers: Array<{ status?: number; json: unknown }>) {
  const posts: Array<{ headers: Record<string, string>; body: unknown }> = [];
  await page.route((url) => url.pathname === path, async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
      });
      return;
    }
    const index = posts.push({ headers: request.headers(), body: request.postDataJSON() }) - 1;
    const answer = answers[Math.min(index, answers.length - 1)]!;
    await route.fulfill({ status: answer.status ?? 200, json: answer.json, headers: corsHeaders });
  });
  return posts;
}

const forcedRefusal = (antiBot: Record<string, string>, id = 'error.api.anti_bot.required') => ({
  status: 403,
  json: { ...errorBody(id, 'Anti-bot check required', 403, '/auth/login'), anti_bot: antiBot },
});

const vendorRequests = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  vendorRequests.set(page, seen);
  page.on('request', (request) => {
    if (vendorHosts.test(request.url())) seen.push(request.url());
  });
  await page.route(vendorHosts, (route) => route.abort());
  await setupPasswordless(page, { pkce: false });
});

test.afterEach(async ({ page }) => {
  expect(vendorRequests.get(page), 'vendor network requests').toEqual([]);
});

const signIn = async (page: Page) => {
  await page.goto('http://localhost:5173/web/signin');
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
};

test('R2 a forced Turnstile check on a bot_friendly sign-in draws the widget and resends with its token', async ({ page }) => {
  const sitekeys = await installFakeTurnstile(page);
  const issued = tokens();
  const logins = await answerPosts(page, '/auth/login', [
    forcedRefusal({ provider: 'turnstile', site_key: forcedSiteKey }),
    { json: issued },
  ]);

  await signIn(page);

  await expect(page.getByText('Turnstile (fake)', { exact: true })).toBeAttached();
  await expect.poll(() => logins.length).toBe(2);
  expect(logins[0]!.headers['x-passflow-anti-bot']).toBeUndefined();
  expect(logins[1]!.headers['x-passflow-anti-bot']).toBe('turnstile-token-1');
  expect(logins[1]!.body).toEqual(logins[0]!.body);
  expect(new Set(sitekeys)).toEqual(new Set([forcedSiteKey]));
  await expectSignedIn(page, issued);
});

test('R2 a second refusal of the forced check shows the anti-bot error on the form', async ({ page }) => {
  await installFakeTurnstile(page);
  const refusal = forcedRefusal({ provider: 'turnstile', site_key: forcedSiteKey });
  const logins = await answerPosts(page, '/auth/login', [refusal, forcedRefusal({ provider: 'turnstile', site_key: forcedSiteKey }, 'error.api.anti_bot.failed')]);

  await signIn(page);

  await expect(page.getByText(antiBotCopy, { exact: true })).toBeVisible();
  expect(logins).toHaveLength(2);
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('access'))).toBeNull();
});

test('R2 a forced built-in check shows "Checking your browser…" on a bot_friendly sign-in, then signs in', async ({ page }) => {
  const issued = tokens();
  const logins = await answerPosts(page, '/auth/login', [forcedRefusal({ provider: 'builtin' }), { json: issued }]);
  const salt = 'forced-salt';
  const answer = 3;
  const challenge = {
    algorithm: 'SHA-256',
    app: 'non-default-app',
    exp: 4102444800,
    max: 8,
    salt,
    challenge: createHash('sha256').update(`${salt}:${answer}`).digest('hex'),
    signature: 'server-signature',
  };
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/auth/anti-bot/challenge', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*' },
      });
      return;
    }
    await held;
    await route.fulfill({ json: challenge, headers: corsHeaders });
  });

  await signIn(page);

  await expect(page.getByRole('status').filter({ hasText: 'Checking your browser…' })).toBeVisible();
  release();
  await expect.poll(() => logins.length).toBe(2);
  expect(logins[0]!.headers['x-passflow-anti-bot']).toBeUndefined();
  expect(logins[1]!.headers['x-passflow-anti-bot']).toBeTruthy();
  await expectSignedIn(page, issued);
  await expect(page.getByText('Checking your browser…')).toHaveCount(0);
});

test("R5 a sign-up refused by attack protection shows the server's message", async ({ page }) => {
  const registers = await answerPosts(page, '/auth/register', [
    { status: 403, json: errorBody('error.api.sign_in.refused', refusedCopy, 403, '/auth/register') },
  ]);

  await submitCredentials(page, 'signup');

  await expect(page.getByText(refusedCopy, { exact: true })).toBeVisible();
  expect(registers).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
});
