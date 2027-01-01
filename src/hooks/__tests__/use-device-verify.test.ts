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
    fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'ticket', email: 'jack@example.com', claims: [] }));
    fetchMock.mockResolvedValueOnce(reply({}));

    await act(() => result.current.confirmWithPassword('jack@example.com', 'secret'));

    expect(result.current.status).toBe('done');
    expect(post(2)).toMatchObject({ url: '/oidc/device/approve', body: { approval_ticket: 'ticket' } });
  });

  it.each(['consent', 'full_login'] as const)('refuses a %s code when the info lists no way to sign in', async (mode) => {
    fetchMock.mockResolvedValueOnce(reply({ ...info(mode), methods: { password: false, passkey: false } }));
    const { result } = renderHook(() => useDeviceVerify());
    await waitFor(() => expect(result.current.status).not.toBe('loading'));

    expect(result.current.status).toBe('refused');
  });

  it.each([
    ['password', 'passkey'],
    ['passkey', 'password'],
  ] as const)('keeps the page when only the %s is turned off, for a sign-in with the %s', async (off, left) => {
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await mountReady('full_login');
    const methods = { password: true, passkey: true, [off]: false };
    fetchMock.mockResolvedValueOnce(
      reply({ error: 'access_denied', reason: 'error.request.challenge.unsupported.by.app' }, 401),
    );
    fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), methods }));

    await act(() =>
      off === 'passkey' ? result.current.signInWithPasskey() : result.current.signInWithPassword('jack@example.com', 'secret'),
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.info?.methods[left]).toBe(true);
    expect(result.current.info?.methods[off]).toBe(false);
    expect(result.current.error?.type).toBe('mode_disabled');
  });

  it.each(['password', 'passkey'] as const)('stops when the server refuses the %s and has no other way', async (method) => {
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await mountReady('full_login');
    const reason = 'error.request.challenge.unsupported.by.app';
    fetchMock.mockResolvedValueOnce(reply({ error: 'access_denied', reason }, 401));
    fetchMock.mockResolvedValueOnce(reply({ ...info('full_login'), methods: { password: false, passkey: false } }));

    await act(() =>
      method === 'passkey'
        ? result.current.signInWithPasskey()
        : result.current.signInWithPassword('jack@example.com', 'secret'),
    );

    await waitFor(() => expect(result.current.status).toBe('refused'));
    expect(result.current.error?.type).toBe('mode_disabled');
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

    fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'both-factors-ticket', claims: [] }));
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
    ['/x/oidc/device', '/x/oidc/device'],
    ['/x/oidc/device/', '/x/oidc/device'],
    ['/activate', '/oidc/device'],
    ['//evil.example/oidc/device', '/oidc/device'],
  ])('on %s sends every request under %s', async (pathname, base) => {
    Object.assign(window.location, { pathname });
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await mountReady('consent');
    fetchMock.mockResolvedValueOnce(reply({ error: 'access_denied', reason: 'passkey_failed' }, 400));
    await act(() => result.current.signInWithPasskey());
    fetchMock.mockResolvedValueOnce(owesSecondFactor);
    await act(() => result.current.confirmWithPassword('jack@example.com', 'secret'));
    fetchMock.mockResolvedValueOnce(reply({ approval_ticket: 'both-factors-ticket', claims: [] }));
    fetchMock.mockResolvedValueOnce(reply({}));
    await act(() => result.current.submitSecondFactor('totp', '123456'));

    expect(result.current.status).toBe('done');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${base}/info?user_code=WDJB-MJHT`,
      `${base}/passkey/start`,
      `${base}/authenticate`,
      `${base}/second-factor`,
      `${base}/approve`,
    ]);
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

  describe('device scope choices', () => {
    const scoped = { entry: 'claim:email', name: 'email', kind: 'scope', scope: 'email' };
    const access = { entry: scoped.entry, name: 'email', kind: 'access_list' };
    const custom = { entry: 'claim:plan', name: 'plan', kind: 'custom', description: 'Your plan' };
    const scopes = ['email', 'openid', 'offline_access'];
    const remaining = ['openid', 'offline_access'];
    const email = 'ada@example.com';
    const user_code = 'WDJB-MJHT';
    const signedIn = {
      approval_ticket: 'current',
      email,
      device_mode: 'consent',
      claims: [scoped],
      required_scopes: ['openid'],
    };
    const approval = (granted_scopes: string[], approval_ticket = 'current') => ({
      user_code,
      approval_ticket,
      granted_scopes,
    });
    const rejected = () => reply({ error: 'invalid_request', error_description: 'failed to approve this request' }, 400);

    const start = async (overrides: Partial<DeviceVerifyInfo> = {}) => {
      const initial: DeviceVerifyInfo = {
        ...info('consent'),
        scopes,
        scope_metadata: scopes.map((scope) => ({ scope, label: scope, description: '', required: scope === 'openid' })),
        claims: [scoped],
        ...overrides,
      };
      const responses: Response[] = [reply(initial)];
      const requests: { url: string; body: Record<string, unknown> }[] = [];
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') requests.push({ url, body: JSON.parse(String(init.body)) });
        return responses.shift() ?? reply({ error: 'unexpected request' }, 500);
      });
      const bodies = (path: string) => requests.filter(({ url }) => url === `/oidc/device/${path}`).map(({ body }) => body);
      const { result } = renderHook(() => useDeviceVerify());
      await waitFor(() => expect(result.current.status).toBe('ready'));
      return {
        result,
        bodies,
        respond: (...answers: Response[]) => responses.push(...answers),
        toggle: (scope: string) => act(() => result.current.toggleScope(scope)),
        tap: (address = email) => act(() => result.current.confirmWithPassword(address, 'secret')),
        passkey: () => act(() => result.current.confirmWithPasskey()),
        factor: () => act(() => result.current.submitSecondFactor('totp', '123456')),
        approve: () => act(() => result.current.approve()),
      };
    };

    const passkeyStart = () => {
      const bytes = (value: number) => new Uint8Array([value]).buffer;
      class Credential {
        id = 'AQ';
        rawId = bytes(1);
        type = 'public-key';
        authenticatorAttachment = 'platform';
        response = { authenticatorData: bytes(2), clientDataJSON: bytes(3), signature: bytes(4), userHandle: bytes(5) };
        getClientExtensionResults = () => ({});
      }
      vi.stubGlobal('PublicKeyCredential', Credential);
      vi.stubGlobal('navigator', { credentials: { get: async () => new Credential() } });
      const publicKey = { challenge: 'AQID', rpId: 'localhost', allowCredentials: [], userVerification: 'preferred' };
      return reply({ challenge_id: 'challenge-1', publicKey });
    };

    it('starts all scopes on and locks required scopes', async () => {
      const { result, toggle } = await start({
        resources: [
          {
            uri: 'https://api.example',
            scopes: [
              { scope: 'email', label: 'Email', default_on: false },
              { scope: 'offline_access', label: 'Stay signed in', required: true },
            ],
          },
        ],
      });
      expect(result.current.grantedScopes).toEqual(scopes);
      expect(result.current.claims).toEqual([scoped]);
      expect(new Set(result.current.requiredScopes)).toEqual(new Set(remaining));
      toggle('openid');
      toggle('offline_access');
      toggle('email');
      expect(result.current.grantedScopes).toEqual(remaining);
      toggle('email');
      expect(result.current.grantedScopes).toEqual(scopes);
    });

    it('omits granted_scopes only for a device without scopes', async () => {
      const { result, tap, respond, bodies } = await start({ scopes: [], scope_metadata: [], claims: [] });
      expect(result.current.noScopeOn).toBe(false);
      respond(reply({ ...signedIn, claims: [], required_scopes: [] }), reply({ approved: true }));
      await tap();
      expect(result.current.status).toBe('done');
      expect(bodies('approve')).toEqual([{ user_code, approval_ticket: 'current' }]);
    });

    it('sends every requested scope in order in passkey mode', async () => {
      const { result, passkey, respond, bodies } = await start({ mode: 'passkey', user_code: undefined, claims: [] });
      respond(passkeyStart(), reply({ ...signedIn, device_mode: 'passkey', claims: [] }), reply({ approved: true }));
      await passkey();
      expect(result.current.status).toBe('done');
      expect(bodies('authenticate')).toMatchObject([{ method: 'passkey' }]);
      expect(bodies('approve')).toEqual([approval(scopes)]);
    });

    type TapCase = {
      change: string;
      preview?: DeviceVerifyInfo['claims'];
      final: DeviceVerifyInfo['claims'];
      off?: 'email' | 'offline_access';
      required?: string[];
      review: boolean;
      grants: string[];
    };
    const cases: TapCase[] = [
      { change: 'identical entries', final: [scoped], review: false, grants: scopes },
      { change: 'a removed entry', final: [], review: false, grants: scopes },
      { change: 'a removed requirement', final: [scoped], required: [], review: false, grants: scopes },
      {
        change: 'a custom claim already named on the access list',
        preview: [access],
        final: [access, { ...access, kind: 'custom', description: 'Your email address' }],
        review: false,
        grants: scopes,
      },
      {
        change: 'email_verified added under disabled email',
        final: [scoped, { ...scoped, name: 'email_verified', entry: 'claim:email_verified' }],
        off: 'email',
        review: false,
        grants: remaining,
      },
      {
        change: 'offline_access forced on without claims',
        final: [scoped],
        required: ['openid', 'offline_access'],
        off: 'offline_access',
        review: true,
        grants: scopes,
      },
      { change: 'empty disclosures', preview: [], final: [], review: false, grants: scopes },
      { change: 'an unseen custom entry', final: [custom], review: true, grants: scopes },
      { change: 'a visible entry now unconditional', final: [access], review: false, grants: scopes },
      {
        change: 'a new resource entry with an already visible name',
        preview: [access],
        final: [{ ...access, resource: 'https://api.example', entry: 'resource:https://api.example claim:email' }],
        review: true,
        grants: scopes,
      },
      {
        change: 'the same releases in a different order',
        preview: [access, { ...scoped, name: 'verified', entry: 'claim:verified' }],
        final: [{ ...scoped, name: 'verified', entry: 'claim:verified' }, access],
        review: false,
        grants: scopes,
      },
      { change: 'a new scope claim on a granted scope', preview: [], final: [scoped], review: true, grants: scopes },
      { change: 'a new access-list claim', preview: [], final: [access], review: true, grants: scopes },
      { change: 'a new claim on an off scope', preview: [], final: [scoped], off: 'email', review: false, grants: remaining },
      { change: 'a repeated claim on an off scope', final: [scoped], off: 'email', review: false, grants: remaining },
      { change: 'an off claim now unconditional', final: [access], off: 'email', review: true, grants: remaining },
      {
        change: 'an entry already shown on the access list',
        preview: [scoped, access],
        final: [access],
        off: 'email',
        review: false,
        grants: remaining,
      },
      {
        change: 'a selected scope made required',
        final: [scoped],
        required: ['openid', 'email'],
        review: false,
        grants: scopes,
      },
      {
        change: 'an off scope forced back on without claims',
        preview: [],
        final: [],
        required: ['openid', 'email'],
        off: 'email',
        review: true,
        grants: scopes,
      },
      {
        change: 'a forced scope with its claim',
        final: [scoped],
        required: ['email', 'openid'],
        off: 'email',
        review: true,
        grants: scopes,
      },
    ];

    it.each(cases)('password tap with $change: review = $review', async (row) => {
      const { result, toggle, respond, bodies, tap, approve } = await start({ claims: row.preview ?? [scoped] });
      if (row.off) {
        toggle(row.off);
        expect(result.current.grantedScopes).not.toContain(row.off);
      }
      respond(
        reply({ ...signedIn, claims: row.final, required_scopes: row.required ?? ['openid'] }),
        reply({ approved: true }),
      );

      await tap();

      if (row.review) {
        expect(bodies('approve')).toEqual([]);
        expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, isAuthenticated: true });
        expect(result.current.claims).toEqual(row.final);
        expect(result.current.grantedScopes).toEqual(row.grants);
        if (row.off && row.required?.includes(row.off)) {
          expect(result.current.requiredScopes).toContain(row.off);
          toggle(row.off);
          expect(result.current.grantedScopes).toContain(row.off);
        }
        await approve();
      }
      expect(result.current.status).toBe('done');
      expect(bodies('approve')).toEqual([approval(row.grants)]);
    });

    for (const method of ['passkey', 'second factor'] as const) {
      it.each([false, true])(`${method} completes the tap with unseen access = %s`, async (unseen) => {
        const { result, respond, bodies, passkey, tap, factor, approve } = await start();
        const claims = unseen ? [custom] : [scoped];
        const final = { claims, required_scopes: ['openid'], approval_ticket: 'final' };
        if (method === 'passkey') {
          respond(passkeyStart(), reply({ ...signedIn, ...final }), reply({ approved: true }));
          await passkey();
          expect(bodies('authenticate')).toMatchObject([{ method: 'passkey' }]);
        } else {
          respond(owesSecondFactor, reply(final), reply({ approved: true }));
          await tap();
          expect(result.current.status).toBe('second_factor');
          expect(bodies('approve')).toEqual([]);
          await factor();
        }
        if (unseen) {
          expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, claims });
          expect(bodies('approve')).toEqual([]);
          await approve();
        }
        expect(result.current.status).toBe('done');
        expect(bodies('approve')).toEqual([approval(scopes, 'final')]);
      });
    }

    const challenge = (device_mode: DeviceUIMode) =>
      reply({
        approval_ticket: 'first',
        email,
        device_mode,
        second_factor_required: true,
        second_factor_methods: ['totp'],
      });

    it.each([
      { outcome: 'approves unchanged access', claims: [scoped], review: false },
      { outcome: 'stops for a new claim', claims: [scoped, custom], review: true },
    ])('passkey confirmation $outcome after a second factor', async ({ claims, review }) => {
      const { result, respond, bodies, passkey, factor, approve } = await start();
      respond(
        passkeyStart(),
        challenge('consent'),
        reply({ approval_ticket: 'both', required_scopes: ['openid'], claims }),
        reply({ approved: true }),
      );

      await passkey();
      expect(result.current.status).toBe('second_factor');
      expect(bodies('approve')).toEqual([]);
      await factor();

      if (review) {
        expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, claims });
        expect(bodies('approve')).toEqual([]);
        await approve();
      }
      expect(result.current.status).toBe('done');
      expect(bodies('approve')).toEqual([approval(scopes, 'both')]);
    });

    for (const method of ['password', 'passkey'] as const) {
      it.each([
        { scenario: 'unchanged access', claims: [scoped], second: false },
        { scenario: 'a new claim', claims: [scoped, custom], second: false },
        { scenario: 'a second factor and unchanged access', claims: [scoped], second: true },
        { scenario: 'a second factor and a new claim', claims: [scoped, custom], second: true },
      ])(`${method} sign-in waits for approval with $scenario`, async ({ claims, second }) => {
        const { result, respond, bodies, factor, approve } = await start({ mode: 'full_login' });
        const final = { approval_ticket: 'final', claims, required_scopes: ['openid'] };
        if (method === 'passkey') respond(passkeyStart());
        if (second) respond(challenge('full_login'), reply(final));
        else respond(reply({ ...signedIn, device_mode: 'full_login', ...final }));
        respond(reply({ approved: true }));

        if (method === 'passkey') await act(() => result.current.signInWithPasskey());
        else await act(() => result.current.signInWithPassword(email, 'secret'));
        if (second) {
          expect(result.current.status).toBe('second_factor');
          expect(bodies('approve')).toEqual([]);
          await factor();
        }

        expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, claims });
        expect(bodies('approve')).toEqual([]);
        await approve();
        expect(result.current.status).toBe('done');
        expect(bodies('approve')).toEqual([approval(scopes, 'final')]);
      });
    }

    it('checks required scopes again after the second factor', async () => {
      const { result, respond, bodies, tap, toggle, factor, approve } = await start({ claims: [] });
      toggle('email');
      respond(
        owesSecondFactor,
        reply({ approval_ticket: 'both', claims: [], required_scopes: ['email'] }),
        reply({ approved: true }),
      );
      await tap();
      expect(result.current.status).toBe('second_factor');
      await factor();
      expect(bodies('approve')).toEqual([]);
      expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, requiredScopes: ['email'] });
      expect(result.current.grantedScopes).toEqual(scopes);
      toggle('openid');
      toggle('email');
      await approve();
      expect(bodies('approve')).toEqual([approval(['email', 'offline_access'], 'both')]);
    });

    it('keeps a newly optional scope on after full login', async () => {
      const { result, respond, bodies, toggle, approve } = await start({ mode: 'full_login' });
      toggle('email');
      toggle('offline_access');
      toggle('openid');
      expect(result.current.grantedScopes).toEqual(['openid']);
      respond(reply({ ...signedIn, device_mode: 'full_login', claims: [], required_scopes: [] }), reply({ approved: true }));

      await act(() => result.current.signInWithPassword(email, 'secret'));

      expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, claims: [], requiredScopes: [] });
      expect(result.current.grantedScopes).toEqual(['openid']);
      toggle('openid');
      expect(result.current.noScopeOn).toBe(true);
      toggle('email');
      expect(result.current.noScopeOn).toBe(false);
      await approve();
      expect(bodies('approve')).toEqual([approval(['email'])]);
    });

    const failedTap = async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const flow = await start();
      flow.respond(reply(signedIn), rejected());
      await flow.tap();
      expect(flow.bodies('approve')).toEqual([approval(scopes)]);
      expect(flow.result.current.error).not.toBeNull();
      expect(flow.result.current.awaitsApproval).toBe(false);
      return flow;
    };

    for (const method of ['password', 'passkey'] as const) {
      it.each([false, true])(`retries by ${method} with fresh proof, new disclosure = %s`, async (unseen) => {
        const { result, bodies, respond, tap, passkey, approve } = await failedTap();
        const next = { ...signedIn, email: 'bea@example.com', approval_ticket: 'next', claims: unseen ? [custom] : [scoped] };
        if (method === 'passkey') respond(passkeyStart());
        respond(reply(next), reply({ approved: true }));

        if (method === 'password') await tap(next.email);
        else await passkey();

        expect(bodies('authenticate')).toMatchObject([
          { method: 'password', email },
          method === 'password' ? { method, email: next.email } : { method },
        ]);
        if (unseen) {
          expect(result.current).toMatchObject({ status: 'signed_in', awaitsApproval: true, email: next.email });
          expect(bodies('approve')).toEqual([approval(scopes)]);
          await approve();
        }
        expect(result.current.status).toBe('done');
        expect(bodies('approve')).toEqual([approval(scopes), approval(scopes, 'next')]);
      });
    }

    it('does not reuse the previous ticket after a failed sign-in', async () => {
      const { result, bodies, respond, tap, approve } = await failedTap();
      respond(reply({ error: 'access_denied', reason: 'bad_credentials' }, 401));
      await tap('bea@example.com');
      expect(bodies('authenticate')).toMatchObject([{ email }, { email: 'bea@example.com' }]);
      expect(result.current.error?.type).toBe('bad_credentials');
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.awaitsApproval).toBe(false);
      expect(bodies('approve')).toEqual([approval(scopes)]);

      respond(reply({ error: 'access_denied', error_description: 'sign in before approving' }, 401));
      await approve();

      expect(bodies('approve').map(({ approval_ticket }) => approval_ticket)).toEqual(['current', null]);
      expect(result.current.isAuthenticated).toBe(false);
    });

    it('keeps a failed explicit approval on the same review', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { result, bodies, respond, tap, approve } = await start();
      respond(reply({ ...signedIn, claims: [custom] }), rejected());
      await tap();
      expect(bodies('approve')).toEqual([]);
      await approve();
      expect(result.current.error).not.toBeNull();
      expect(result.current.awaitsApproval).toBe(true);
      expect(result.current.claims).toEqual([custom]);
      expect(bodies('approve')).toEqual([approval(scopes)]);
    });

    for (const step of ['authenticate', 'second-factor'] as const) {
      it.each([
        [403, 'login_gate_refused', 'access_denied', 'operator detail'],
        [403, 'hook_denied', 'access_denied', 'operator detail'],
        // Existing behavior: a 503 never shows the operator detail.
        [
          503,
          'hook_unavailable',
          'temporarily_unavailable',
          'Something went wrong on our end. Refresh the page and try again.',
        ],
      ] as const)(
        `REQ-9 REQ-10: ${step} %i %s shows the right error without retry or approval`,
        async (status, reason, error, expected) => {
          vi.spyOn(console, 'error').mockImplementation(() => undefined);
          const { result, bodies, respond, tap, factor } = await start();
          if (step === 'second-factor') respond(owesSecondFactor);
          respond(
            Response.json(
              { reason, error, error_description: 'operator detail' },
              { status, headers: status === 503 ? { 'Retry-After': '1' } : {} },
            ),
          );
          vi.useFakeTimers();
          try {
            await tap();
            if (step === 'second-factor') await factor();
            await act(async () => {
              await vi.advanceTimersByTimeAsync(2000);
            });
          } finally {
            vi.useRealTimers();
          }
          expect(result.current.error).toMatchObject({ type: status === 403 ? reason : 'generic', message: expected });
          expect(bodies('authenticate')).toHaveLength(1);
          expect(bodies('second-factor')).toHaveLength(step === 'second-factor' ? 1 : 0);
          expect(bodies('approve')).toEqual([]);
        },
      );
    }

    it('resets scope choices and review for a new code', async () => {
      const { result, bodies, respond, toggle, tap } = await start();
      toggle('email');
      respond(reply({ ...signedIn, claims: [custom], required_scopes: ['offline_access'] }));
      await tap();
      expect(result.current).toMatchObject({ awaitsApproval: true, claims: [custom], requiredScopes: ['offline_access'] });
      expect(result.current.grantedScopes).toEqual(remaining);

      const next = {
        ...info('consent'),
        user_code: 'BCDF-GHJK',
        scopes: ['email', 'profile'],
        scope_metadata: [{ scope: 'profile', label: 'Profile', description: '', required: true }],
        claims: [access],
      };
      respond(reply(next));
      act(() => result.current.submitCode(next.user_code));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.info?.user_code).toBe(next.user_code);
      expect(result.current.grantedScopes).toEqual(next.scopes);
      expect(result.current.requiredScopes).toEqual(['profile']);
      expect(result.current.claims).toEqual([access]);
      expect(result.current.awaitsApproval).toBe(false);
      expect(result.current.isAuthenticated).toBe(false);
      expect(bodies('approve')).toEqual([]);
    });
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
