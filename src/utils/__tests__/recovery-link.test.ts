import { describe, expect, it } from 'vitest';
import { pageWithoutRecoveryLink, readRecoveryLink, recoveryFragment, withoutRecoveryLink } from '../recovery-link';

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

  it('reads the query of a hash route', () => {
    expect(readRecoveryLink('', '#/recovery?app_id=a&recovery_token=t&user_id=u1')).toEqual({ token: 't', userId: 'u1' });
  });

  it('reads the query of a hash route with no slash', () => {
    expect(readRecoveryLink('', '#recovery?recovery_token=t&user_id=u1')).toEqual({ token: 't', userId: 'u1' });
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
    ['a hash route without a token', '', '#/recovery?user_id=u1'],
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

describe('pageWithoutRecoveryLink', () => {
  it.each([
    ['the query', '/a?x=1&recovery_token=t&user_id=u1#top', '/a?x=1#top'],
    ['a plain fragment', '/a?x=1#recovery_token=t&user_id=u1', '/a?x=1'],
    ['a hash route, which stays', '/a?x=1#/recovery?recovery_token=t&user_id=u1&y=a%20b', '/a?x=1#/recovery?y=a%20b'],
    ['a hash route with nothing else', '/#/recovery?recovery_token=t', '/#/recovery'],
    ['a hash route with no slash', '/a#recovery?recovery_token=t&user_id=u1&y=1', '/a#recovery?y=1'],
    ['every place at once', '/a?recovery_token=t#recovery_token=t', '/a'],
  ])('takes the link out of %s', (_place, page, rest) => {
    expect(pageWithoutRecoveryLink(page)).toBe(rest);
  });

  it.each(['/a?x=1&user_id=u1#top', '/#/team?user_id=u1', '/#team?user_id=u1', '/'])('leaves %s as it is', (page) => {
    expect(pageWithoutRecoveryLink(page)).toBe(page);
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
