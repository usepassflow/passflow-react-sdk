import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceErrorOfType } from '@/utils';
import { importUrl } from '@/utils/import-url';
import { forgetRiskAgents } from '@/utils/risk-ids';
import { type DeviceUIMode, type DeviceVerifyInfo, useDeviceVerify } from '../use-device-verify';

const antiBotToken = vi.fn();
// The Fingerprint agent's CDN module: stubbed, so nothing reaches the network.
vi.mock('@/utils/import-url', () => ({ importUrl: vi.fn() }));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => ({ antiBotToken }) }));

const info = (mode: DeviceUIMode): DeviceVerifyInfo => ({
  mode,
  user_code: 'WDJB-MJHT',
  app_name: 'Passflow CLI',
  csrf_token: 'csrf-1',
  methods: { password: true, passkey: true },
});

const reply = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

/** /oidc/device/authenticate for a user whose app requires a second factor. */
const owesSecondFactor = reply({
  approval_ticket: 'first-factor-ticket',
  email: 'jack@example.com',
  device_mode: 'consent',
  second_factor_required: true,
  second_factor_methods: ['totp', 'recovery_codes'],
});

describe('useDeviceVerify', () => {
  const originalLocation = window.location;
  const fetchMock = vi.fn();

  const mountReady = async (mode: DeviceUIMode) => {
    fetchMock.mockResolvedValueOnce(reply(info(mode)));
    const hook = renderHook(() => useDeviceVerify());
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    return hook;
  };

  const post = (index: number) => {
    const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
    return { url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> };
  };

  beforeEach(() => {
    fetchMock.mockReset();
    antiBotToken.mockReset();
    antiBotToken.mockResolvedValue(undefined);
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(window, 'location', { value: { search: '?user_code=WDJB-MJHT', href: '' }, writable: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  it('approves on one tap when the sign-in owes nothing more', async () => {
    const { result } = await mountReady('consent');
    fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));
    fetchMock.mockResolvedValueOnce(reply({}));

    await act(() => result.current.confirmWithPassword('jack@example.com', 'secret'));

    expect(result.current.status).toBe('done');
    expect(post(2)).toMatchObject({ url: '/oidc/device/approve', body: { approval_ticket: 'ticket' } });
  });

  it('stops a consent tap at the second factor, then approves with the ticket that answers', async () => {
    const { result } = await mountReady('consent');
    fetchMock.mockResolvedValueOnce(owesSecondFactor);

    await act(() => result.current.confirmWithPassword('jack@example.com', 'secret'));

    expect(result.current.status).toBe('second_factor');
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.isSecondFactorPending).toBe(true);
    expect(result.current.secondFactorMethods).toEqual(['totp', 'recovery_codes']);
    // A first factor alone must not reach the approval.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'both-factors-ticket' }));
    fetchMock.mockResolvedValueOnce(reply({}));
    await act(() => result.current.submitSecondFactor('totp', '123456'));

    expect(result.current.status).toBe('done');
    const secondFactor = post(2);
    expect(secondFactor.url).toBe('/oidc/device/second-factor');
    expect(secondFactor.headers['X-Passflow-CSRF']).toBe('csrf-1');
    expect(secondFactor.body).toEqual({
      approval_ticket: 'first-factor-ticket',
      method: 'totp',
      code: '123456',
      user_code: 'WDJB-MJHT',
    });
    expect(post(3)).toMatchObject({ url: '/oidc/device/approve', body: { approval_ticket: 'both-factors-ticket' } });
  });

  it.each([
    [6, 6],
    [8, 8],
    [undefined, undefined],
    [7, undefined],
    ['6', undefined],
  ])('reads the authenticator code length %o from the sign-in answer as %o', async (sent, expected) => {
    const { result } = await mountReady('consent');
    fetchMock.mockResolvedValueOnce(
      reply({
        approval_ticket: 'first-factor-ticket',
        second_factor_required: true,
        second_factor_methods: ['totp'],
        totp_digits: sent,
      }),
    );

    await act(() => result.current.confirmWithPassword('jack@example.com', 'secret'));

    expect(result.current.status).toBe('second_factor');
    expect(result.current.secondFactorTotpDigits).toBe(expected);
  });

  it('lands a full-login second factor on the approval screen, not past it', async () => {
    const { result } = await mountReady('full_login');
    fetchMock.mockResolvedValueOnce(owesSecondFactor);
    await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));
    expect(result.current.status).toBe('second_factor');

    fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'both-factors-ticket' }));
    await act(() => result.current.submitSecondFactor('recovery_codes', 'ABCD-EFGH-IJKL'));

    expect(result.current.status).toBe('signed_in');
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.isSecondFactorPending).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fetchMock.mockResolvedValueOnce(reply({}));
    await act(() => result.current.approve());
    expect(result.current.status).toBe('done');
    expect(post(3).body).toMatchObject({ approval_ticket: 'both-factors-ticket' });
  });

  it('keeps the second-factor step after a wrong code, with the page’s own words', async () => {
    const { result } = await mountReady('consent');
    fetchMock.mockResolvedValueOnce(owesSecondFactor);
    await act(() => result.current.confirmWithPassword('jack@example.com', 'secret'));

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockResolvedValueOnce(
      reply({ error: 'access_denied', reason: 'second_factor_invalid', error_description: 'operator detail' }, 401),
    );
    await act(() => result.current.submitSecondFactor('totp', '000000'));

    expect(result.current.status).toBe('second_factor');
    expect(result.current.isSecondFactorPending).toBe(true);
    expect(result.current.error?.type).toBe('second_factor_invalid');
    expect(result.current.error?.message).toBe(deviceErrorOfType('second_factor_invalid').message);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  describe('on an app that only lets humans sign in', () => {
    const builtin = { bot_mode: 'human_only', anti_bot: { provider: 'builtin' } } as const;
    const turnstile = {
      bot_mode: 'human_only',
      anti_bot: { provider: 'turnstile', site_key: '1x00000000000000000000AA' },
    } as const;

    const mountHumanOnly = async (settings: Partial<DeviceVerifyInfo>) => {
      fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), ...settings }));
      const hook = renderHook(() => useDeviceVerify());
      await waitFor(() => expect(hook.result.current.status).toBe('ready'));
      return hook;
    };

    for (const [name, settings] of [
      ['the built-in check', builtin],
      ['Turnstile', turnstile],
    ] as const) {
      it(`sends the anti-bot value with the password sign-in, for ${name}`, async () => {
        const { result } = await mountHumanOnly(settings);
        antiBotToken.mockResolvedValueOnce('anti-bot-value');
        fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

        await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

        expect(result.current.status).toBe('signed_in');
        expect(antiBotToken).toHaveBeenCalledWith({
          operation: 'device.authenticate',
          settings,
          device: { userCode: 'WDJB-MJHT', csrfToken: 'csrf-1' },
        });
        const authenticate = post(1);
        expect(authenticate.url).toBe('/oidc/device/authenticate');
        expect(authenticate.headers['X-Passflow-Anti-Bot']).toBe('anti-bot-value');
      });
    }

    it('sends the anti-bot value with the passkey start', async () => {
      const { result } = await mountHumanOnly(builtin);
      vi.stubGlobal('PublicKeyCredential', class {});
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      antiBotToken.mockResolvedValueOnce('passkey-value');
      fetchMock.mockResolvedValueOnce(reply({ error: 'access_denied', reason: 'passkey_failed' }, 400));

      await act(() => result.current.signInWithPasskey());

      expect(antiBotToken).toHaveBeenCalledWith(expect.objectContaining({ operation: 'device.passkey.start' }));
      expect(post(1).url).toBe('/oidc/device/passkey/start');
      expect(post(1).headers['X-Passflow-Anti-Bot']).toBe('passkey-value');
    });

    it('sends no anti-bot header when the check gives no value', async () => {
      const { result } = await mountHumanOnly(builtin);
      antiBotToken.mockResolvedValueOnce(undefined);
      fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(antiBotToken).toHaveBeenCalledOnce();
      expect(post(1).headers).not.toHaveProperty('X-Passflow-Anti-Bot');
    });

    it('asks for no check on an app that lets bots in', async () => {
      const { result } = await mountHumanOnly({ bot_mode: 'bot_friendly' });
      fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(antiBotToken).not.toHaveBeenCalled();
      expect(post(1).headers).not.toHaveProperty('X-Passflow-Anti-Bot');
    });

    it('shows the human-check copy, and sends nothing, when the check cannot give a value', async () => {
      const { result } = await mountHumanOnly(turnstile);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      antiBotToken.mockRejectedValueOnce(new Error('The anti-bot check is not ready'));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(result.current.status).toBe('ready');
      expect(result.current.error?.type).toBe('human_check_failed');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('the app the page is loaded for', () => {
    const replace = vi.fn();
    const at = (search: string) =>
      Object.defineProperty(window, 'location', {
        value: { search, href: `https://auth.example.com/oidc/device${search}`, replace },
        writable: true,
      });

    beforeEach(() => replace.mockReset());

    it('reloads with the code’s app id when the address names another app or none', async () => {
      at('?user_code=WDJB-MJHT&AppId=other-app');
      fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), app_id: 'code-app' }));
      const { result } = renderHook(() => useDeviceVerify());

      await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
      const url = new URL(replace.mock.calls[0][0] as string);
      expect(url.pathname).toBe('/oidc/device');
      expect(url.searchParams.get('app_id')).toBe('code-app');
      expect(url.searchParams.get('user_code')).toBe('WDJB-MJHT');
      expect([...url.searchParams.keys()].filter((key) => key.toLowerCase() === 'appid')).toEqual([]);
      expect(result.current.status).toBe('loading');
    });

    it('keeps a code typed by hand across the reload', async () => {
      at('');
      const { result } = renderHook(() => useDeviceVerify());
      await waitFor(() => expect(result.current.status).toBe('code_entry'));
      fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), app_id: 'code-app' }));

      act(() => result.current.submitCode('WDJB-MJHT'));

      await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
      expect(new URL(replace.mock.calls[0][0] as string).searchParams.get('user_code')).toBe('WDJB-MJHT');
    });

    it('stays when the address already names the code’s app', async () => {
      at('?user_code=WDJB-MJHT&app_id=code-app');
      fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), app_id: 'code-app' }));
      const { result } = renderHook(() => useDeviceVerify());

      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(replace).not.toHaveBeenCalled();
    });
  });

  describe('when the server names the check the sign-in must pass', () => {
    const forcedRefusal = (anti_bot?: unknown, reason = 'anti_bot_required') =>
      reply({ error: 'access_denied', reason, error_description: 'operator detail', ...(anti_bot ? { anti_bot } : {}) }, 403);
    const signedIn = () => reply({ approval_ticket: 'ticket', email: 'jack@example.com' });

    for (const [name, antiBot] of [
      ['the built-in check', { provider: 'builtin' }],
      ['Turnstile', { provider: 'turnstile', site_key: 'forced-site-key' }],
    ] as const) {
      it(`gets a value for ${name} on an app that lets bots in, and sends the sign-in once more with it`, async () => {
        const { result } = await mountReady('full_login');
        antiBotToken.mockResolvedValueOnce('forced-value');
        fetchMock.mockResolvedValueOnce(forcedRefusal(antiBot));
        fetchMock.mockResolvedValueOnce(signedIn());

        await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

        expect(result.current.status).toBe('signed_in');
        expect(antiBotToken).toHaveBeenCalledTimes(1);
        expect(antiBotToken).toHaveBeenCalledWith({
          operation: 'device.authenticate',
          settings: { bot_mode: 'human_only', anti_bot: antiBot },
          device: { userCode: 'WDJB-MJHT', csrfToken: 'csrf-1' },
        });
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(post(1).url).toBe('/oidc/device/authenticate');
        expect(post(1).headers).not.toHaveProperty('X-Passflow-Anti-Bot');
        expect(post(2).url).toBe('/oidc/device/authenticate');
        expect(post(2).headers['X-Passflow-Anti-Bot']).toBe('forced-value');
        expect(post(2).body).toEqual(post(1).body);
      });
    }

    it('shows the human-check copy after a second refusal, without a third try', async () => {
      const { result } = await mountReady('full_login');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      antiBotToken.mockResolvedValue('forced-value');
      fetchMock.mockResolvedValueOnce(forcedRefusal({ provider: 'builtin' }));
      fetchMock.mockResolvedValueOnce(forcedRefusal({ provider: 'builtin' }, 'anti_bot_failed'));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(result.current.status).toBe('ready');
      expect(result.current.error?.type).toBe('human_check_failed');
      expect(result.current.error?.message).toBe(deviceErrorOfType('human_check_failed').message);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('does not resend a refusal that names no check', async () => {
      const { result } = await mountReady('full_login');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      fetchMock.mockResolvedValueOnce(forcedRefusal(undefined));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(antiBotToken).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(result.current.error?.type).toBe('human_check_failed');
    });

    for (const [name, refusal] of [
      [
        'a refusal for another reason',
        () =>
          reply(
            { error: 'access_denied', reason: 'bad_credentials', error_description: 'x', anti_bot: { provider: 'builtin' } },
            401,
          ),
      ],
      [
        'a 403 that is not a missing or failed check',
        () =>
          reply(
            { error: 'access_denied', reason: 'hook_denied', error_description: 'x', anti_bot: { provider: 'builtin' } },
            403,
          ),
      ],
      [
        'an anti-bot reason on another status',
        () =>
          reply(
            {
              error: 'temporarily_unavailable',
              reason: 'anti_bot_required',
              error_description: 'x',
              anti_bot: { provider: 'builtin' },
            },
            503,
          ),
      ],
    ] as const) {
      it(`does not resend ${name}, even when it carries a check`, async () => {
        const { result } = await mountReady('full_login');
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        fetchMock.mockResolvedValueOnce(refusal());

        await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

        expect(antiBotToken).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result.current.status).toBe('ready');
      });
    }
  });

  describe('risk provider ids on the device sign-in', () => {
    type TelemetryWindow = Window & { GetTelemetryID?: (options: { publicToken: string }) => Promise<string> };
    const win = window as TelemetryWindow;
    const attackProtection = {
      fingerprint: { public_key: 'fp-public-key', region: 'eu' },
      stytch: { public_token: 'stytch-public-token' },
    };

    beforeEach(() => {
      forgetRiskAgents();
      let events = 0;
      let telemetry = 0;
      vi.mocked(importUrl).mockReset();
      vi.mocked(importUrl).mockResolvedValue({
        start: () => ({ get: async () => ({ event_id: `fp-event-${++events}` }) }),
      });
      win.GetTelemetryID = vi.fn(async () => `stytch-telemetry-${++telemetry}`);
    });

    afterEach(() => {
      delete win.GetTelemetryID;
    });

    const mountWith = async (extra: Partial<DeviceVerifyInfo> & Record<string, unknown>) => {
      fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), ...extra }));
      const hook = renderHook(() => useDeviceVerify());
      await waitFor(() => expect(hook.result.current.status).toBe('ready'));
      return hook;
    };

    it('sends the Fingerprint and Stytch ids the page info lists with the password sign-in', async () => {
      const { result } = await mountWith({ attack_protection: attackProtection });
      fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(result.current.status).toBe('signed_in');
      const authenticate = post(1);
      expect(authenticate.url).toBe('/oidc/device/authenticate');
      expect(authenticate.headers['X-Passflow-Fingerprint-Event']).toMatch(/^fp-event-\d+$/);
      expect(authenticate.headers['X-Passflow-Stytch-Telemetry']).toMatch(/^stytch-telemetry-\d+$/);
      expect(win.GetTelemetryID).toHaveBeenCalledWith(expect.objectContaining({ publicToken: 'stytch-public-token' }));
    });

    it('sends fresh ids again with the resend of a forced check', async () => {
      const { result } = await mountWith({ attack_protection: attackProtection });
      antiBotToken.mockResolvedValueOnce('forced-value');
      fetchMock.mockResolvedValueOnce(
        reply({ error: 'access_denied', reason: 'anti_bot_required', anti_bot: { provider: 'builtin' } }, 403),
      );
      fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(result.current.status).toBe('signed_in');
      const [first, second] = [post(1), post(2)];
      expect(first.headers['X-Passflow-Fingerprint-Event']).toBeTruthy();
      expect(second.headers['X-Passflow-Fingerprint-Event']).toBeTruthy();
      expect(second.headers['X-Passflow-Fingerprint-Event']).not.toBe(first.headers['X-Passflow-Fingerprint-Event']);
      expect(second.headers['X-Passflow-Stytch-Telemetry']).not.toBe(first.headers['X-Passflow-Stytch-Telemetry']);
    });

    it('sends no risk headers and loads nothing when the page info has no attack protection', async () => {
      const { result } = await mountWith({});
      fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(post(1).headers).not.toHaveProperty('X-Passflow-Fingerprint-Event');
      expect(post(1).headers).not.toHaveProperty('X-Passflow-Stytch-Telemetry');
      expect(importUrl).not.toHaveBeenCalled();
      expect(win.GetTelemetryID).not.toHaveBeenCalled();
    });

    it('still signs in, without the header, when an agent fails', async () => {
      vi.mocked(importUrl).mockReset();
      vi.mocked(importUrl).mockRejectedValue(new Error('blocked'));
      const { result } = await mountWith({ attack_protection: attackProtection });
      fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com' }));

      await act(() => result.current.signInWithPassword('jack@example.com', 'secret'));

      expect(result.current.status).toBe('signed_in');
      expect(post(1).headers).not.toHaveProperty('X-Passflow-Fingerprint-Event');
      expect(post(1).headers['X-Passflow-Stytch-Telemetry']).toMatch(/^stytch-telemetry-\d+$/);
    });
  });
});
