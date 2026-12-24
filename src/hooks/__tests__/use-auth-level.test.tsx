import { type ParsedTokens, PassflowEvent, type PassflowSubscriber, TokenDeliveryMode } from '@passflow/core';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '@/context/passflow-context';
import { readAuthLevel, useAuthLevel } from '../use-auth-level';

const token = (claims: { acr?: string }) => ({ aud: [], exp: 0, iat: 0, iss: '', jti: '', sub: '', type: '', ...claims });

const tokens = (acr?: string): ParsedTokens => ({
  access_token: token(acr === undefined ? {} : { acr }),
  id_token: token({ acr: '3' }),
});

// Core updates the parsed tokens before notifying subscribers.
const createSession = (initial?: ParsedTokens, initiallyAuthenticated = initial?.access_token !== undefined) => {
  let parsed = initial;
  let authenticated = initiallyAuthenticated;
  const subscribers = new Map<PassflowSubscriber, PassflowEvent[] | undefined>();
  const emit = (event: PassflowEvent) => {
    for (const [subscriber, events] of subscribers) {
      if (!events || events.includes(event)) subscriber.onAuthChange(event, undefined as never);
    }
  };
  const passflow = {
    isAuthenticated: () => authenticated,
    getParsedTokens: () => parsed,
    subscribe: (subscriber: PassflowSubscriber, events?: PassflowEvent[]) => subscribers.set(subscriber, events),
    unsubscribe: (subscriber: PassflowSubscriber) => subscribers.delete(subscriber),
  };
  return {
    passflow,
    change: (next: ParsedTokens | undefined, event: PassflowEvent) => {
      parsed = next;
      authenticated = parsed?.access_token !== undefined;
      emit(event);
    },
  };
};

const Level = () => {
  const { value, name } = useAuthLevel();
  return <output>{`${value}: ${name}`}</output>;
};

const renderLevel = (session: ReturnType<typeof createSession>) => {
  const context = {
    state: initialState,
    dispatch: () => undefined,
    passflow: session.passflow,
  } as unknown as PassflowContextType;
  render(
    <PassflowContext.Provider value={context}>
      <Level />
    </PassflowContext.Provider>,
  );
};

const cases = [
  ['signed out', () => createSession(), 0, 'None'],
  ['signed out with tokens', () => createSession(tokens('3'), false), 0, 'None'],
  ['authenticated without parsed tokens', () => createSession(undefined, true), 0, 'None'],
  ['only an ID token', () => createSession({ id_token: token({ acr: '3' }) }, true), 0, 'None'],
  ['no access-token claim', () => createSession(tokens()), 0, 'None'],
  ['claim "0"', () => createSession(tokens('0')), 0, 'None'],
  ['claim "1"', () => createSession(tokens('1')), 1, 'Single-factor'],
  ['claim "2"', () => createSession(tokens('2')), 2, 'Multi-factor'],
  ['claim "3"', () => createSession(tokens('3')), 3, 'Hardware-bound'],
  ['claim "4"', () => createSession(tokens('4')), 3, 'Hardware-bound'],
] as const;

for (const [scenario, session, value, name] of cases) {
  // TEST-3: REQ-6
  it(`readAuthLevel: ${scenario} returns ${name}`, () => {
    expect(readAuthLevel(session().passflow)).toMatchObject({ value, name });
  });

  // TEST-4: REQ-7
  it(`useAuthLevel: ${scenario} starts at ${name}`, () => {
    renderLevel(session());
    expect(screen.getByRole('status').textContent).toBe(`${value}: ${name}`);
  });
}

describe('in a cookie app, which has no access token in the page', () => {
  const cookieSession = (acr: string, authenticated = true) => {
    const session = createSession({ id_token: token({ acr }) }, authenticated);
    return { ...session, passflow: { ...session.passflow, getDeliveryMode: () => TokenDeliveryMode.Cookie } };
  };

  it('reads the level from the ID token', () => {
    const session = cookieSession('2');
    expect(readAuthLevel(session.passflow)).toMatchObject({ value: 2, name: 'Multi-factor' });
    renderLevel(session);
    expect(screen.getByRole('status').textContent).toBe('2: Multi-factor');
  });

  it('is None when no one is signed in', () => {
    expect(readAuthLevel(cookieSession('2', false).passflow)).toMatchObject({ value: 0, name: 'None' });
  });
});

it('the level of a JSON app does not come from its ID token', () => {
  const { passflow } = createSession({ id_token: token({ acr: '3' }) }, true);
  expect(readAuthLevel({ ...passflow, getDeliveryMode: () => TokenDeliveryMode.JsonBody })).toMatchObject({ value: 0 });
});

// TEST-5: REQ-8
describe('useAuthLevel on a mounted consumer', () => {
  for (const event of [PassflowEvent.SignIn, PassflowEvent.Register, PassflowEvent.SessionRestored]) {
    it(`shows Multi-factor after ${event} from a signed-out session`, () => {
      const session = createSession();
      renderLevel(session);
      expect(screen.getByRole('status').textContent).toBe('0: None');

      act(() => session.change(tokens('2'), event));
      expect(screen.getByRole('status').textContent).toBe('2: Multi-factor');
    });
  }

  it('shows the stronger access-token claim after a step-up Refresh', () => {
    const session = createSession(tokens('1'));
    renderLevel(session);
    expect(screen.getByRole('status').textContent).toBe('1: Single-factor');

    act(() => session.change(tokens('3'), PassflowEvent.Refresh));
    expect(screen.getByRole('status').textContent).toBe('3: Hardware-bound');
  });

  for (const event of [PassflowEvent.SignOut, PassflowEvent.SessionExpired]) {
    it(`returns to None after ${event}`, () => {
      const session = createSession(tokens('3'));
      renderLevel(session);
      expect(screen.getByRole('status').textContent).toBe('3: Hardware-bound');

      act(() => session.change(undefined, event));
      expect(screen.getByRole('status').textContent).toBe('0: None');
    });
  }
});
