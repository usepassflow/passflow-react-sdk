import { type Passflow, PassflowError, type TwoFactorChallengeResponse } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { pushChallengeFields, pushStatus, verifyPushChallenge } from '../api-sign-in';

const core = (twoFactor: object) => ({ twoFactor }) as Passflow;
const rejects =
  (status: number, id: string, message = 'Not for display') =>
  async () => {
    throw new PassflowError({ id, message, status, time: '', location: '' });
  };
describe('sign-in responses', () => {
  it('accepts exactly six digits including leading zero and a positive whole duration', () => {
    const fields = (number_match: unknown, expires_in_seconds: unknown) =>
      pushChallengeFields({
        challenge_id: 'row',
        method: 'push_webpush',
        expires_at: '2030-01-01T00:00:00Z',
        number_match,
        expires_in_seconds,
      } as TwoFactorChallengeResponse);
    expect(fields('004219', 7)).toEqual({ number: '004219', expiresInSeconds: 7 });
    for (const bad of [undefined, '12345', '1234567', 123456, '12a456']) expect(fields(bad, 7)).toBeNull();
    for (const bad of [undefined, '7', 0, -1, 1.5]) expect(fields('004219', bad)).toBeNull();
  });
  it('maps the status for the requested id', async () => {
    const pf = core({
      pushStatus: async (id: string) => (id === 'c1' ? { status: 'approved' } : { status: 'pending', expires_in_seconds: 12 }),
    });
    expect(await pushStatus(pf, 'c1')).toEqual({ kind: 'approved' });
    expect(await pushStatus(pf, 'c2')).toEqual({ kind: 'pending', expiresInSeconds: 12 });
  });
  it.each([
    [403, 'error.2fa.push.denied', 'denied'],
    [401, 'error.2fa.push.expired', 'expired'],
    [501, 'error.2fa.push.not_configured', 'unavailable'],
    [429, 'error.2fa.rate_limit_exceeded', 'transient'],
    [503, 'unknown', 'transient'],
  ] as const)('poll %i %s becomes %s', async (status, id, kind) => {
    expect(await pushStatus(core({ pushStatus: rejects(status, id) }), 'c1')).toEqual({ kind });
  });
  it('maps a disconnected poll to transient', async () => {
    expect(
      await pushStatus(
        core({
          pushStatus: async () => {
            throw new TypeError('offline');
          },
        }),
        'c1',
      ),
    ).toEqual({ kind: 'transient' });
  });
  it('maps a successful push claim without a response to signed-in', async () => {
    const verifier = async (body: Record<string, unknown>) => {
      if (body.challenge_id !== 'c1' || body.method !== 'push_webpush' || 'response' in body) throw new Error('Invalid claim');
      return { access_token: 'access' };
    };
    expect(await verifyPushChallenge(core({ verifyV2: verifier }), 'c1')).toEqual({
      kind: 'signed-in',
      answer: { access_token: 'access' },
    });
  });
  it.each([
    [409, 'error.2fa.push.pending', 'failed'],
    [403, 'error.2fa.push.denied', 'denied'],
    [401, 'error.2fa.push.expired', 'expired'],
    [401, 'error.tfa.token.invalid', 'sign-in-over'],
    [429, 'error.2fa.rate_limit_exceeded', 'rate-limited'],
    [500, 'unknown', 'failed'],
  ] as const)('verify %i %s becomes %s', async (status, id, kind) => {
    expect(await verifyPushChallenge(core({ verifyV2: rejects(status, id) }), 'c1')).toEqual({ kind });
  });
  it.each(['error.api.login_gate.refused', 'error.api.hook.denied'])(
    'REQ-3 an approved push refused by %s returns the app explanation',
    async (id) => {
      const message = 'Ask your team to add you to this app.';
      const pf = core({ verifyV2: rejects(403, id, message) });
      expect(await verifyPushChallenge(pf, 'c1')).toEqual({ kind: 'failed', message });
    },
  );

  it.each([
    [400, 'error.app.inactive'],
    [403, 'error.app.parent.mismatch'],
  ])('verify %i %s ends the sign-in and says where to start again', async (status, id) => {
    expect(await verifyPushChallenge(core({ verifyV2: rejects(status, id) }), 'c1')).toEqual({
      kind: 'sign-in-over',
      message: "This sign-in can't be finished here. Go back to the app and start again.",
    });
  });
});
