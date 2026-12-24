import { describe, expect, it } from 'vitest';
import { hostedEntry, type HostedEntry, type HostedEntryInput, withPromptLogin } from '@/utils/hosted-entry';
import { withoutRedirectErrors } from '@/utils/second-factor';
import { scenario } from './support/hosted-scenarios';

const visit: HostedEntryInput = {
  hasUrlError: false, landing: 'none', target: 'none', promptLogin: false, session: 'signed-in', hasInviteToken: false,
};

describe(scenario('Entry precedence'), () => {
  const decisions: [string, Partial<HostedEntryInput>, HostedEntry][] = [
    ['URL error before exchange', { hasUrlError: true, landing: 'pending' }, 'form'],
    ['URL error before failure', { hasUrlError: true, landing: 'failed' }, 'form'],
    ['URL error before invalid target', { hasUrlError: true, target: 'invalid' }, 'form'],
    ['exchange before target', { landing: 'pending', target: 'invalid' }, 'pending'],
    ['failed landing before prompt', { landing: 'failed', promptLogin: true }, 'landing-failed'],
    ['failed landing before target', { landing: 'failed', target: 'invalid' }, 'landing-failed'],
    ['pending exchange before a live invite', { landing: 'pending', hasInviteToken: true }, 'pending'],
    ['code step before target', { landing: 'email-code', target: 'invalid' }, 'form'],
    ['target before prompt', { target: 'invalid', promptLogin: true }, 'start-from-app'],
    ['target before read', { target: 'invalid', session: 'loading' }, 'start-from-app'],
    ['target before invitation', { target: 'invalid', hasInviteToken: true }, 'start-from-app'],
    ['prompt before read', { promptLogin: true, session: 'loading' }, 'form'],
    ['prompt before failure', { promptLogin: true, session: 'error' }, 'form'],
    ['prompt before invitation', { promptLogin: true, hasInviteToken: true }, 'form'],
    ['prompt before finish', { promptLogin: true }, 'form'],
    ['reading before invitation', { session: 'loading', hasInviteToken: true }, 'loading'],
    ['error before invitation', { session: 'error', hasInviteToken: true }, 'session-error'],
    ['signed out with invitation', { session: 'signed-out', hasInviteToken: true }, 'form'],
    ['invitation before finish', { hasInviteToken: true }, 'invitation'],
    ['live visit', {}, 'finish'],
    ['live visit with target', { target: 'valid' }, 'finish'],
  ];
  it.each(decisions)('%s returns the first applicable state', (_, fields, expected) => {
    expect(hostedEntry({ ...visit, ...fields })).toBe(expected);
  });

  it.each([
    ['loading', 'pending'], ['error', 'session-error'], ['signed-out', 'form'], ['signed-in', 'finish'],
  ] as const)('a completed landing with %s ignores prompt, invitation and target', (session, expected) => {
    expect(hostedEntry({
      ...visit, landing: 'signed-in', target: 'invalid', promptLogin: true, hasInviteToken: true, session,
    })).toBe(expected);
  });

  it('adds one login prompt and preserves even the error until the step is left', () => {
    expect(withPromptLogin('')).toBe('?prompt=login');
    const search = withPromptLogin('?prompt=none&error=e&message=old&x=1&x=2');
    expect(search.startsWith('?')).toBe(true);
    expect(new URLSearchParams(search).getAll('prompt')).toEqual(['login']);
    expect(new URLSearchParams(search).getAll('x')).toEqual(['1', '2']);
    expect(Object.fromEntries(new URLSearchParams(search))).toMatchObject({ error: 'e', message: 'old' });
  });

  const redirectErrors = 'code=c&error=e&error_description=d&error_uri=u&message=m&error=e2';

  it('takes only the redirect error out of a search and keeps repeated values in order', () => {
    const kept = [['x', '2'], ['state', 's'], ['x', '1'], ['token', 't'], ['email', 'a+b@example.com'], ['empty', '']];
    const search = '?' + new URLSearchParams(kept) + '&' + redirectErrors;
    expect([...new URLSearchParams(withoutRedirectErrors(search))]).toEqual(kept);
    expect(withoutRedirectErrors('?' + redirectErrors)).toBe('');
  });
});
