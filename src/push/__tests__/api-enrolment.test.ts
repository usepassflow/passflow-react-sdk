import { type Passflow, TokenDeliveryMode } from '@passflow/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enrolPush, readVapidKey } from '../api-enrolment';

const pf = {
  url: 'https://auth.example.test',
  appId: 'app',
  getDeviceId: () => 'device',
  getDeliveryMode: () => TokenDeliveryMode.JsonBody,
  isAuthenticated: () => true,
  getTokensWithRefresh: async () => ({ access_token: 'access' }),
} as Passflow;
const sub = { endpoint: 'https://notify.example.test/42', keys: { p256dh: 'key', auth: 'auth' } };
const enrol = (sign = async (use: string, id: string): Promise<string | undefined> => use + ':' + id) =>
  enrolPush(pf, sub, 'vapid', sign, async () => undefined);
const www = 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600';
function server(status: number, id = '', headers: Record<string, string> = {}, challenge: object = { challenge: 'dc-5' }) {
  const sent: Request[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    sent.push(req);
    return req.url === pf.url + '/auth/device/challenge'
      ? Response.json(challenge)
      : new Response(status === 204 ? null : JSON.stringify({ error: { id, status } }), { status, headers });
  });
  return sent;
}
describe('signed-in push registration', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    [{ push: { webpush_vapid_public_key: 'vapid' } }, 'vapid'],
    [{}, undefined],
    [{ push: { webpush_vapid_public_key: 0 } }, undefined],
    [{ push: { webpush_vapid_public_key: '' } }, undefined],
  ] as const)('reads the VAPID setting %j', async (settings, expected) => {
    expect(await readVapidKey({ ...pf, getAppSettings: async () => settings } as unknown as Passflow)).toBe(expected);
  });
  it('has no key when settings are unreadable', async () => {
    expect(
      await readVapidKey({
        ...pf,
        getAppSettings: async () => {
          throw Error('offline');
        },
      } as unknown as Passflow),
    ).toBeUndefined();
  });
  it('signs the raw challenge and sends the subscription once with session credentials', async () => {
    const sent = server(204);
    expect(await enrol()).toEqual({ kind: 'enrolled' });
    expect(sent.map((r) => [r.method, r.url])).toEqual([
      ['POST', pf.url + '/auth/device/challenge'],
      ['PUT', pf.url + '/user/device/push'],
    ]);
    expect(await sent[0].json()).toEqual({});
    expect(await sent[1].json()).toEqual({ subscription: sub, application_server_key: 'vapid', proof: 'push_enrol:dc-5' });
    expect(sent[1].headers.get('authorization')).toBe('Bearer access');
    expect(sent[1].headers.get('x-passflow-deviceid')).toBe('device');
    expect(sent[1].credentials).toBe('include');
    expect(sent[1].headers.has('x-passflow-csrf')).toBe(false);
  });
  it('in a cookie app sends the session cookies with the CSRF header and no bearer', async () => {
    const sent = server(204);
    const cookieApp = {
      ...pf,
      getDeliveryMode: () => TokenDeliveryMode.Cookie,
      getTokensWithRefresh: async () => ({ id_token: 'id' }),
    } as Passflow;
    expect(
      await enrolPush(
        cookieApp,
        sub,
        'vapid',
        async () => 'proof',
        async () => undefined,
      ),
    ).toEqual({ kind: 'enrolled' });
    expect(sent[1].method).toBe('PUT');
    expect(sent[1].credentials).toBe('include');
    expect(sent[1].headers.get('x-passflow-csrf')).toBe('1');
    expect(sent[1].headers.has('authorization')).toBe(false);
  });
  it.each([
    [TokenDeliveryMode.Cookie, '', 'session-expired'],
    [TokenDeliveryMode.Cookie, 'error.device.key.reused', 'cannot-enrol'],
    [TokenDeliveryMode.Cookie, 'error.device.is.detached', 'cannot-enrol'],
    [TokenDeliveryMode.JsonBody, '', 'failed'],
  ] as const)('maps a 401 in %s mode with the id "%s" to %s', async (mode, id, kind) => {
    server(401, id);
    const app = { ...pf, getDeliveryMode: () => mode } as Passflow;
    const answer = await enrolPush(
      app,
      sub,
      'vapid',
      async () => 'proof',
      async () => undefined,
    );
    expect(answer).toEqual({ kind });
  });
  it.each(['challenge', 'proof'])('does not register without a %s', async (missing) => {
    const sent = server(204, '', {}, missing === 'challenge' ? {} : { challenge: 'dc-5' });
    expect(await enrol(missing === 'proof' ? async () => undefined : undefined)).toEqual({ kind: 'cannot-enrol' });
    expect(sent.map((r) => r.method)).toEqual(['POST']);
  });
  it.each([
    [400, 'error.2fa.method.not_enabled', 'not-enabled'],
    [400, 'error.device.id.required', 'cannot-enrol'],
    [400, 'error.device.key.required', 'cannot-enrol'],
    [400, 'error.device.proof.invalid', 'cannot-enrol'],
    [401, 'error.device.key.reused', 'cannot-enrol'],
    [401, 'error.device.is.detached', 'cannot-enrol'],
    [403, 'error.api.origin.not.allowed', 'setup'],
    [400, 'error.2fa.push.email_required', 'email-required'],
    [400, 'error.2fa.push.subscription.invalid', 'subscription-invalid'],
    [409, 'error.2fa.push.device_limit', 'device-limit'],
    [501, 'error.2fa.push.not_configured', 'not-enabled'],
    [429, 'rate', 'rate-limited'],
    [500, 'unknown', 'failed'],
  ] as const)('maps %i %s to %s', async (status, id, kind) => {
    server(status, id);
    expect(await enrol()).toEqual({ kind });
  });
  it('maps a refused origin to setup with a hosted session', async () => {
    server(403, 'error.api.origin.not.allowed');
    const hosted = { ...pf, hostedSession: { fetch: (path: string, init: RequestInit) => fetch(pf.url + path, init) } };
    const answer = await enrolPush(
      hosted as unknown as Passflow,
      sub,
      'vapid',
      async () => 'proof',
      async () => undefined,
    );
    expect(answer).toEqual({ kind: 'setup' });
  });
  it('maps a failed PUT connection to failed', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/auth/device/challenge')) return Response.json({ challenge: 'dc-5' });
      throw new TypeError('offline');
    });
    expect(await enrol()).toEqual({ kind: 'failed' });
  });
  it.each([
    [www.replace('600', '90'), 90],
    ['', 600],
  ] as const)('returns the parsed or default step-up challenge', async (header, maxAge) => {
    server(403, 'error.2fa.push.step_up_required', header ? { 'WWW-Authenticate': header } : {});
    expect(await enrol()).toEqual({ kind: 'step-up', acrValues: '2', maxAge });
  });
});
