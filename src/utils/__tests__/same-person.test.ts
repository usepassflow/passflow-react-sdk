import type { Token } from '@passflow/core';
import { describe, expect, it } from 'vitest';
import { accountOfIdToken } from '../same-person';

describe('the account an ID token names', () => {
  const claims = {
    email: 'reader@example.test',
    preferred_username: 'reader',
    phone_number: '+12025550123',
    name: 'Ada Reader',
  };
  const token = (fields: Record<string, unknown>) => fields as unknown as Token;

  it('takes the email, then the username, the phone and the name', () => {
    const { email, preferred_username, phone_number, name } = claims;
    expect(accountOfIdToken(token(claims))).toBe(email);
    expect(accountOfIdToken(token({ ...claims, email: '' }))).toBe(preferred_username);
    expect(accountOfIdToken(token({ phone_number, name }))).toBe(phone_number);
    expect(accountOfIdToken(token({ name }))).toBe(name);
  });

  it('names nobody without any of them, or without a token', () => {
    expect(accountOfIdToken(token({ sub: 'reader', name: 7 }))).toBeUndefined();
    expect(accountOfIdToken(undefined)).toBeUndefined();
  });
});
