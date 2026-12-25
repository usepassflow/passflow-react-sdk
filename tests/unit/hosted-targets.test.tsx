import { Providers } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { appId, jwt } from '@/components/provider/__tests__/support/federated-harness';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { useFederatedStartPayload } from '@/hooks/use-provider';
import { useSignInEnding } from '@/hooks/use-sign-in-ending';
import { hostedEntry } from '@/utils/hosted-entry';
import {
  hostedLandingUrl, joinedTenantOf, judgeTarget, type TargetVerdict, withJoinedTenant, withoutOwnRedirect,
} from '@/utils/hosted-target';
import { flow } from './support/hosted-flow';
import { calls, openPage, settings } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

const origin = window.location.origin;
const page = origin + '/web/signin';
const none = { kind: 'none' } as const;
const invalid = { kind: 'invalid' } as const;
const valid = (path: string): TargetVerdict => ({ kind: 'valid', url: origin + path });
const push = '/web/push-enrolment';
const bank = '/web/bank-lock?tenant_id=1&request_id=2';
const cases: [string | undefined | null, TargetVerdict, string?][] = [
  [null, none], [undefined, none], ['', none], ['   ', none], ['/web', none], ['/web/', none],
  ['/web/signin', none], ['/web/signin?x=1', none], [page + '/', none],
  [push, valid(push)], [origin + push, valid(push)], [push + '/', valid(push)], ['push-enrolment', valid(push)],
  [bank, valid(bank)], ['/elsewhere', invalid], ['/website', invalid], ['//evil.example', invalid],
  [origin + '//evil.example/x', invalid], ['javascript:alert(1)', invalid], ['http://[', invalid],
  [push + '//', invalid], ['/web/a%2Fb', invalid], ['/web/a//b', invalid],
  ['https://evil.example/web/x', invalid], ['//evil.example/web/x', invalid],
  [origin.replace(/(:\d+)?$/, ':8443') + '/web/x', invalid],
  [origin.replace('http:', 'https:') + '/web/x', invalid],
  [origin.replace('://', '://user@') + '/web/x', invalid],
  [origin.replace('://', '://:secret@') + '/web/x', invalid],
  ['/prod/web/x', valid('/prod/web/x'), '/prod/web'], ['/web/x', invalid, '/prod/web'],
  ['/', none, ''], [origin + '//', invalid, ''], ['/keys', valid('/keys'), ''],
];

describe(scenario('Target verdicts'), () => {
  it.each(cases)('judges %s as %j at mount %s', (target, expected, mount = '/web') => {
    const place = { href: origin + mount + '/signin?old=1', mount, signInPath: mount + '/signin' };
    expect(judgeTarget(target, place)).toEqual(expected);
  });

  it.each(['/web/keys', 'keys', origin + '/elsewhere'])('omits local %s without dropping the invitation', (url) => {
    expect(withoutOwnRedirect({ redirect_url: url, invite_token: 'invite' }, origin)).toEqual({ invite_token: 'invite' });
  });

  it('preserves the original query and fragment outside a Google landing', () => {
    const place = { href: page, mount: '/web', signInPath: '/web/signin' };
    const target = judgeTarget('/web/x/?prompt=login&x=%2F#keep', place);
    expect(target).toEqual(valid('/web/x?prompt=login&x=%2F#keep'));
    expect(hostedLandingUrl('a+b', target, place)).toBe(
      page + '?appid=a%2Bb&redirectto=' + encodeURIComponent(origin + '/web/x?x=%2F'),
    );
  });
});

describe('The joined tenant in the address', () => {
  it.each([
    ['https://app.example/in', 'https://app.example/in?joined_tenant_id=t1'],
    ['https://app.example/in?', 'https://app.example/in?joined_tenant_id=t1'],
    ['https://app.example/in?a=1', 'https://app.example/in?a=1&joined_tenant_id=t1'],
    ['https://app.example/in#top', 'https://app.example/in?joined_tenant_id=t1#top'],
    ['https://app.example/in?a=1#/route?b=2', 'https://app.example/in?a=1&joined_tenant_id=t1#/route?b=2'],
    ['https://app.example/in#/route?joined_tenant_id=x', 'https://app.example/in?joined_tenant_id=t1#/route?joined_tenant_id=x'],
    ['https://app.example/in?joined_tenant_id=old', 'https://app.example/in?joined_tenant_id=t1'],
    [
      'https://app.example/in?joined_tenant_id=old&a=1&joined%5Ftenant_id=older&b=2',
      'https://app.example/in?a=1&b=2&joined_tenant_id=t1',
    ],
    [
      'https://app.example/in?q=a%20b+c&r=%zz&&u=x?y&flag&my_joined_tenant_id=1',
      'https://app.example/in?q=a%20b+c&r=%zz&&u=x?y&flag&my_joined_tenant_id=1&joined_tenant_id=t1',
    ],
    ['myapp://joined', 'myapp://joined?joined_tenant_id=t1'],
    ['myapp:joined?a=1#b', 'myapp:joined?a=1&joined_tenant_id=t1#b'],
  ])('adds it to %s', (address, expected) => {
    expect(withJoinedTenant(address, 't1')).toBe(expected);
  });

  it('encodes the id, and leaves the address alone without one', () => {
    expect(withJoinedTenant('https://app.example/in', 'a&b #c')).toBe('https://app.example/in?joined_tenant_id=a%26b%20%23c');
    const address = 'https://app.example/in?joined_tenant_id=old#x';
    expect(withJoinedTenant(address, undefined)).toBe(address);
  });

  const tenants = (...ids: string[]) => jwt({ passflow_tm: Object.fromEntries(ids.map((id) => [id, { tenant_id: id, groups: {} }])) });
  it.each([
    ['the answer first', tenants('one'), { tenant_id: 'answer' }, 'answer'],
    ['the only tenant of the invitation', tenants('one'), { hosted_session: true }, 'one'],
    ['nothing for two tenants', tenants('one', 'two'), {}, undefined],
    ['the answer for two tenants', tenants('one', 'two'), { tenant_id: 'two' }, 'two'],
    ['nothing for no tenant', tenants(), {}, undefined],
    ['nothing without the claim', jwt({}), undefined, undefined],
    ['nothing for an unreadable token', 'unreadable', undefined, undefined],
    ['nothing without an invitation', undefined, { tenant_id: 'answer' }, undefined],
  ])('takes %s', (_name, token, answer, expected) => {
    expect(joinedTenantOf(token, answer)).toBe(expected);
  });
});

