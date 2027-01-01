import { ANTI_BOT_HEADER_KEY, Passflow } from '@passflow/core';
import { waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appId,
  installLandingEnvironment,
  jwt,
  LandingTree,
  makeObserved,
  type Network,
  renderLanding,
} from './support/federated-harness';

let network: Network | undefined;
afterEach(() => {
  network?.restore();
  network = undefined;
  vi.restoreAllMocks();
});

const destination = 'https://rp.example.com/cb?code=c';
const antiBotRequired = {
  data: { error: { id: 'error.api.anti_bot.required', message: 'Anti-bot check required' } },
  status: 403,
};

/** Runs the exchange; the first answers are `firstAnswer` and `later`, every later one forwards to `destination`. */
async function runExchange(
  firstAnswer: { data: unknown; status?: number },
  ...later: Array<{ data: unknown; status?: number }>
) {
  network = installLandingEnvironment({ pathname: '/web/signin', search: `?appid=${appId}&parent_challenge_id=parent-1` });
  network.endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
  const answers = [firstAnswer, ...later];
  const endpoints = network.endpoints;
  const get = endpoints.get.bind(endpoints);
  vi.spyOn(endpoints, 'get').mockImplementation((path: string) =>
    path === '/auth/session/exchange' ? (answers.shift() ?? { data: { redirect_url: destination } }) : get(path),
  );
  endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
  vi.spyOn(window.location, 'assign');
  renderLanding({ observed: makeObserved(), flow: false });
  await network.releaseSettings();
  return () => network!.requests.filter((request) => request.path === '/auth/session/exchange');
}

