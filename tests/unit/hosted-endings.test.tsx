import { act, render, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it } from 'vitest';
import { appId, deferred, type HttpReply, jwt } from '@/components/provider/__tests__/support/federated-harness';
import { googleSettings, installPicker, nativeComplete } from '@/components/provider/__tests__/support/native-picker';
import { useAuth } from '@/hooks/use-auth';
import { useGoogleNative } from '@/hooks/use-google-native';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { useResetPassword } from '@/hooks/use-reset-password';
import { useSignInEnding } from '@/hooks/use-sign-in-ending';
import { useSignIn } from '@/hooks/use-signin';
import { useSignUp } from '@/hooks/use-signup';
import { redirectOf } from '@/utils/hosted-target';
import { flow } from './support/hosted-flow';
import { accepted, calls, credentials, failure, infoPath, openPage, person, provider, settings, signedOut } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

const own = '/web/keys';
const foreign = 'https://app.example/after?keep=one#section';
const other = 'https://another.example/done';
const check = '/auth/redirect/check';
const login = '/auth/login';
const invite = (redirect_url: string) => jwt({ redirect_url });
const code = { data: { email_verification_required: true, challenge_id: 'mail', message: 'Enter code' } };

function useActions() {
  return {
    ...useSignInEnding(), signIn: useSignIn(), signUp: useSignUp(), reset: useResetPassword(),
    leave: useLeaveStep('/web/signin'), auth: useAuth(),
  };
}

async function ready(target = own, search = '') {
  const net = openPage('/web/signin', search);
  const { result } = renderHook(useActions, { wrapper: flow(target) });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
  const start = async (address?: string) => {
    const payload = { ...credentials, ...(address ? { invite_token: invite(address) } : {}) };
    await act(async () => {
      expect(await result.current.signIn.fetch(payload, 'password')).toBe('signed-in');
    });
  };
  const finish = (...args: Parameters<typeof result.current.finishSignIn>) =>
    act(() => result.current.finishSignIn(...args));
  return { net, result, start, finish };
}

describe(scenario('Ending decisions'), () => {
  it.each([
    [location.origin + '/web/keys/?x=1#keep', 'checking', location.origin + '/web/keys?x=1#keep'],
    [location.origin + '/web/signin', 'signed-in', undefined],
    [location.origin + '/not-here', 'start-from-app', undefined],
    ['javascript:alert(1)', 'refused', undefined],
  ] as const)('judges an issued address %s before any fallback', async (address, ending, destination) => {
    const { net, result, finish } = await ready('/web/other');
    const count = net.requests.length;
    await finish(address, foreign, { issued: true });
    expect(result.current.ending).toBe(ending);
    expect(net.forwards).toEqual(destination ? [destination] : []);
    expect(net.requests.slice(count)).toEqual([]);
  });

  it('uses no default or arbitrary request outside the flow', async () => {
    const net = openPage();
    const { result } = renderHook(useActions, { wrapper: provider() });
    await net.releaseSettings(settings(net));
    await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
    const count = net.requests.length;
    await act(() => result.current.finishSignIn(foreign, other));
    expect(result.current.ending).toBe('signed-in');
    expect(net.forwards).toEqual([]);
    expect(net.requests.slice(count)).toEqual([]);
  });

  it('an explicit empty join ignores and consumes a kept address and ignores the page target', async () => {
    const { net, result, start, finish } = await ready();
    net.endpoints.set(login, accepted);
    await start(foreign);
    await finish(undefined, other, { issued: true });
    expect(result.current.ending).toBe('signed-in');
    expect(net.forwards).toEqual([]);
    await finish();
    expect(net.forwards).toEqual([location.origin + own]);
    expect(calls(net, check)).toEqual([]);
  });

  it('checks the explicit destination rather than an older accepted invitation', async () => {
    const { net, start, finish } = await ready();
    net.endpoints.set(login, accepted);
    await start(other);
    net.endpoints.set(check, { data: { redirect_url: 'https://app.example/checked' } });
    const count = net.requests.length;
    await finish(foreign, undefined, { issued: true });
    expect(net.requests.slice(count).map((r) => r.path)).toEqual([check]);
    expect(calls(net, check)[0]?.body.redirect_url).toBe(foreign);
    expect(net.forwards).toEqual(['https://app.example/checked']);
  });
});

