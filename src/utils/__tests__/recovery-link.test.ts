import { describe, expect, it } from 'vitest';
import { readRecoveryLink, recoveryFragment, withoutRecoveryLink } from '../recovery-link';

describe('readRecoveryLink', () => {
  it('reads the token and the user id of a plain fragment', () => {
    expect(readRecoveryLink('', '#recovery_token=ABCD-1234&user_id=u1')).toEqual({ token: 'ABCD-1234', userId: 'u1' });
  });

  it('reads them from the query', () => {
    expect(readRecoveryLink('?app_id=a&recovery_token=t&user_id=u1', '')).toEqual({ token: 't', userId: 'u1' });
  });

  it('takes the query before the fragment, and mixes nothing of the two', () => {
    expect(readRecoveryLink('?recovery_token=query', '#recovery_token=fragment&user_id=u1')).toEqual({ token: 'query' });
  });

  it('reads the fragment when the query has a user id only', () => {
    expect(readRecoveryLink('?user_id=other', '#recovery_token=t&user_id=u1')).toEqual({ token: 't', userId: 'u1' });
  });

  it.each([
    ['query', '?recovery_token=t&amp;user_id=u1', ''],
    ['fragment', '', '#recovery_token=t&amp;user_id=u1'],
  ])('reads an HTML-escaped separator in the %s', (_place, search, hash) => {
    expect(readRecoveryLink(search, hash)).toEqual({ token: 't', userId: 'u1' });
  });

  it('leaves the user id out when the link has none', () => {
    expect(readRecoveryLink('', '#recovery_token=t')).toEqual({ token: 't' });
    expect(readRecoveryLink('', '#recovery_token=t&user_id=')).toEqual({ token: 't' });
  });

  it.each([
    ['nothing', '', ''],
    ['an empty token', '?recovery_token=&user_id=u1', '#recovery_token='],
    ['a user id alone', '?user_id=u1', '#user_id=u1'],
    ['the fragment of a sign-in', '', '#access_token=a&refresh_token=r'],
    ['a hash route', '', '#/recovery?app_id=a&recovery_token=t'],
  ])('finds no link in %s', (_name, search, hash) => {
    expect(readRecoveryLink(search, hash)).toBeUndefined();
  });
});

describe('withoutRecoveryLink', () => {
  it('takes the link out and keeps the rest as it was written', () => {
    expect(withoutRecoveryLink('?scopes=a%20b+c&recovery_token=t&user_id=u1&state=x%2Fy')).toBe('?scopes=a%20b+c&state=x%2Fy');
  });

  it('leaves no question mark when nothing else was there', () => {
    expect(withoutRecoveryLink('?recovery_token=t&user_id=u1')).toBe('');
  });

  it('takes it out of a query with HTML-escaped separators', () => {
    expect(withoutRecoveryLink('?app_id=a&amp;recovery_token=t&amp;user_id=u1')).toBe('?app_id=a');
  });

  it.each(['', '?app_id=a&user_id=u1'])('does not change a query without a token: "%s"', (search) => {
    expect(withoutRecoveryLink(search)).toBe(search);
  });
});

describe('recoveryFragment', () => {
  it('is read back as the same link', () => {
    const link = { token: 'AB&C=1', userId: 'u 1' };
    expect(readRecoveryLink('', recoveryFragment(link))).toEqual(link);
  });

  it('leaves out a missing user id, and is empty without a link', () => {
    expect(recoveryFragment({ token: 't' })).toBe('#recovery_token=t');
    expect(recoveryFragment(undefined)).toBe('');
  });
});
