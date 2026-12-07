import type { RegisteredTwoFactorMethod, UpgradeFactor } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { heldUpgradeFactors, isMethodsReadUnsupported } from '@/utils/upgrade-held-factors';

// The step-up dialog offers only the factors the user holds, as the Passflow server's
// `GET /v2/user/2fa/methods?purpose=upgrade` lists them, and only those that reach the challenge's level.

type Method = RegisteredTwoFactorMethod['method'];
type Reach = RegisteredTwoFactorMethod['reaches_acr_max'];

const factor = (type: UpgradeFactor['type']) => ({ type, input: type === 'passkey' ? 'none' : 'code' }) as UpgradeFactor;
const offered = (...types: UpgradeFactor['type'][]) => types.map(factor);
const method = (name: Method, reaches: Reach) =>
  ({
    method: name,
    reaches_acr_max: reaches,
    requires_prepare: name === 'email_otp' || name === 'sms_otp',
    code_sent_to_hint: '',
    recommended: false,
  }) as RegisteredTwoFactorMethod;
const types = (factors: readonly UpgradeFactor[]) => factors.map(({ type }) => type);

const level2 = { requiredLevel: 2, acrValues: '2' };
const everyFactor = offered('totp', 'passkey', 'email_otp', 'sms_otp', 'recovery_codes');

describe('heldUpgradeFactors', () => {
  it('REQ-3 keeps only the offered factors the user holds', () => {
    const held = heldUpgradeFactors(everyFactor, [method('totp', '2'), method('recovery_codes', '2')], level2);
    expect(types(held)).toEqual(['totp', 'recovery_codes']);
  });

  it('REQ-3 keeps the offered order, not the server order', () => {
    const held = heldUpgradeFactors(
      offered('totp', 'passkey', 'email_otp'),
      [method('passkey', '3'), method('totp', '2')],
      level2,
    );
    expect(types(held)).toEqual(['totp', 'passkey']);
  });

  it('REQ-3 returns the offered factor objects themselves', () => {
    const list = offered('totp', 'passkey');
    const held = heldUpgradeFactors(list, [method('totp', '2')], level2);
    expect(held).toEqual([list[0]]);
  });

  it('REQ-3 never offers a factor the offered list does not carry', () => {
    const held = heldUpgradeFactors(offered('totp'), [method('totp', '2'), method('passkey', '3')], level2);
    expect(types(held)).toEqual(['totp']);
  });

  it.each([
    ['1', false],
    ['2', true],
    ['3', true],
  ] as const)('REQ-4 a held factor reaching %s is offered at level 2: %s', (reaches, kept) => {
    const held = heldUpgradeFactors(offered('email_otp'), [method('email_otp', reaches)], level2);
    expect(types(held)).toEqual(kept ? ['email_otp'] : []);
  });

  it('REQ-4 a factor whose reach is empty does not reach a stated level', () => {
    expect(heldUpgradeFactors(offered('totp'), [method('totp', '')], level2)).toEqual([]);
  });

  it('REQ-4 at level 3 drops a factor that reaches only 2', () => {
    const held = heldUpgradeFactors(offered('passkey', 'totp'), [method('totp', '2'), method('passkey', '3')], {
      requiredLevel: 3,
      acrValues: '3',
    });
    expect(types(held)).toEqual(['passkey']);
  });

  it('REQ-4 reads the level from acr_values when no parsed level is given', () => {
    const held = heldUpgradeFactors(offered('totp', 'email_otp'), [method('totp', '2'), method('email_otp', '1')], {
      acrValues: '2',
    });
    expect(types(held)).toEqual(['totp']);
  });

  it('REQ-4 a challenge that states no level (max_age only) keeps every held factor', () => {
    const held = heldUpgradeFactors(
      offered('totp', 'email_otp', 'sms_otp'),
      [method('totp', '2'), method('email_otp', '1'), method('sms_otp', '')],
      {},
    );
    expect(types(held)).toEqual(['totp', 'email_otp', 'sms_otp']);
  });

  it('REQ-3 ignores push methods, which are no step-up factor', () => {
    const held = heldUpgradeFactors(everyFactor, [method('push_webpush', '2'), method('push_fcm', '2')], level2);
    expect(held).toEqual([]);
  });

  it('REQ-3 several passkeys give one passkey entry', () => {
    const held = heldUpgradeFactors(everyFactor, [method('passkey', '3'), method('passkey', '3')], level2);
    expect(types(held)).toEqual(['passkey']);
  });

  it('REQ-4 a user who holds no factor gets an empty list', () => {
    expect(heldUpgradeFactors(everyFactor, [], level2)).toEqual([]);
  });

  it('REQ-3 does not change the offered list it was given', () => {
    const list = offered('totp', 'passkey');
    heldUpgradeFactors(list, [method('totp', '2')], level2);
    expect(types(list)).toEqual(['totp', 'passkey']);
  });

  it('keeps the offered factors when the server answers without levels (it does not know purpose=upgrade)', () => {
    const held = heldUpgradeFactors(everyFactor, [method('totp', undefined), method('recovery_codes', undefined)], level2);
    expect(held).toBe(everyFactor);
  });

  it('narrows as soon as one method carries a level', () => {
    const held = heldUpgradeFactors(everyFactor, [method('totp', '2'), method('passkey', undefined)], level2);
    expect(types(held)).toEqual(['totp']);
  });
});

describe('isMethodsReadUnsupported', () => {
  it('is true for a 404, as a Passflow error or an HTTP response', () => {
    expect(isMethodsReadUnsupported({ status: 404 })).toBe(true);
    expect(isMethodsReadUnsupported({ response: { status: 404 } })).toBe(true);
  });

  it('is false for any other failure', () => {
    expect(isMethodsReadUnsupported({ status: 500 })).toBe(false);
    expect(isMethodsReadUnsupported({ response: { status: 401 } })).toBe(false);
    expect(isMethodsReadUnsupported(new Error('offline'))).toBe(false);
    expect(isMethodsReadUnsupported(null)).toBe(false);
  });
});
