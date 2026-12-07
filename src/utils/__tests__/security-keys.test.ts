import { describe, expect, it } from 'vitest';
import type { LoginCredentialsValues } from '@/components/ui/login-screen/types';
import {
  canManageSecurityKeys,
  canSignInWithSecurityKey,
  securityKeyIdentifierFrom,
  securityKeysSettingOf,
} from '../security-keys';

describe('REQ-2 REQ-3 security-key settings', () => {
  it.each([
    [undefined, 'second_factor', false, true],
    [null, 'second_factor', false, true],
    [{}, 'second_factor', false, true],
    [{ security_keys: 'off' }, 'off', false, false],
    [{ security_keys: 'second_factor' }, 'second_factor', false, true],
    [{ security_keys: 'sign_in' }, 'sign_in', true, true],
  ] as const)('maps %j to %s and gates first-factor and management separately', (settings, normalized, signIn, manage) => {
    expect(securityKeysSettingOf(settings)).toBe(normalized);
    expect(canManageSecurityKeys(settings)).toBe(manage);
    expect(canSignInWithSecurityKey(settings, true)).toBe(signIn);
    expect(canSignInWithSecurityKey(settings, false)).toBe(false);
  });
});

describe('REQ-2 exactly one active security-key identifier', () => {
  const phone = '+14155552671';
  const email = 'mailbox@example.com';
  it.each([
    ['email_or_username', email, phone, true, { email }],
    ['email_or_username', 'alex', phone, true, { username: 'alex' }],
    ['email_or_username', 'alex', phone, false, null],
    ['email_or_username', '', phone, true, null],
    ['phone', email, '+1 (415) 555-2671', true, { phone }],
    ['phone', email, '123', true, null],
    ['phone', email, '', false, null],
  ] as const)('uses %s (text=%j, phone=%j, username allowed=%s)', (method, emailOrUsername, number, allow, expected) => {
    const values: LoginCredentialsValues = { method, emailOrUsername, phone: number, password: 'not-an-identifier' };
    expect(securityKeyIdentifierFrom(values, allow)).toStrictEqual(expected);
  });
});
