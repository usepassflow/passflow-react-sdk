import { type ParsedTokens, PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { MouseEvent, ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/context/auth-context';
import { NavigationContext, type NavigationContextType } from '@/context/navigation-context';
import { initialState, PassflowContext, type PassflowContextType } from '@/context/passflow-context';
import { setupErrorMessage, signOutFailedMessage } from '@/utils/auth-error';
import { LoginButton } from '..';

const token = (claims: { sub: string; email?: string }) => ({
  aud: [],
  exp: 0,
  iat: 0,
  iss: '',
  jti: '',
  type: '',
  ...claims,
});

const signedInTokens: ParsedTokens = {
  access_token: token({ sub: 'user-1' }),
  id_token: token({ sub: 'user-1', email: 'jane@example.com' }),
};

// Follows core's contract: the session changes, then the event fires. A hosted logOut()
// may never settle (the page leaves), so the test can hold it open.
const createSession = (signedIn: boolean) => {
  let parsed: ParsedTokens | undefined = signedIn ? signedInTokens : undefined;
  let releaseLogOut: (() => void) | undefined;
  const subscribers = new Map<PassflowSubscriber, PassflowEvent[] | undefined>();
  const emit = (event: PassflowEvent) => {
    for (const [subscriber, events] of subscribers) {
      if (!events || events.includes(event)) subscriber.onAuthChange(event, undefined as never);
    }
  };
  const passflow = {
    isAuthenticated: () => parsed !== undefined,
    getParsedTokens: () => parsed,
    subscribe: (subscriber: PassflowSubscriber, events?: PassflowEvent[]) => subscribers.set(subscriber, events),
    unsubscribe: (subscriber: PassflowSubscriber) => subscribers.delete(subscriber),
    authRedirect: vi.fn(async () => undefined),
    logOut: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseLogOut = () => {
            parsed = undefined;
            emit(PassflowEvent.SignOut);
            resolve();
          };
        }),
    ),
  };
  return {
    passflow,
    signIn: () => {
      parsed = signedInTokens;
      emit(PassflowEvent.SignIn);
    },
    finishLogOut: () => releaseLogOut?.(),
  };
};

type Session = ReturnType<typeof createSession>;

const renderWith = (session: Session, ui: ReactElement) => {
  const context = {
    state: initialState,
    dispatch: () => undefined,
    passflow: session.passflow,
  } as unknown as PassflowContextType;
  return render(
    <PassflowContext.Provider value={context}>
      <AuthProvider>{ui}</AuthProvider>
    </PassflowContext.Provider>,
  );
};

const click = async (name: string) => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name })));
};

describe('LoginButton in an app that lists its own sign-in screen', () => {
  const renderInApp = (session: Session, ui: ReactElement) => {
    const goToSignIn = vi.fn();
    const navigation = { gate: { goToSignIn } } as unknown as NavigationContextType;
    renderWith(session, <NavigationContext.Provider value={navigation}>{ui}</NavigationContext.Provider>);
    return goToSignIn;
  };

  it('signed out, a click opens that screen', async () => {
    const session = createSession(false);
    const goToSignIn = renderInApp(session, <LoginButton />);
    await click('Sign in');
    expect(goToSignIn).toHaveBeenCalledTimes(1);
    expect(session.passflow.authRedirect).not.toHaveBeenCalled();
  });

  it('options of the hosted request still start the hosted sign-in', async () => {
    const session = createSession(false);
    const goToSignIn = renderInApp(session, <LoginButton authRedirectOptions={{ prompt: 'create' }} />);
    await click('Sign in');
    expect(goToSignIn).not.toHaveBeenCalled();
    expect(session.passflow.authRedirect).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'create' }));
  });

  it('signed in, a click signs out', async () => {
    const session = createSession(true);
    const goToSignIn = renderInApp(session, <LoginButton />);
    await click('jane@example.com');
    expect(goToSignIn).not.toHaveBeenCalled();
    expect(session.passflow.logOut).toHaveBeenCalledTimes(1);
  });
});

