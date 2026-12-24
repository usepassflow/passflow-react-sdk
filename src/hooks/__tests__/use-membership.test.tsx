import { PassflowEvent, type PassflowSubscriber, type UserMembership } from '@passflow/core';
import { act, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '@/context/passflow-context';
import { useJoinInvite } from '../use-join-invite';
import { useMembership } from '../use-membership';

function membership(name: string): UserMembership {
  const tenant = { id: name, name };
  return { raw: [{ ...tenant, roles: ['member'], groups: [] }], tenants: [{ tenant, roles: ['member'], groups: [] }] };
}

function session(name: string, authenticated = true) {
  const state = { authenticated, value: membership(name) as UserMembership | undefined };
  const subscribers = new Map<PassflowSubscriber, PassflowEvent[] | undefined>();
  const passflow = {
    isAuthenticated: () => state.authenticated,
    getMembership: () => state.value,
    subscribe: (s: PassflowSubscriber, events?: PassflowEvent[]) => subscribers.set(s, events),
    unsubscribe: (s: PassflowSubscriber) => subscribers.delete(s),
    joinInvitation: async (token: string) => {
      if (token === 'invalid') throw new Error('invalid invitation');
      state.value = membership('joined');
      return { access_token: 'joined-session' };
    },
  };
  const context = { passflow, state: initialState, dispatch: () => undefined } as unknown as PassflowContextType;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PassflowContext.Provider value={context}>{children}</PassflowContext.Provider>
  );
  const emit = (event: PassflowEvent) =>
    act(() => {
      for (const [subscriber, events] of subscribers) {
        if (!events || events.includes(event)) subscriber.onAuthChange(event, undefined as never);
      }
    });
  return { wrapper, context, state, emit };
}

describe('REQ-4 useMembership', () => {
  it.each([true, false])('gates cached membership on authentication (%s)', (authenticated) => {
    const s = session('one', authenticated);
    const { result } = renderHook(useMembership, s);
    expect(result.current).toEqual(authenticated ? membership('one') : undefined);
  });

  it('withholds even authenticated cached membership during server rendering', () => {
    const { wrapper: Wrapper } = session('cached');
    const Probe = () => <span>{useMembership() === undefined ? 'unset' : 'present'}</span>;
    expect(
      renderToString(
        <Wrapper>
          <Probe />
        </Wrapper>,
      ),
    ).toContain('unset');
  });

  it('returns undefined when the signed-in session has no membership claim', () => {
    const s = session('one');
    s.state.value = undefined;
    expect(renderHook(useMembership, s).result.current).toBeUndefined();
  });

  it.each([PassflowEvent.SignIn, PassflowEvent.Register, PassflowEvent.Refresh, PassflowEvent.SessionRestored])(
    'reads updated membership on %s',
    (event) => {
      const s = session('old', event === PassflowEvent.Refresh);
      const { result } = renderHook(useMembership, s);
      s.state.authenticated = true;
      s.state.value = membership('new');
      s.emit(event);
      expect(result.current).toEqual(membership('new'));
    },
  );

  it.each([PassflowEvent.SignOut, PassflowEvent.SessionExpired, PassflowEvent.TokenCacheExpired])(
    'clears the previous membership on %s without needing another event',
    (event) => {
      const s = session('old');
      const { result } = renderHook(useMembership, s);
      expect(result.current).toEqual(membership('old'));
      s.state.authenticated = false;
      s.emit(event);
      expect(result.current).toBeUndefined();
    },
  );

  it('returns undefined after the instance signs out', () => {
    const s = session('member');
    const { result } = renderHook(useMembership, s);
    expect(result.current).toEqual(membership('member'));
    s.state.authenticated = false;
    s.emit(PassflowEvent.SignOut);
    expect(result.current).toBeUndefined();
  });

  it('retains the result when a refresh carries the same raw claim', () => {
    const s = session('one');
    const { result } = renderHook(useMembership, s);
    const before = result.current;
    s.state.value = { ...before! };
    s.emit(PassflowEvent.Refresh);
    expect(result.current).toBe(before);
  });

  it('publishes a successful join only to consumers of the joining instance', async () => {
    const a = session('a');
    const b = session('b');
    const join = renderHook(useJoinInvite, a);
    const first = renderHook(useMembership, a);
    const other = renderHook(useMembership, b);
    // B has not emitted an event. A global join notification would incorrectly publish this value.
    b.state.value = membership('unannounced');
    await act(async () => {
      await join.result.current.fetch('valid');
    });
    expect(first.result.current).toEqual(membership('joined'));
    expect(other.result.current).toEqual(membership('b'));
  });

  it('does not publish a membership change when the join fails', async () => {
    const s = session('original');
    const join = renderHook(useJoinInvite, s);
    const { result } = renderHook(useMembership, s);
    s.state.value = membership('unannounced');
    await act(async () => {
      expect(await join.result.current.fetch('invalid')).toBeNull();
    });
    expect(result.current).toEqual(membership('original'));
  });

  it.each([true, false])('never returns the old instance after replacement (signed in: %s)', (authenticated) => {
    const a = session('a');
    const b = session('b', authenticated);
    const seen: Array<UserMembership | undefined> = [];
    const Probe = () => {
      seen.push(useMembership());
      return null;
    };
    const tree = (s: typeof a) => (
      <PassflowContext.Provider value={s.context}>
        <Probe />
      </PassflowContext.Provider>
    );
    const view = render(tree(a));
    expect(seen.at(-1)).toEqual(membership('a'));
    seen.length = 0;
    view.rerender(tree(b));
    expect(seen.length).toBeGreaterThan(0);
    for (const value of seen) expect(value).toEqual(authenticated ? membership('b') : undefined);
  });
});
