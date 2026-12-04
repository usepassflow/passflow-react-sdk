import { describe, expect, it } from 'vitest';
import { type AuthLevel, authLevelFromAcr } from '../auth-level';

const cases: [string, AuthLevel][] = [
  ['0', { value: 0, name: 'None' }],
  ['1', { value: 1, name: 'Single-factor' }],
  ['2', { value: 2, name: 'Multi-factor' }],
  ['3', { value: 3, name: 'Hardware-bound' }],
  ...['4', '5', '10', '9'.repeat(310)].map((acr): [string, AuthLevel] => [acr, { value: 3, name: 'Hardware-bound' }]),
];

describe('authLevelFromAcr', () => {
  // TEST-1: REQ-1, REQ-2, REQ-4, REQ-5
  it.each(cases)('maps %s to %o without allocating a different level on the next read', (acr, expected) => {
    const level = authLevelFromAcr(acr);
    expect(level).toMatchObject(expected);
    expect(level.name).not.toMatch(/acr|aal|nist|assurance/i);
    expect(authLevelFromAcr(acr)).toBe(level);
  });

  // TEST-2: REQ-3, REQ-4
  const invalid: unknown[] = [undefined, null, 2, true, false, {}, ['2'], '', ' ', ' 2', '2 ', '02', '-1', '1.5', '1e0', 'abc'];
  for (const claim of invalid) {
    it(`returns a stable None for ${JSON.stringify(claim)}`, () => {
      const level = authLevelFromAcr(claim);
      expect(level).toMatchObject({ value: 0, name: 'None' });
      expect(authLevelFromAcr(claim)).toBe(level);
    });
  }
});