describe(scenario('Checked destination retry'), () => {
  it('rechecks the exact address after a server failure, then uses the reply unchanged', async () => {
    const { net, result, finish } = await ready();
    net.endpoints.set(check, failure(500));
    await finish(foreign, undefined, { issued: true });
    expect(net.forwards).toEqual([]);
    expect(calls(net, check)).toHaveLength(1);
    net.endpoints.set(check, { data: { redirect_url: other } });
    act(() => result.current.retry());
    await waitFor(() => expect(net.forwards).toEqual([other]));
    expect(calls(net, check).map(({ body }) => body.redirect_url)).toEqual([foreign, foreign]);
  });

  it('refuses an unsafe server reply', async () => {
    const { net, result, finish } = await ready();
    net.endpoints.set(check, { data: { redirect_url: 'javascript:alert(1)' } });
    await finish(foreign, undefined, { issued: true });
    expect(result.current.ending).toBe('refused');
    expect(net.forwards).toEqual([]);
  });
});

describe('An address the server refuses', () => {
  const refused = failure(400, 'error.app.redirect.url.not.registered');

  it.each([
    ['after a sign-in', {}, 'refused'],
    ['after a sign-in that joined a tenant', { joinedTenantId: 't1' }, 'joined-refused'],
    ['after a join', { joined: true }, 'joined-refused'],
  ] as const)('%s, also after a retry', async (_name, options, ending) => {
    const { net, result, finish } = await ready();
    net.endpoints.set(check, refused);
    await finish(foreign, undefined, { issued: true, ...options });
    await waitFor(() => expect(result.current.ending).toBe(ending));
    net.endpoints.set(check, failure(500));
    await finish(foreign, undefined, { issued: true, ...options });
    expect(result.current.ending).toBe('unavailable');
    net.endpoints.set(check, refused);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.ending).toBe(ending));
    expect(net.forwards).toEqual([]);
  });

  it('is an ordinary refusal again for a sign-in after a join', async () => {
    const { net, result, finish } = await ready();
    net.endpoints.set(check, refused);
    await finish(foreign, undefined, { issued: true, joinedTenantId: 't1' });
    await finish(foreign, undefined, { issued: true });
    expect(result.current.ending).toBe('refused');
  });
});

describe('The joined tenant after an accepted invitation', () => {
  const inviteTo = (redirect_url: string | undefined, ...ids: string[]) =>
    jwt({ redirect_url, passflow_tm: Object.fromEntries(ids.map((id) => [id, { tenant_id: id, groups: {} }])) });
  const joined = 'https://app.example/after?keep=one&joined_tenant_id=t1#section';

  it.each([
    ['of the invitation', foreign, ['t1'], {}, joined],
    ['of the answer', foreign, ['t2'], { tenant_id: 't1' }, joined],
    ['on an own page', location.origin + own, ['t1'], {}, location.origin + own + '?joined_tenant_id=t1'],
    ['not for two tenants', foreign, ['t1', 't2'], {}, foreign],
    ['not on the page target', undefined, ['t1'], {}, location.origin + own],
  ] as const)('goes with the address: %s', async (_name, address, ids, extra, expected) => {
    const { net, result, finish } = await ready();
    net.endpoints.set(login, { data: { ...accepted.data, ...extra } });
    await act(async () => {
      await result.current.signIn.fetch({ ...credentials, invite_token: inviteTo(address, ...ids) }, 'password');
    });
    await finish();
    expect(net.forwards).toEqual([expected]);
    expect(calls(net, check).map(({ body }) => body.redirect_url)).toEqual(address === foreign ? [foreign] : []);
  });

  it('is still there after a retry', async () => {
    const { net, result, finish } = await ready();
    net.endpoints.set(check, failure(500));
    await finish(foreign, undefined, { issued: true, joinedTenantId: 't1' });
    expect(net.forwards).toEqual([]);
    net.endpoints.delete(check);
    act(() => result.current.retry());
    await waitFor(() => expect(net.forwards).toEqual([joined]));
    expect(calls(net, check).map(({ body }) => body.redirect_url)).toEqual([foreign, foreign]);
  });

  it('is not added after a password reset', async () => {
    const { net, result, finish } = await ready();
    net.endpoints.set('/auth/password/change', accepted);
    await act(async () => {
      await result.current.reset.fetch('NewPassword1!', inviteTo(foreign, 't1'));
    });
    await finish();
    expect(net.forwards).toEqual([foreign]);
  });
});

