import { describe, expect, it } from 'vitest';
import { sentCodeDigits } from '../sent-code-digits';

describe('sentCodeDigits', () => {
  it.each([4, 5, 6, 7, 8])('takes a length of %i', (digits) => {
    expect(sentCodeDigits(digits)).toBe(digits);
  });

  it.each([3, 9, 6.5, '8', '6', Number.NaN, null, undefined])('reads %j as six', (digits) => {
    expect(sentCodeDigits(digits)).toBe(6);
  });
});
