import { describe, expect, it } from 'vitest';
import { groupRecoveryCode, withoutSpaces } from '../recovery-code';

describe('groupRecoveryCode', () => {
  it.each([
    ['ABCDEFGHJKMNPQRS', 'ABCD-EFGH-JKMN-PQRS'],
    ['ABCDEFGHJKMN', 'ABCD-EFGH-JKMN'],
    ['ABCDEFGHJK', 'ABCD-EFGH-JK'],
    ['ABCD-EFGH-JKMN', 'ABCD-EFGH-JKMN'],
    ['ABCDE-FGHJK', 'ABCDE-FGHJK'],
    ['ABC', 'ABC'],
    ['', ''],
  ])('%j is shown as %j', (code, shown) => {
    expect(groupRecoveryCode(code)).toBe(shown);
  });
});

it('withoutSpaces removes every white space and keeps dashes and case', () => {
  expect(withoutSpaces(' abcd EFGH\tJKMN-PQRS\n')).toBe('abcdEFGHJKMN-PQRS');
});
