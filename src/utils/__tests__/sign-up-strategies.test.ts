import type { AppSettings, AuthStrategies } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { getSignUpStrategies, isSignUpClosed } from '../get-auth-methods';

const password = { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } };
const otp = { type: 'internal', strategy: { identity: 'phone', challenge: 'otp', transport: 'sms' } };
const magicLink = { type: 'internal', strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' } };
const passkey = { type: 'passkey', strategy: {} };
const social = { type: 'fim', strategy: { fim_type: 'social', provider: 'google' } };
const strategies = [password, otp, magicLink, passkey, social] as unknown as AuthStrategies[];

const settings = (flags: Partial<AppSettings> = {}) => ({ auth_strategies: strategies, ...flags }) as AppSettings;

describe('isSignUpClosed', () => {
  it('is open when the flags are missing', () => {
    expect(isSignUpClosed(settings())).toBe(false);
  });

  it('is closed when registration_allowed is false', () => {
    expect(isSignUpClosed(settings({ registration_allowed: false }))).toBe(true);
  });

  it('is open when only passwordless registration is off', () => {
    expect(isSignUpClosed(settings({ passwordless_registration_allowed: false }))).toBe(false);
  });

  it('is open when the settings are not loaded', () => {
    expect(isSignUpClosed(undefined)).toBe(false);
    expect(isSignUpClosed(null)).toBe(false);
  });
});

describe('getSignUpStrategies', () => {
  it('keeps every strategy when the flags are missing', () => {
    expect(getSignUpStrategies(settings())).toEqual(strategies);
  });

  it('keeps every strategy when both flags are true', () => {
    expect(getSignUpStrategies(settings({ registration_allowed: true, passwordless_registration_allowed: true }))).toEqual(
      strategies,
    );
  });

  it('returns none when registration is off', () => {
    expect(getSignUpStrategies(settings({ registration_allowed: false }))).toEqual([]);
  });

  it('drops passkey, otp and magic_link when passwordless registration is off, keeping password and social', () => {
    expect(getSignUpStrategies(settings({ passwordless_registration_allowed: false }))).toEqual([password, social]);
  });

  it('returns undefined when the settings are not loaded', () => {
    expect(getSignUpStrategies(undefined)).toBeUndefined();
    expect(getSignUpStrategies(null)).toBeUndefined();
  });
});