describe(scenario('Issued address lifetime'), () => {
  it('never treats a token in the query as an accepted invitation', async () => {
    const { net, finish } = await ready(own, '?invite_token=' + invite(foreign));
    await finish();
    expect(net.forwards).toEqual([location.origin + own]);
    expect(redirectOf('unreadable')).toBeUndefined();
    expect(redirectOf(undefined)).toBeUndefined();
  });

  it('uses the accepted invitation once, even after a refused replacement', async () => {
    const { net, result, start, finish } = await ready();
    net.endpoints.set(login, accepted);
    await start(foreign);
    net.endpoints.set(login, failure(400));
    await act(async () => {
      expect(await result.current.signIn.fetch({ ...credentials, invite_token: invite(other) }, 'password')).toBe(false);
    });
    await finish();
    await finish();
    expect(net.forwards).toEqual([foreign, location.origin + own]);
    expect(calls(net, check)).toHaveLength(1);
  });

  it.each([true, false])('accepted registration replaces the previous invitation, token present: %s', async (has) => {
    const { net, result, start, finish } = await ready();
    net.endpoints.set(login, accepted);
    net.endpoints.set('/auth/register', accepted);
    await start(other);
    await act(async () => {
      expect(await result.current.signUp.fetch({
        user: credentials, ...(has ? { invite_token: invite(foreign) } : {}),
      }, 'password')).toBe('signed-in');
    });
    await finish();
    expect(net.forwards).toEqual([has ? foreign : location.origin + own]);
  });

  it.each(['cancel', 'leave', 'verify'] as const)('after refused resend and %s only verification keeps the address', async (exit) => {
    const { net, result, finish } = await ready();
    net.endpoints.set(login, code);
    await act(async () => {
      await result.current.signIn.fetch({ ...credentials, invite_token: invite(foreign) }, 'password');
    });
    expect(result.current.signIn.emailCode.step.kind).toBe('code');
    net.endpoints.set(login, failure(400));
    await act(async () => { await result.current.signIn.emailCode.resend(); });
    expect(calls(net, login)).toHaveLength(2);
    if (exit === 'cancel') act(() => result.current.signIn.emailCode.cancel());
    if (exit === 'leave') act(() => result.current.leave());
    if (exit === 'verify') {
      net.endpoints.set('/auth/validate', accepted);
      await act(async () => {
        expect(await result.current.signIn.emailCode.verify('123456')).toMatchObject({ hosted_session: true });
      });
    }
    await finish();
    expect(net.forwards[net.forwards.length - 1]).toBe(exit === 'verify' ? foreign : location.origin + own);
    expect(calls(net, check)).toHaveLength(exit === 'verify' ? 1 : 0);
  });

  it.each(['answer', 'token', 'neither', 'code'] as const)('reset with destination from %s uses the accepted source', async (source) => {
    const { net, result, finish } = await ready();
    const token = jwt(source === 'neither' ? {} : { redirect_url: foreign });
    net.endpoints.set('/auth/password/change', source === 'code' ? code : {
      data: { ...accepted.data, ...(source === 'answer' ? { redirect_url: other } : {}) },
    });
    await act(async () => {
      expect(await result.current.reset.fetch('NewPassword1!', token)).toBe(source !== 'code');
    });
    if (source === 'code') {
      net.endpoints.set('/auth/validate', accepted);
      await act(async () => {
        expect(await result.current.reset.emailCode.verify('123456')).toMatchObject({ hosted_session: true });
      });
    }
    await finish();
    expect(net.forwards).toEqual([source === 'answer' ? other : source === 'neither' ? location.origin + own : foreign]);
  });

  it.each(['picker', 'automatic'] as const)('keeps the invitation accepted by the %s Google sign-in', async (mode) => {
    const token = invite(foreign);
    const net = openPage('/web/signin', '?invite_token=' + token);
    localStorage.setItem('passflow_last_sign_in_method_' + appId, 'google');
    const picker = installPicker(net);
    try {
      net.endpoints.set(nativeComplete, accepted);
      const { result } = renderHook(() => ({ google: useGoogleNative(), ...useSignInEnding() }), { wrapper: flow(own) });
      await net.releaseSettings({ ...googleSettings(net), pkce_enabled: false });
      await waitFor(() => expect(result.current.google.available).toBe(true));
      await act(async () => {
        const response = mode === 'picker'
          ? await result.current.google.signIn(token)
          : await result.current.google.autoSignIn(new AbortController().signal);
        expect(response.status).toBe('signed-in');
      });
      expect(calls(net, nativeComplete)).toHaveLength(1);
      await act(() => result.current.finishSignIn());
      expect(net.forwards).toEqual([foreign]);
    } finally {
      picker.restore();
    }
  });

  it('a late answer cannot replace the newer accepted invitation', async () => {
    const { net, result, start, finish } = await ready();
    const late = deferred<HttpReply>();
    net.endpoints.set(login, late.promise);
    let pending!: ReturnType<typeof result.current.signIn.fetch>;
    act(() => {
      pending = result.current.signIn.fetch({ ...credentials, invite_token: invite(other) }, 'password');
    });
    await waitFor(() => expect(calls(net, login)).toHaveLength(1));
    act(() => result.current.signIn.reset());
    net.endpoints.set(login, accepted);
    await start(foreign);
    await act(async () => {
      late.resolve(code);
      expect(await pending).toBe(false);
    });
    expect(result.current.signIn.emailCode.step.kind).toBe('none');
    await finish();
    expect(net.forwards).toEqual([foreign]);
  });

  it('a replacement without an invitation clears a previous destination', async () => {
    const { net, start, finish } = await ready();
    net.endpoints.set(login, accepted);
    await start(foreign);
    await start();
    await finish();
    expect(net.forwards).toEqual([location.origin + own]);
    expect(calls(net, check)).toEqual([]);
  });

  it('a blocked federated start never opens a kept address', async () => {
    const { net, result, start } = await ready('https://elsewhere.example');
    net.endpoints.set(login, accepted);
    await start(foreign);
    act(() => result.current.showStartFromApp());
    expect(result.current.ending).toBe('start-from-app');
    expect(net.forwards).toEqual([]);
    expect(calls(net, check)).toEqual([]);
  });
});

