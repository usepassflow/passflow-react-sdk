import { type Passflow, TokenDeliveryMode } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { lacksSession } from '../lacks-session';

type Instance = Pick<Passflow, 'hostedSession' | 'getDeliveryMode'>;
// With no cookies set, core has not entered the cookie mode.
const passflow = { getDeliveryMode: () => TokenDeliveryMode.JsonBody } as Instance;
const noCookies = { token_delivery: 'cookie', cookies: [] };

describe('lacksSession', () => {
  it('is true for a cookie answer that set no cookie and names no step', () => {
    expect(lacksSession(passflow, noCookies)).toBe(true);
  });

  it.each([
    ['a second factor', { ...noCookies, tfa_token: 'tfa' }],
    ['an emailed code', { ...noCookies, email_verification_required: true, challenge_id: 'row' }],
    ['an emailed link', { ...noCookies, email_verification_required: true }],
    ['cookies', { token_delivery: 'cookie', cookies: ['access'] }],
    ['a cookie answer that names no cookies', { token_delivery: 'cookie' }],
    ['tokens', { access_token: 'access' }],
    ['no answer', undefined],
  ])('is false for %s', (_name, answer) => {
    expect(lacksSession(passflow, answer)).toBe(false);
  });

  it('does not apply with a token exchange or a hosted session', () => {
    expect(lacksSession({ getDeliveryMode: () => TokenDeliveryMode.BFF } as Instance, noCookies)).toBe(false);
    expect(lacksSession({ ...passflow, hostedSession: {} } as Instance, noCookies)).toBe(false);
  });
});
