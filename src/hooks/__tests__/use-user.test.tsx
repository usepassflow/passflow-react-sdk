import { type ParsedTokens, PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '@/context/passflow-context';
import { useUser } from '../use-user';

type Claims = { sub?: string; email?: string; phone_number?: string };
const token = (claims: Claims) => ({ aud: [], exp: 0, iat: 0, iss: '', jti: '', sub: '', type: '', ...claims });

// Follows core's contract: the parsed tokens change, then the event fires.
const createSession = (initial?: ParsedTokens) => {
  let parsed = initial;
  const subscribers = new Map<PassflowSubscriber, PassflowEvent[] | undefined>();
  const emit = (event: PassflowEvent) => {
    for (const [subscriber, events] of subscribers) {
      if (!events || events.includes(event)) subscriber.onAuthChange(event, undefined as never);
    }
  };
  const passflow = {
    isAuthenticated: () => parsed?.access_token !== undefined,
    getParsedTokens: () => parsed,
    subscribe: (subscriber: PassflowSubscriber, events?: PassflowEvent[]) => subscribers.set(subscriber, events),
    unsubscribe: (subscriber: PassflowSubscriber) => subscribers.delete(subscriber),
  };
  return {
    passflow,
    change: (next: ParsedTokens | undefined, event: PassflowEvent) => {
      parsed = next;
      emit(event);
    },
  };
};

const User = () => {
  const user = useUser();
  return (
    <>
      <p data-testid='id'>{user.id ?? 'none'}</p>
      <p data-testid='email'>{user.email ?? 'none'}</p>
      <p data-testid='phone'>{user.phone ?? 'none'}</p>
    </>
  );
};

const renderUser = (session: ReturnType<typeof createSession>) => {
  const context = {
    state: initialState,
    dispatch: () => undefined,
    passflow: session.passflow,
  } as unknown as PassflowContextType;
  render(
    <PassflowContext.Provider value={context}>
      <User />
    </PassflowContext.Provider>,
  );
};

const shown = () => ({
  id: screen.getByTestId('id').textContent,
  email: screen.getByTestId('email').textContent,
  phone: screen.getByTestId('phone').textContent,
});

describe('useUser', () => {
  it('reads the email from the id token after the embedded flow', () => {
    renderUser(
      createSession({
        access_token: token({ sub: 'access-sub' }),
        id_token: token({ sub: 'user-1', email: 'embedded@example.com', phone_number: '+15550100' }),
      }),
    );
    expect(shown()).toEqual({ id: 'user-1', email: 'embedded@example.com', phone: '+15550100' });
  });

  it('shows the user once a session check that failed before succeeds', () => {
    const session = createSession();
    renderUser(session);
    expect(shown().id).toBe('none');
    act(() => session.change({ access_token: token({}), id_token: token({ sub: 'user-1' }) }, PassflowEvent.SessionRestored));
    expect(shown().id).toBe('user-1');
  });

  it('REQ-3 never takes profile claims from the access token', () => {
    renderUser(
      createSession({
        access_token: token({ sub: 'user-2', email: 'hosted@example.com', phone_number: '+15550100' }),
        id_token: token({ sub: 'user-2' }),
      }),
    );
    expect(shown()).toEqual({ id: 'user-2', email: 'none', phone: 'none' });
  });

  it('REQ-3 reads sub without an ID token', () => {
    renderUser(createSession({ access_token: token({ sub: 'access-only', email: 'ignored@example.com' }) }));
    expect(shown()).toEqual({ id: 'access-only', email: 'none', phone: 'none' });
  });

  it('REQ-3 ignores the legacy ID-token phone claim', () => {
    renderUser(createSession({ access_token: token({ sub: 'u' }), id_token: token({ phonenumber: '+15550100' } as never) }));
    expect(shown().phone).toBe('none');
  });

  it('prefers the id token when both carry an email', () => {
    renderUser(
      createSession({
        access_token: token({ sub: 'user-3', email: 'access@example.com' }),
        id_token: token({ sub: 'user-3', email: 'id@example.com' }),
      }),
    );
    expect(shown().email).toBe('id@example.com');
  });

  it('is empty when no one is signed in', () => {
    renderUser(createSession(undefined));
    expect(shown()).toEqual({ id: 'none', email: 'none', phone: 'none' });
  });

  it('re-renders on sign-in, a refresh with new claims, and sign-out', () => {
    const session = createSession(undefined);
    renderUser(session);

    act(() =>
      session.change(
        { access_token: token({ sub: 'u' }), id_token: token({ sub: 'u', email: 'first@example.com' }) },
        PassflowEvent.SignIn,
      ),
    );
    expect(shown().email).toBe('first@example.com');

    act(() =>
      session.change(
        { access_token: token({ sub: 'u' }), id_token: token({ sub: 'u', email: 'second@example.com' }) },
        PassflowEvent.Refresh,
      ),
    );
    expect(shown().email).toBe('second@example.com');

    act(() => session.change(undefined, PassflowEvent.SignOut));
    expect(shown()).toEqual({ id: 'none', email: 'none', phone: 'none' });
  });

  it.each([PassflowEvent.SessionExpired, PassflowEvent.TokenCacheExpired])('REQ-3 empties on %s', (event) => {
    const session = createSession({
      access_token: token({ sub: 'u' }),
      id_token: token({ sub: 'u', email: 'gone@example.com' }),
    });
    renderUser(session);
    act(() => session.change(undefined, event));
    expect(shown().email).toBe('none');
  });
});

it.each([true, false])('REQ-3 returns the new session on the first render after replacement (signed in: %s)', (signedIn) => {
  const a = createSession({ access_token: token({ sub: 'a' }) });
  const b = createSession(signedIn ? { access_token: token({ sub: 'b' }) } : undefined);
  const seen: Array<ReturnType<typeof useUser>> = [];
  const Probe = () => {
    seen.push(useUser());
    return null;
  };
  const tree = ({ passflow }: typeof a) => (
    <PassflowContext.Provider
      value={{ passflow, state: initialState, dispatch: () => undefined } as unknown as PassflowContextType}
    >
      <Probe />
    </PassflowContext.Provider>
  );
  const view = render(tree(a));
  expect(seen.at(-1)?.id).toBe('a');
  seen.length = 0;
  view.rerender(tree(b));
  expect(seen.length).toBeGreaterThan(0);
  for (const user of seen) expect(user).toEqual(signedIn ? { id: 'b' } : {});
});