describe.each([false, true])('a join that is reading the session, StrictMode %s', (reactStrictMode) => {
  async function openJoin() {
    const net = openPage('/web/invitation');
    const signIns: string[] = [];
    let current!: ReturnType<typeof useSignInEnding>;
    const Ending = () => {
      current = useSignInEnding();
      return null;
    };
    const Provider = provider({ upgrade: { onSignInRequired: () => { signIns.push('sign-in'); } } });
    const page = (id?: string) => {
      const tree = <Provider>{id && <Ending key={id} />}</Provider>;
      return reactStrictMode ? <StrictMode>{tree}</StrictMode> : tree;
    };
    const { rerender } = render(page('first'));
    await net.releaseSettings(settings(net));
    await waitFor(() => expect(calls(net, infoPath)).not.toHaveLength(0));
    // Let the page's own read settle: the provider then knows the person.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const join = async () => {
      const read = deferred<HttpReply>();
      net.endpoints.set(infoPath, read.promise);
      const count = calls(net, infoPath).length;
      await act(() => current.finishSignIn(undefined, undefined, { issued: true, joined: true }));
      await waitFor(() => expect(calls(net, infoPath).length).toBeGreaterThan(count));
      return (answer: HttpReply) => act(async () => { read.resolve(answer); });
    };
    return { signIns, join, show: (id?: string) => rerender(page(id)), ending: () => current.ending };
  }

  it('opens no sign-in for the session it ended', async () => {
    const { signIns, join, ending } = await openJoin();
    const answer = await join();
    await answer(signedOut);
    expect(ending()).toBe('joined-signed-out');
    expect(signIns).toEqual([]);
  });

  it('releases the hold when it unmounts', async () => {
    const { signIns, join, show } = await openJoin();
    const answer = await join();
    show();
    await answer(signedOut);
    expect(signIns).toEqual(['sign-in']);
  });

  it('an older join does not release the hold of a newer one', async () => {
    const { signIns, join, show, ending } = await openJoin();
    const answerFirst = await join();
    show('second');
    const answerSecond = await join();
    await answerFirst(person());
    await answerSecond(signedOut);
    expect(ending()).toBe('joined-signed-out');
    expect(signIns).toEqual([]);
  });
});