describe('session exchange under an OIDC parent', () => {
  it('exchanges only the hosted cookie with expired stored tokens and never refreshes', async () => {
    network = installLandingEnvironment({ pathname: '/web/signin', search: `?appid=${appId}&parent_challenge_id=parent-1` });
    new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false }).setTokens({
      access_token: jwt({ type: 'access', exp: 1_000 }),
      refresh_token: jwt({ type: 'refresh' }),
    });
    // Answer an erroneous refresh too, so a refresh regression fails an assertion rather than hanging.
    network.endpoints.set('/auth/refresh', {
      data: { access_token: jwt({ type: 'access', fresh: true }), refresh_token: jwt({ type: 'refresh' }) },
    });
    network.endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
    const destination = 'https://rp.example.com/cb?code=c';
    network.endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });

    const assign = vi.spyOn(window.location, 'assign');
    renderLanding({ observed: makeObserved(), flow: false });
    await network.releaseSettings();
    await waitFor(() => expect(network!.forwards).toEqual([destination]));

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(destination);
    const exchanges = network.requests.filter((request) => request.path === '/auth/session/exchange');
    expect(exchanges).toHaveLength(1);
    const exchange = exchanges[0]!;
    expect(exchange.method.toUpperCase()).toBe('POST');
    expect(exchange.body).toEqual({ parent_challenge_id: 'parent-1' });
    const headers = new Headers(exchange.headers);
    expect(headers.get('X-Passflow-ClientID')).toBe(appId);
    expect(headers.has('Authorization')).toBe(false);
    expect(network.requests.filter((request) => request.path === '/auth/refresh')).toEqual([]);
  });

  it.each(['/oidc/device', '/oidc/device/', '/x/oidc/device'])('never exchanges on the device page at %s', async (pathname) => {
    network = installLandingEnvironment({ pathname, search: `?appid=${appId}&parent_challenge_id=parent-1` });
    network.endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
    network.endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
    renderLanding({ observed: makeObserved(), flow: false });
    await network.releaseSettings();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(network.requests.filter((request) => request.path === '/auth/session/exchange')).toEqual([]);
    expect(network.forwards).toEqual([]);
  });

  it.each([
    '/web/recovery',
    '/web/recovery/',
    '/recovery',
    '/web/password/reset',
    '/password/reset/',
    '/web#/recovery',
    '/web#/password/reset?token=t',
    '/web#recovery',
    '/web#password/reset?token=t',
  ])('never exchanges at %s, nor at the login form after it', async (path) => {
    const [pathname = '', hash = ''] = path.split(/(?=#)/);
    network = installLandingEnvironment({ pathname, search: `?appid=${appId}&parent_challenge_id=parent-1` });
    window.history.replaceState(null, '', window.location.search + hash);
    network.endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
    network.endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
    const view = renderLanding({ observed: makeObserved(), flow: false });
    await network.releaseSettings();
    window.history.replaceState(null, '', `/web/signin${window.location.search}`);
    view.rerender(<LandingTree observed={makeObserved()} flow={false} />);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(network.requests.filter((request) => request.path === '/auth/session/exchange')).toEqual([]);
    expect(network.forwards).toEqual([]);
  });

  describe('on a page opened with a refused sign-in', () => {
    const open = (error: string) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      network = installLandingEnvironment({
        pathname: '/web/signin',
        search: `?appid=${appId}&parent_challenge_id=parent-1&error=${error}&connection_id=conn-1`,
      });
      network.endpoints.set('/oidc/requests/parent-1', { data: {}, status: 404 });
      network.endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
      return network;
    };
    const exchanges = () => network!.requests.filter((request) => request.path === '/auth/session/exchange');

    it.each([true, false])('never lets another live session finish the request (StrictMode: %s)', async (strict) => {
      const { releaseSettings } = open('error.company.login_required');
      const view = renderLanding({ observed: makeObserved() }, strict);
      await releaseSettings();
      await view.findByText('To use this email address, log in through your company.');
      await waitFor(() => expect(window.location.search).toBe(`?appid=${appId}&parent_challenge_id=parent-1&prompt=login`));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(exchanges()).toEqual([]);
      expect(network!.forwards).toEqual([]);
    });

    it('still exchanges beside any other error', async () => {
      const { releaseSettings } = open('error.sso.unavailable');
      renderLanding({ observed: makeObserved(), flow: false });
      await releaseSettings();
      await waitFor(() => expect(network!.forwards).toEqual([destination]));
      expect(exchanges()).toHaveLength(1);
    });
  });

  it('sends the exchange once more with an anti-bot token when the server asks for one', async () => {
    const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('solved-token');
    const exchanges = await runExchange(antiBotRequired);
    await waitFor(() => expect(network!.forwards).toEqual([destination]));
    expect(token).toHaveBeenCalledWith({ operation: 'session.exchange' });
    expect(exchanges()).toHaveLength(2);
    expect(new Headers(exchanges()[0]!.headers).has(ANTI_BOT_HEADER_KEY)).toBe(false);
    expect(new Headers(exchanges()[1]!.headers).get(ANTI_BOT_HEADER_KEY)).toBe('solved-token');
  });

  it('asks for no anti-bot token when the server does not refuse the exchange', async () => {
    const token = vi.spyOn(Passflow.prototype, 'antiBotToken');
    const exchanges = await runExchange({ data: { redirect_url: destination } });
    await waitFor(() => expect(network!.forwards).toEqual([destination]));
    expect(token).not.toHaveBeenCalled();
    expect(exchanges()).toHaveLength(1);
    expect(new Headers(exchanges()[0]!.headers).has(ANTI_BOT_HEADER_KEY)).toBe(false);
  });

  it('keeps the refusal when no token can be made', async () => {
    const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockRejectedValue(new Error('The anti-bot solve failed'));
    const exchanges = await runExchange(antiBotRequired);
    await waitFor(() => expect(token).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(exchanges()).toHaveLength(1);
    expect(network!.forwards).toEqual([]);
  });

  describe('when the server names the check to pass', () => {
    const forced = (id: string, anti_bot?: unknown) => ({
      data: { error: { id, message: 'Anti-bot check required', status: 403 }, ...(anti_bot ? { anti_bot } : {}) },
      status: 403,
    });

    it.each([
      ['required', 'error.api.anti_bot.required', { provider: 'builtin' }],
      ['failed', 'error.api.anti_bot.failed', { provider: 'turnstile', site_key: 'forced-site-key' }],
    ])('gets a value for the named check (%s) and sends the exchange once more with it', async (_, id, antiBot) => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('forced-token');
      const exchanges = await runExchange(forced(id, antiBot));
      await waitFor(() => expect(network!.forwards).toEqual([destination]));

      expect(token).toHaveBeenCalledTimes(1);
      expect(token).toHaveBeenCalledWith({
        operation: 'session.exchange',
        settings: { bot_mode: 'human_only', anti_bot: antiBot },
      });
      expect(exchanges()).toHaveLength(2);
      expect(new Headers(exchanges()[0]!.headers).has(ANTI_BOT_HEADER_KEY)).toBe(false);
      expect(new Headers(exchanges()[1]!.headers).get(ANTI_BOT_HEADER_KEY)).toBe('forced-token');
      expect(exchanges()[1]!.body).toEqual(exchanges()[0]!.body);
    });

    it('stops after one resend when the server refuses the named check again', async () => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('forced-token');
      const refusal = forced('error.api.anti_bot.failed', { provider: 'builtin' });
      const exchanges = await runExchange(refusal, refusal);
      await waitFor(() => expect(exchanges()).toHaveLength(2));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(exchanges()).toHaveLength(2);
      expect(token).toHaveBeenCalledTimes(1);
      expect(network!.forwards).toEqual([]);
    });

    it('does not resend a failed check that names nothing', async () => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('unused-token');
      const exchanges = await runExchange(forced('error.api.anti_bot.failed'));
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(token).not.toHaveBeenCalled();
      expect(exchanges()).toHaveLength(1);
      expect(network!.forwards).toEqual([]);
    });

    it('under prompt=none keeps the refusal of a named vendor check, draws no widget and answers interaction_required', async () => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('unused-token');
      network = installLandingEnvironment({ pathname: '/web/signin', search: `?appid=${appId}&parent_challenge_id=parent-1` });
      network.endpoints.set('/oidc/requests/parent-1', {
        data: { redirect_uri: 'https://rp.example.com/cb', state: 'rp-state', oidc_prompt_none: true },
      });
      network.endpoints.set(
        '/auth/session/exchange',
        forced('error.api.anti_bot.required', { provider: 'turnstile', site_key: 'forced-site-key' }),
      );
      const assign = vi.spyOn(window.location, 'assign');
      renderLanding({ observed: makeObserved(), flow: false });
      await network.releaseSettings();

      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
      const answer = new URL(String(assign.mock.calls[0]![0]));
      expect(answer.origin + answer.pathname).toBe('https://rp.example.com/cb');
      expect(answer.searchParams.get('error')).toBe('interaction_required');
      expect(answer.searchParams.get('state')).toBe('rp-state');
      expect(token).not.toHaveBeenCalled();
      expect(network.requests.filter((request) => request.path === '/auth/session/exchange')).toHaveLength(1);
      expect(document.querySelector('[data-anti-bot-provider]')).toBeNull();
    });

    const promptNoneExchange = async (antiBot: { provider: string; site_key?: string }) => {
      network = installLandingEnvironment({ pathname: '/web/signin', search: `?appid=${appId}&parent_challenge_id=parent-1` });
      network.endpoints.set('/oidc/requests/parent-1', {
        data: { redirect_uri: 'https://rp.example.com/cb', state: 'rp-state', oidc_prompt_none: true },
      });
      const answers = [antiBotRequired];
      const endpoints = network.endpoints;
      const get = endpoints.get.bind(endpoints);
      vi.spyOn(endpoints, 'get').mockImplementation((path: string) =>
        path === '/auth/session/exchange' ? (answers.shift() ?? { data: { redirect_url: destination } }) : get(path),
      );
      endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
      const assign = vi.spyOn(window.location, 'assign');
      renderLanding({ observed: makeObserved(), flow: false });
      await network.releaseSettings({ ...network.settingsData, bot_mode: 'human_only', anti_bot: antiBot });
      return { assign, exchanges: () => network!.requests.filter((request) => request.path === '/auth/session/exchange') };
    };

    it('under prompt=none answers interaction_required at once for a human_only app whose own check is a vendor widget', async () => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('unused-token');
      const { assign, exchanges } = await promptNoneExchange({ provider: 'turnstile', site_key: 'own-site-key' });

      // The default waitFor timeout (1 s) is far below the 10 s a widget would be waited for.
      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
      expect(new URL(String(assign.mock.calls[0]![0])).searchParams.get('error')).toBe('interaction_required');
      expect(token).not.toHaveBeenCalled();
      expect(exchanges()).toHaveLength(1);
      expect(document.querySelector('[data-anti-bot-provider]')).toBeNull();
    });

    it('under prompt=none still solves a human_only app’s own built-in check and sends the exchange once more', async () => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockResolvedValue('solved-token');
      const { exchanges } = await promptNoneExchange({ provider: 'builtin' });

      await waitFor(() => expect(network!.forwards).toEqual([destination]));
      expect(token).toHaveBeenCalledWith({ operation: 'session.exchange' });
      expect(exchanges()).toHaveLength(2);
      expect(new Headers(exchanges()[1]!.headers).get(ANTI_BOT_HEADER_KEY)).toBe('solved-token');
    });

    it('keeps the refusal when no value can be made for the named check', async () => {
      const token = vi.spyOn(Passflow.prototype, 'antiBotToken').mockRejectedValue(new Error('no widget'));
      const exchanges = await runExchange(forced('error.api.anti_bot.required', { provider: 'turnstile', site_key: 'k' }));
      await waitFor(() => expect(token).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(exchanges()).toHaveLength(1);
      expect(network!.forwards).toEqual([]);
    });
  });
});