describe('LoginButton', () => {
  it('signed out, a click starts the hosted sign-in with the given options', async () => {
    const session = createSession(false);
    renderWith(session, <LoginButton authRedirectOptions={{ redirectUrl: 'https://app.example.com/callback' }} />);

    await click('Sign in');

    expect(session.passflow.authRedirect).toHaveBeenCalledWith({ redirectUrl: 'https://app.example.com/callback' });
    expect(session.passflow.logOut).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('passflow_return_to')).toBeNull();
  });

  describe('on a deep page with no redirect URL given', () => {
    afterEach(() => {
      sessionStorage.clear();
      window.history.replaceState({}, '', '/');
    });

    it('asks to come back to the app root and remembers the page it started on', async () => {
      window.history.replaceState({}, '', '/account/settings?tab=2#x');
      const session = createSession(false);
      renderWith(session, <LoginButton />);

      await click('Sign in');

      expect(session.passflow.authRedirect).toHaveBeenCalledWith({ redirectUrl: `${window.location.origin}/` });
      expect(sessionStorage.getItem('passflow_return_to')).toBe('/account/settings?tab=2#x');
    });
  });

  it('takes its own sign-in label', () => {
    renderWith(createSession(false), <LoginButton signInLabel='Log in' />);
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument();
  });

  it('signed in, shows the email and a click signs out with the redirect option', async () => {
    const session = createSession(true);
    renderWith(session, <LoginButton postLogoutRedirectUri='https://app.example.com/bye' />);

    await click('jane@example.com');

    expect(session.passflow.logOut).toHaveBeenCalledWith({
      postLogoutRedirectUri: 'https://app.example.com/bye',
      followSamlLogout: true,
    });
    expect(session.passflow.authRedirect).not.toHaveBeenCalled();
  });

  it("signed in with no redirect option, a click signs out and follows the identity provider's sign-out", async () => {
    const session = createSession(true);
    renderWith(session, <LoginButton />);

    await click('jane@example.com');

    expect(session.passflow.logOut).toHaveBeenCalledWith({ followSamlLogout: true });
  });

  it('with followSamlLogout={false}, a click signs out of the app only, not at the identity provider', async () => {
    const session = createSession(true);
    renderWith(session, <LoginButton followSamlLogout={false} />);

    await click('jane@example.com');

    expect(session.passflow.logOut).toHaveBeenCalledWith({ followSamlLogout: false });
  });

  it('signed in, the label comes from signedInLabel', () => {
    renderWith(createSession(true), <LoginButton signedInLabel={(user) => `Sign out ${user.email}`} />);
    expect(screen.getByRole('button', { name: 'Sign out jane@example.com' })).toBeInTheDocument();
  });

  it('is disabled and busy while the sign-out is in flight', async () => {
    const session = createSession(true);
    renderWith(session, <LoginButton />);

    await click('jane@example.com');
    const button = screen.getByRole('button', { name: 'jane@example.com' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await act(async () => session.finishLogOut());
    const after = screen.getByRole('button', { name: 'Sign in' });
    expect(after).toBeEnabled();
    expect(after).not.toHaveAttribute('aria-busy');
  });

  it('switches its label after a sign-in and after a sign-out', async () => {
    const session = createSession(false);
    renderWith(session, <LoginButton />);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();

    act(() => session.signIn());
    expect(screen.getByRole('button', { name: 'jane@example.com' })).toBeInTheDocument();

    await click('jane@example.com');
    await act(async () => session.finishLogOut());
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('makes a wrapped child the button, keeping its props and content, and runs its onClick first', async () => {
    const session = createSession(false);
    const calls: string[] = [];
    session.passflow.authRedirect.mockImplementation(async () => {
      calls.push('authRedirect');
    });
    renderWith(
      session,
      <LoginButton>
        <button type='button' className='app-button' data-variant='ghost' onClick={() => calls.push('child')}>
          Continue
        </button>
      </LoginButton>,
    );

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toHaveClass('app-button');
    expect(button).toHaveAttribute('data-variant', 'ghost');

    await click('Continue');
    expect(calls).toEqual(['child', 'authRedirect']);
  });

  it("skips the sign-in when the child's onClick calls preventDefault", async () => {
    const session = createSession(false);
    renderWith(
      session,
      <LoginButton>
        <button type='button' onClick={(event: MouseEvent) => event.preventDefault()}>
          Continue
        </button>
      </LoginButton>,
    );

    await click('Continue');
    expect(session.passflow.authRedirect).not.toHaveBeenCalled();
  });

  it("skips the sign-out when the child's onClick calls preventDefault", async () => {
    const session = createSession(true);
    renderWith(
      session,
      <LoginButton>
        <button type='button' onClick={(event: MouseEvent) => event.preventDefault()}>
          Account
        </button>
      </LoginButton>,
    );

    await click('Account');
    expect(session.passflow.logOut).not.toHaveBeenCalled();
  });

  it('gives a function child the state and label, and handles the click of what it returns', async () => {
    const session = createSession(false);
    renderWith(
      session,
      <LoginButton>
        {({ isSignedIn, label, user }) => (
          <button type='button' data-signed-in={String(isSignedIn)} data-user={user.id ?? 'none'}>
            {label}
          </button>
        )}
      </LoginButton>,
    );

    const signedOut = screen.getByRole('button', { name: 'Sign in' });
    expect(signedOut).toHaveAttribute('data-signed-in', 'false');
    expect(signedOut).toHaveAttribute('data-user', 'none');
    await click('Sign in');
    expect(session.passflow.authRedirect).toHaveBeenCalledTimes(1);

    act(() => session.signIn());
    const signedIn = screen.getByRole('button', { name: 'jane@example.com' });
    expect(signedIn).toHaveAttribute('data-signed-in', 'true');
    expect(signedIn).toHaveAttribute('data-user', 'user-1');
    await click('jane@example.com');
    expect(session.passflow.logOut).toHaveBeenCalledTimes(1);
  });
});

/** A component from a UI library that calls `onClick()` with no event. */
const NoEventButton = ({ onClick, children }: { onClick?: () => void; children: string }) => (
  <button type='button' onClick={() => onClick?.()}>
    {children}
  </button>
);

describe('LoginButton with a child that calls onClick() with no event', () => {
  it('signs in when signed out', async () => {
    const session = createSession(false);
    renderWith(
      session,
      <LoginButton>
        <NoEventButton>Continue</NoEventButton>
      </LoginButton>,
    );

    await click('Continue');
    expect(session.passflow.authRedirect).toHaveBeenCalledTimes(1);
  });

  it('signs out when signed in', async () => {
    const session = createSession(true);
    renderWith(
      session,
      <LoginButton>
        <NoEventButton>Account</NoEventButton>
      </LoginButton>,
    );

    await click('Account');
    expect(session.passflow.logOut).toHaveBeenCalledTimes(1);
  });

  it("still runs the child's own onClick first", async () => {
    const session = createSession(false);
    const calls: string[] = [];
    session.passflow.authRedirect.mockImplementation(async () => {
      calls.push('authRedirect');
    });
    renderWith(
      session,
      <LoginButton>
        <NoEventButton onClick={() => calls.push('own')}>Continue</NoEventButton>
      </LoginButton>,
    );

    await click('Continue');
    expect(calls).toEqual(['own', 'authRedirect']);
  });
});

/** Records the props a wrapped component receives. */
const seenProps: Record<string, unknown>[] = [];
const Spy = (props: Record<string, unknown>) => {
  seenProps.push(props);
  return <button type='button'>Continue</button>;
};

describe('LoginButton busy state for children', () => {
  it('gives a function child busy: true during the sign-out and false after', async () => {
    const session = createSession(true);
    renderWith(
      session,
      <LoginButton>
        {({ busy, label }) => (
          <button type='button' data-busy={String(busy)}>
            {label}
          </button>
        )}
      </LoginButton>,
    );

    expect(screen.getByRole('button', { name: 'jane@example.com' })).toHaveAttribute('data-busy', 'false');
    await click('jane@example.com');
    expect(screen.getByRole('button', { name: 'jane@example.com' })).toHaveAttribute('data-busy', 'true');

    await act(async () => session.finishLogOut());
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAttribute('data-busy', 'false');
  });

  it('makes a wrapped child disabled and aria-busy during the sign-out, keeping its own props', async () => {
    const session = createSession(true);
    renderWith(
      session,
      <LoginButton>
        <button type='button' className='app-button' data-variant='ghost'>
          Account
        </button>
      </LoginButton>,
    );

    const idle = screen.getByRole('button', { name: 'Account' });
    expect(idle).toBeEnabled();
    expect(idle).not.toHaveAttribute('aria-busy');
    expect(idle).not.toHaveAttribute('disabled');

    await click('Account');
    const busy = screen.getByRole('button', { name: 'Account' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(busy).toHaveClass('app-button');
    expect(busy).toHaveAttribute('data-variant', 'ghost');

    await act(async () => session.finishLogOut());
    const after = screen.getByRole('button', { name: 'Account' });
    expect(after).toBeEnabled();
    expect(after).not.toHaveAttribute('aria-busy');
    expect(after).toHaveClass('app-button');
    expect(after).toHaveAttribute('data-variant', 'ghost');
  });

  it("leaves a wrapped child's own disabled and aria-busy as they are when idle", () => {
    renderWith(
      createSession(false),
      <LoginButton>
        <button type='button' disabled aria-busy='true'>
          Continue
        </button>
      </LoginButton>,
    );

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('passes no disabled or aria-busy prop to a wrapped component when idle', () => {
    seenProps.length = 0;
    renderWith(
      createSession(false),
      <LoginButton>
        <Spy />
      </LoginButton>,
    );

    const last = seenProps.at(-1) ?? {};
    expect('disabled' in last).toBe(false);
    expect('aria-busy' in last).toBe(false);
  });
});

describe('LoginButton with a refused action', () => {
  const setupError = (code: string) => Object.assign(new Error('Internal diagnostics'), { code });

  it.each(['COOKIE_DELIVERY_NOT_SUPPORTED', 'CONFIDENTIAL_CLIENT', 'SECURE_CONTEXT_REQUIRED', 'APP_ID_MISSING'])(
    'shows the setup text for a sign-in refused with %s, until the next click',
    async (code) => {
      const session = createSession(false);
      const { container } = renderWith(session, <LoginButton />);
      const before = container.innerHTML;
      session.passflow.authRedirect.mockRejectedValueOnce(setupError(code));

      await click('Sign in');
      expect(screen.getByRole('alert')).toHaveTextContent(setupErrorMessage);

      await click('Sign in');
      expect(container.innerHTML).toBe(before);
    },
  );

  it('shows nothing for any other failed sign-in start', async () => {
    const session = createSession(false);
    const { container } = renderWith(session, <LoginButton />);
    const before = container.innerHTML;
    session.passflow.authRedirect.mockRejectedValueOnce(new Error('Internal diagnostics'));

    await click('Sign in');
    expect(container.innerHTML).toBe(before);
  });

  it('gives a function child the error text, and none before', async () => {
    const session = createSession(true);
    const errors: (string | undefined)[] = [];
    session.passflow.logOut.mockRejectedValueOnce(new Error('Internal diagnostics'));
    renderWith(
      session,
      <LoginButton>
        {({ error, label }) => {
          errors.push(error);
          return <button type='button'>{label}</button>;
        }}
      </LoginButton>,
    );
    expect(errors.at(-1)).toBeUndefined();

    await click('jane@example.com');
    expect(errors.at(-1)).toBe(signOutFailedMessage);
    expect(screen.getByRole('alert')).toHaveTextContent(signOutFailedMessage);
  });

  it.each([
    ['a wrapped child', 'Account', true],
    ['its own button', 'jane@example.com', false],
  ])('keeps the same element when the error appears: %s', async (_name, name, wrapped) => {
    const session = createSession(true);
    session.passflow.logOut.mockRejectedValueOnce(new Error('Internal diagnostics'));
    renderWith(session, <LoginButton>{wrapped ? <button type='button'>{name}</button> : undefined}</LoginButton>);
    const button = screen.getByRole('button', { name });

    await click(name);
    expect(screen.getByRole('alert')).toHaveTextContent(signOutFailedMessage);
    expect(screen.getByRole('button', { name })).toBe(button);
    expect(button).toBeEnabled();
  });
});
