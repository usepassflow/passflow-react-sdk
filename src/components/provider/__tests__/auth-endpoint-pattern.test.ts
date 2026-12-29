import { describe, expect, it } from 'vitest';
import { AUTH_ENDPOINT_PATTERN, ENROLLMENT_CONFIRM_PATTERN } from '../passflow-provider';

describe('AUTH_ENDPOINT_PATTERN', () => {
  it.each([
    '/auth/login',
    '/auth/register',
    '/auth/passwordless/start',
    '/auth/passkey/register/start',
    // REQ-2: a hosted parent follows both halves of first-factor WebAuthn.
    '/auth/webauthn/register/start',
    '/auth/webauthn/register/complete',
    '/auth/webauthn/authenticate/start',
    '/auth/webauthn/authenticate/complete',
    '/auth/2fa/verify',
    '/auth/2fa/setup/confirm',
    '/auth/session/exchange',
    '/auth/federated/start/google',
    '/auth/sso/start',
    // REQ-8: both native steps can carry the hosted sign-in parent.
    '/auth/federated/native/start/google',
    '/auth/federated/native/complete/google',
  ])('names %s, so a parent reaches it', (path) => {
    expect(AUTH_ENDPOINT_PATTERN.test(`https://auth.example.com${path}`)).toBe(true);
  });

  it.each([
    '/auth/pkce_exchange',
    '/auth/sso/login-page',
    '/auth/sso/company-login',
    '/auth/refresh',
    '/auth/registered',
    '/app/settings',
    '/user/webauthn',
    '/user/webauthn/add/start',
    '/user/passkey',
  ])('leaves out %s, which takes no parent', (path) => {
    expect(AUTH_ENDPOINT_PATTERN.test(`https://auth.example.com${path}`)).toBe(false);
  });

  it.each(['/auth/2fa/setup/confirm', '/v2/auth/2fa/setup/confirm'])('leaves the answer of %s to the setup screen', (path) => {
    expect(ENROLLMENT_CONFIRM_PATTERN.test(path)).toBe(true);
  });

  it.each(['/auth/2fa/verify', '/auth/2fa/setup/begin', '/auth/2fa/recovery'])('follows the answer of %s at once', (path) => {
    expect(ENROLLMENT_CONFIRM_PATTERN.test(path)).toBe(false);
  });
});
