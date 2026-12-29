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
  const passwordless = [otp, magicLink, passkey];
  const registration = (methods: unknown[], flags: Partial<AppSettings>) =>
    settings({ registration_allowed: true, auth_strategies: methods as AuthStrategies[], ...flags });

  it.each([{ methods: [otp] }, { methods: [magicLink] }, { methods: [passkey] }, { methods: passwordless }])(
    'closes registration when only blocked methods remain: $methods',
    ({ methods }) => {
      expect(isSignUpClosed(registration(methods, { passwordless_registration_allowed: false }))).toBe(true);
    },
  );

  it.each([
    ['password', password],
    ['social', social],
    ['custom', { type: 'fim', strategy: { fim_type: 'custom', provider: 'external' } }],
  ] as const)('keeps only the remaining %s option', (_name, remaining) => {
    const app = registration([...passwordless, remaining], { passwordless_registration_allowed: false });
    expect(isSignUpClosed(app)).toBe(false);
    expect(getSignUpStrategies(app)).toEqual([remaining]);
  });

  it.each([{}, { passwordless_registration_allowed: true }])('keeps passwordless-only registration open with %o', (flags) => {
    const app = registration(passwordless, flags);
    expect(isSignUpClosed(app)).toBe(false);
    expect(getSignUpStrategies(app)).toEqual(passwordless);
  });

  it.each([{}, { registration_allowed: true }, { registration_allowed: true, passwordless_registration_allowed: true }])(
    'is closed when the app has no login method, with %o',
    (flags) => {
      expect(isSignUpClosed(settings({ auth_strategies: [], ...flags }))).toBe(true);
    },
  );

  it.each([{}, { registration_allowed: true, passwordless_registration_allowed: false }])(
    'is open when a provider is the only login method, with %o',
    (flags) => {
      expect(isSignUpClosed(settings({ auth_strategies: [social] as unknown as AuthStrategies[], ...flags }))).toBe(false);
    },
  );

  it('is open when the server sends no list of login methods', () => {
    expect(isSignUpClosed(settings({ auth_strategies: undefined }))).toBe(false);
  });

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