function useDestinations(target?: string | null) {
  return {
    ...useSignInEnding(),
    auth: useAuth(),
    app: useAppSettings().appSettings,
    start: useFederatedStartPayload(target ?? undefined, false, 'login-page'),
  };
}

describe(scenario('Password and Google agree'), () => {
  it.each(cases)('ends at %s with verdict %j at mount %s', async (target, expected, mount = '/web') => {
    const net = openPage(mount + '/signin');
    const { result } = renderHook(() => useDestinations(target), { wrapper: flow(target, mount) });
    await net.releaseSettings(settings(net));
    await waitFor(() => expect(result.current.auth.isSignedIn && !!result.current.app).toBe(true));
    const count = net.requests.length;
    const assigned: string[] = [];
    const assign = window.location.assign;
    window.location.assign = (url) => {
      assigned.push(String(url));
      assign(url);
    };
    const verdict = judgeTarget(target, { href: location.href, mount, signInPath: mount + '/signin' });
    const entry = hostedEntry({
      hasUrlError: false, landing: 'none', target: verdict.kind, promptLogin: true,
      session: 'signed-in', hasInviteToken: false,
    });
    expect(entry).toBe(expected.kind === 'invalid' ? 'start-from-app' : 'form');
    // Building a payload does not initiate a redirect. Even the fallback must never contain a rejected URL.
    const google = result.current.start(Providers.google);
    const signIn = origin + mount + '/signin';
    const dest = expected.kind === 'valid' ? expected.url : signIn;
    expect(google.redirect_url).toBe(signIn + '?appid=' + appId + '&redirectto=' + encodeURIComponent(dest));
    await act(() => result.current.finishSignIn('https://ignored.example', 'https://default.example'));
    expect(assigned).toEqual(expected.kind === 'valid' ? [expected.url] : []);
    expect(net.forwards).toEqual(assigned);
    if (expected.kind !== 'valid') {
      expect(result.current.ending).toBe(expected.kind === 'none' ? 'signed-in' : 'start-from-app');
    }
    expect(net.requests.slice(count)).toEqual([]);
  });
});

describe(scenario('Registered landing'), () => {
  for (const pkce of [false, true]) {
    for (const route of ['signin', 'signup', 'invitation']) {
      it.each([true, false])(`uses the registered path from ${route}, PKCE ${pkce}, target %s`, async (hasTarget) => {
        const mount = '/prod/web';
        const net = openPage(mount + '/' + route, '?prompt=login&state=discard');
        const raw = hasTarget
          ? '/prod/web/x/?AppID=1&app_id=2&APP_Id=3&REDIRECTto=4&ProMPT=login&keep=1#discard'
          : undefined;
        const { result } = renderHook(() => useDestinations(raw), {
          wrapper: flow(raw, mount, { state: 'discard', scopes: ['other.scope'] }),
        });
        await net.releaseSettings({ ...settings(net), pkce_enabled: pkce });
        await waitFor(() => expect(result.current.app?.pkce_enabled).toBe(pkce));
        const body = result.current.start(Providers.google, 'invite');
        const signIn = origin + mount + '/signin';
        const target = hasTarget ? origin + mount + '/x?keep=1' : signIn;
        expect(body.redirect_url).toBe(signIn + '?appid=' + appId + '&redirectto=' + encodeURIComponent(target));
        expect(body.invite_token).toBe('invite');
        expect(body.state).toBeUndefined();
        expect(body.scopes ?? []).not.toContain('other.scope');
        expect(calls(net, '/auth/redirect/check')).toEqual([]);
      });
    }
  }
});
