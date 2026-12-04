import { createHash, webcrypto } from 'node:crypto';
import type { Passflow } from '@passflow/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { approvalDecide, approvalInfo } from '../api-approval';

const pf = { url: 'https://auth.example.test', appId: 'app', getDeviceId: () => 'device' } as Passflow;
const sign = async (use: string, jti: string) => use + '.' + jti;
const digest = (n = '') =>
  createHash('sha256')
    .update('c1\n' + n)
    .digest('base64url');
const raw = {
  state: 'pending',
  app_name: 'Library',
  browser: 'Safari',
  os: 'macOS',
  ip: '203.0.113.9',
  requested_at: '2030-01-02T03:04:05Z',
  expires_at: '2030-01-02T03:05:05Z',
  attempts_left: 3,
};
function server(status: number, body: object) {
  const requests: Request[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return Response.json(body, { status });
  });
  return requests;
}
describe('REQ-4 anonymous approval transport', () => {
  beforeEach(() => vi.stubGlobal('crypto', webcrypto));
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    ['Lisbon, Portugal', 'Lisbon, Portugal'],
    [{ city: 'Lisbon', country: 'Portugal' }, null],
    [null, null],
  ] as const)('maps info location %j and sends an info proof only', async (location, expected) => {
    const sent = server(200, { ...raw, location });
    expect(await approvalInfo(pf, 'c1', sign)).toEqual({
      kind: 'info',
      info: {
        state: 'pending',
        appName: 'Library',
        browser: 'Safari',
        os: 'macOS',
        ip: raw.ip,
        requestedAt: raw.requested_at,
        expiresAt: raw.expires_at,
        attemptsLeft: 3,
        location: expected,
      },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(pf.url + '/auth/push/approval/info');
    expect(sent[0].method).toBe('POST');
    expect(sent[0].headers.get('X-Passflow-DeviceID')).toBe('device');
    expect(sent[0].headers.has('Authorization')).toBe(false);
    expect(await sent[0].json()).toEqual({ challenge_id: 'c1', proof: 'push_info.' + digest() });
  });
  it.each([true, false])('sends exactly the decision fields (approve=%s)', async (approve) => {
    const state = approve ? 'approved' : 'denied';
    const sent = server(200, { state });
    const decision = approve ? ({ approve: true, number: '000812' } as const) : ({ approve: false } as const);
    expect(await approvalDecide(pf, 'c1', decision, sign)).toEqual({ kind: 'answered', state });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(pf.url + '/auth/push/approval/decide');
    expect(sent[0].method).toBe('POST');
    expect(sent[0].headers.get('X-Passflow-DeviceID')).toBe('device');
    expect(await sent[0].json()).toEqual(
      approve
        ? { challenge_id: 'c1', decision: 'approve', number: '000812', proof: 'push_approve.' + digest('000812') }
        : { challenge_id: 'c1', decision: 'deny', proof: 'push_deny.' + digest() },
    );
  });
  for (const route of ['info', 'decide']) {
    const call = (signer: (use: string, jti: string) => Promise<string | undefined> = sign) =>
      route === 'info' ? approvalInfo(pf, 'c1', signer) : approvalDecide(pf, 'c1', { approve: false }, signer);
    it(route + ' sends nothing without proof', async () => {
      const sent = server(200, {});
      expect(await call(async () => undefined)).toEqual({ kind: 'cannot-approve' });
      expect(sent).toEqual([]);
    });
    it.each([
      [410, 'error.2fa.push.expired', {}, { kind: 'expired' }],
      [409, 'error.2fa.push.decided', {}, { kind: 'decided' }],
      ...(['approved', 'denied'] as const).map(
        (state) => [409, 'error.2fa.push.decided', { state }, { kind: 'decided', state }] as const,
      ),
      [401, 'error.device.key.reused', {}, { kind: 'cannot-approve' }],
      [400, 'error.device.proof.invalid', {}, { kind: 'cannot-approve' }],
      [429, 'rate', {}, { kind: 'rate-limited' }],
      [501, 'error.2fa.push.not_configured', {}, { kind: 'unavailable' }],
      [503, 'unavailable', {}, { kind: 'unavailable' }],
      [500, 'unknown', {}, { kind: 'failed' }],
    ] as const)(route + ' %i %s %j', async (status, id, extras, result) => {
      server(status, { error: { id, status }, ...extras });
      expect(await call()).toEqual(result);
    });
    it(route + ' maps a network failure', async () => {
      vi.stubGlobal('fetch', async () => {
        throw new TypeError('offline');
      });
      expect(await call()).toEqual({ kind: 'failed' });
    });
  }
  it.each([2, 1, 0])('preserves the remaining attempts: %i', async (attempts_left) => {
    server(401, { error: { id: 'error.2fa.push.number.invalid' }, attempts_left });
    expect(await approvalDecide(pf, 'c1', { approve: true, number: '000812' }, sign)).toEqual({
      kind: 'wrong-number',
      attemptsLeft: attempts_left,
    });
  });
});
