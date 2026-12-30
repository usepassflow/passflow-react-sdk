import { PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { act, cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoginCredentialsState, LoginScreenProps } from '@/components/ui';
import { SignInForm } from '../signin';
import { SignUpForm } from '../signup';

const hooks = vi.hoisted(() => ({
  sso: vi.fn(),
  google: vi.fn(),
  navigate: vi.fn(),
  finish: vi.fn(),
  core: {
    signIn: vi.fn(),
    signUp: vi.fn(),
    passwordlessSignIn: vi.fn(),
    ssoCompanyLogin: vi.fn(),
    isAuthenticated: () => false,
    isTwoFactorVerificationRequired: () => false,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  },
}));

const internal = (challenge: string) => ({ type: 'internal', strategy: { identity: 'email', challenge, transport: 'email' } });
const sso = { enabled: true, only: false, connections: [{ id: 'conn-listed', name: 'Okta' }] };
const loaded = { auth_strategies: [internal('password'), internal('otp')], sso };
let appSettings: object | null;
let screenProps: LoginScreenProps | undefined;

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  LoginScreen: (props: LoginScreenProps) => {
    screenProps = props;
    return null;
  },
}));
// The provider imports the forms, so the real one would load them with the real hooks.
vi.mock('@/components/provider/passflow-provider', () => ({
  hasFollowedOIDCRedirect: () => false,
  readParentChallengeIdFromURL: () => undefined,
}));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => hooks.core }));
vi.mock('@/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks')>()),
  usePassflow: () => hooks.core,
  useNavigation: () => ({ navigate: hooks.navigate }),
  useSignInEnding: () => ({ ending: 'none', retry: vi.fn(), finishSignIn: hooks.finish }),
  useGoogleNative: () => ({
    available: true,
    autoAvailable: true,
    pending: false,
    isPending: () => false,
    cancelAuto: vi.fn(),
    signIn: hooks.google,
    autoSignIn: hooks.google,
  }),
  useProvider: () => ({ federatedWithRedirect: vi.fn(), ssoWithRedirect: hooks.sso }),
  useAppSettings: () => ({ appSettings, scopes: ['openid'], createTenantForNewUser: false, passwordPolicy: null }),
  useAntiBot: () => undefined,
}));

const email = 'ada@corp.example';
const possible = { company_login: 'possible', connection_id: 'conn-1' };
const required = { company_login: 'required', connection_id: 'conn-1' };
const offerText = 'You can log in through your company.';
const offerBeforeCodeText = `${offerText} To get a code or a link instead, press that button again.`;
const refusalText = 'To use this email address, log in through your company.';
const wrongPassword = { id: 'error.api.credentials', message: 'Server text', status: 401 };
const refusal = { id: 'error.company.login_required', message: 'Server text', status: 403, connection_id: 'conn-1' };
/** The sign-in request takes only one connection. An older server does not name it. */
const requestRefusal = { ...refusal, id: 'error.auth.flow.connection.required' };
const hint = (loginHint?: string) => expect.objectContaining({ loginHint });

const state = (): LoginCredentialsState => {
  if (screenProps?.state.kind !== 'credentials') throw new Error('Expected the credentials screen');
  return screenProps.state;
};
const values = (password = 'sample-password', emailOrUsername = email) =>
  ({ method: 'email_or_username', emailOrUsername, phone: '', password }) as const;
const press = (action: () => void) => act(async () => action());
/** The start core could not make. */
const failStart = (
  originalError: object = { id: 'error.sso.unavailable', message: 'The connection is off.' },
  operation = 'sso.redirect',
) =>
  act(async () => {
    for (const [subscriber] of hooks.core.subscribe.mock.calls as [PassflowSubscriber][]) {
      subscriber.onAuthChange?.(PassflowEvent.Error, { operation, originalError } as never);
    }
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  appSettings = loaded;
  screenProps = undefined;
  hooks.google.mockResolvedValue({ status: 'none' });
  hooks.core.ssoCompanyLogin.mockResolvedValue({ company_login: 'none' });
  hooks.core.signIn.mockResolvedValue({ access_token: 'token' });
  hooks.core.passwordlessSignIn.mockResolvedValue({ challenge_id: 'row-1' });
  window.history.replaceState(null, '', '/signin');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('a sign-in with a password', () => {
  it('asks nothing when the password is correct', async () => {
    render(<SignInForm />);
    await press(() => state().onPassword?.(values()));
    expect(hooks.finish).toHaveBeenCalledTimes(1);
    expect(hooks.core.ssoCompanyLogin).not.toHaveBeenCalled();
  });

  it('offers the company login under the error of every refused password, with one question', async () => {
    hooks.core.signIn.mockRejectedValue(wrongPassword);
    hooks.core.ssoCompanyLogin.mockResolvedValue(possible);
    render(<SignInForm />);
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await press(() => state().onPassword?.(values()));
      expect(hooks.core.signIn).toHaveBeenCalledTimes(attempt);
      expect(state().error?.scope).toBe('credentials');
      expect(state().companyLogin).toMatchObject({ connectionId: 'conn-1', note: offerText });
      expect(state().busy).toBe(false);
    }
    expect(hooks.core.ssoCompanyLogin).toHaveBeenCalledTimes(1);

    await press(() => state().companyLogin?.onStart('conn-1'));
    expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(email));
    expect(state().pendingConnectionId).toBe('conn-1');
    expect(state().companyLogin).toBeDefined();
  });

  it('shows the message of a start that failed with no button, and offers it again after a new submit', async () => {
    hooks.core.signIn.mockRejectedValue(wrongPassword);
    hooks.core.ssoCompanyLogin.mockResolvedValue(possible);
    render(<SignInForm />);
    await press(() => state().onPassword?.(values()));
    await press(() => state().companyLogin?.onStart('conn-1'));
    await failStart();
    expect(state().error?.message).toBe('The connection is off.');
    expect(state().companyLogin).toBeUndefined();
    expect(state().pendingConnectionId).toBeUndefined();

    await press(() => state().onPassword?.(values()));
    expect(state().companyLogin?.connectionId).toBe('conn-1');
  });

  it('takes the offer away when the address is edited', async () => {
    hooks.core.signIn.mockRejectedValue(wrongPassword);
    hooks.core.ssoCompanyLogin.mockResolvedValue(possible);
    render(<SignInForm />);
    await press(() => state().onPassword?.(values()));
    await press(() => state().onReset?.());
    expect(state().companyLogin).toBeUndefined();
    expect(state().error).toBeNull();
  });

  it('opens the connection a refusal names, with no question and no second password', async () => {
    hooks.core.signIn.mockRejectedValue(refusal);
    render(<SignInForm />);
    await press(() => state().onPassword?.(values()));
    expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(email));
    expect(state()).toMatchObject({ busy: true, error: null });
    expect(state().companyLogin).toBeUndefined();

    await failStart();
    expect(state()).toMatchObject({ busy: false, error: { message: 'The connection is off.' } });

    await press(() => state().onPassword?.(values()));
    expect(hooks.sso).toHaveBeenCalledTimes(2);
    expect(hooks.core.signIn).toHaveBeenCalledTimes(1);
    expect(hooks.core.ssoCompanyLogin).not.toHaveBeenCalled();
  });

  it('shows the text alone when the refusal names no connection', async () => {
    hooks.core.signIn.mockRejectedValue({ ...refusal, connection_id: undefined });
    render(<SignInForm />);
    await press(() => state().onPassword?.(values()));
    expect(state().error?.message).toBe(refusalText);
    expect(state().companyLogin).toBeUndefined();
    expect(hooks.sso).not.toHaveBeenCalled();
  });
});

describe('a sign-in with an email and no password', () => {
  it('offers a possible login and sends no password', async () => {
    hooks.core.ssoCompanyLogin.mockResolvedValue(possible);
    render(<SignInForm />);
    await press(() => state().onEmail?.(values('')));
    expect(state().companyLogin).toMatchObject({ connectionId: 'conn-1', note: offerText });
    expect(hooks.core.signIn).not.toHaveBeenCalled();
  });

  it.each([
    ['the answer is "none"', () => hooks.core.ssoCompanyLogin.mockResolvedValue({ company_login: 'none' })],
    ['the call fails', () => hooks.core.ssoCompanyLogin.mockRejectedValue(new Error('offline'))],
  ])('says nothing about companies when %s', async (_, answer) => {
    answer();
    render(<SignInForm />);
    await press(() => state().onEmail?.(values('')));
    expect(state().companyLogin).toBeUndefined();
    expect(state()).toMatchObject({ busy: false, error: null });
  });

  it('is not there without SSO', () => {
    appSettings = { ...loaded, sso: undefined };
    render(<SignInForm />);
    expect(state().onEmail).toBeUndefined();
  });
});

describe.each([
  ['sign-in', SignInForm],
  ['sign-up', SignUpForm],
])('a code on the %s form', (_, Form) => {
  it('waits for a second press when a company login is possible', async () => {
    hooks.core.ssoCompanyLogin.mockResolvedValue(possible);
    render(<Form />);
    await press(() => state().onPasswordless?.(values('')));
    expect(state().companyLogin).toMatchObject({ connectionId: 'conn-1', note: offerBeforeCodeText });
    expect(hooks.core.passwordlessSignIn).not.toHaveBeenCalled();

    await press(() => state().onPasswordless?.(values('')));
    expect(hooks.core.passwordlessSignIn).toHaveBeenCalledTimes(1);
    expect(hooks.core.ssoCompanyLogin).toHaveBeenCalledTimes(1);
    expect(hooks.navigate).toHaveBeenCalledTimes(1);
  });

  it('shows the offer in place of the error of an earlier try', async () => {
    hooks.core.signIn.mockRejectedValue(wrongPassword);
    hooks.core.signUp.mockRejectedValue(wrongPassword);
    render(<Form />);
    await press(() => state().onPassword?.(values()));
    expect(state().error).toBeTruthy();

    hooks.core.ssoCompanyLogin.mockResolvedValue(possible);
    await press(() => state().onPasswordless?.(values('', 'bob@corp.example')));
    expect(state().error).toBeNull();
    expect(state().companyLogin?.note).toBe(offerBeforeCodeText);
  });

  it('opens a required login in place of the code', async () => {
    hooks.core.ssoCompanyLogin.mockResolvedValue(required);
    render(<Form />);
    await press(() => state().onPasswordless?.(values('')));
    expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(email));
    expect(state().busy).toBe(true);
    expect(state().companyLogin).toBeUndefined();
    expect(hooks.core.passwordlessSignIn).not.toHaveBeenCalled();
  });

  it('sends the code at once when the call fails', async () => {
    hooks.core.ssoCompanyLogin.mockRejectedValue(new Error('offline'));
    render(<Form />);
    await press(() => state().onPasswordless?.(values('')));
    expect(hooks.core.passwordlessSignIn).toHaveBeenCalledTimes(1);
  });

  it('sends nothing to an address the server refuses', async () => {
    hooks.core.ssoCompanyLogin.mockRejectedValue({ id: 'error.api.request.body.email.invalid', status: 400 });
    render(<Form />);
    await press(() => state().onPasswordless?.(values('')));
    expect(state().error).toEqual({ message: 'Invalid email', scope: 'identity' });
    expect(hooks.core.passwordlessSignIn).not.toHaveBeenCalled();
  });

  it('shows the text and the button when Google is refused, and starts nothing', async () => {
    render(<Form />);
    const error = { message: refusalText, scope: 'form', connectionId: 'conn-1' };
    hooks.google.mockResolvedValue({ status: 'failed', error });
    await press(() => state().onProvider?.('google' as never));
    expect(state().error?.message).toBe(refusalText);
    expect(state().companyLogin?.connectionId).toBe('conn-1');
    expect(hooks.sso).not.toHaveBeenCalled();
  });
});

it('shows the text and the button after a refused sign-up, and starts nothing by itself', async () => {
  hooks.core.signUp.mockRejectedValue(refusal);
  render(<SignUpForm />);
  await press(() => state().onPassword?.(values()));
  expect(state().error?.message).toBe(refusalText);
  expect(state().companyLogin?.connectionId).toBe('conn-1');
  expect(hooks.sso).not.toHaveBeenCalled();
  expect(hooks.core.ssoCompanyLogin).not.toHaveBeenCalled();

  await press(() => state().companyLogin?.onStart('conn-1'));
  expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(email));
  await failStart();
  expect(state().error?.message).toBe('The connection is off.');
  expect(state().companyLogin).toBeUndefined();
});

describe.each([
  ['sign-in', SignInForm],
  ['sign-up', SignUpForm],
])('a request that takes only one connection, on the %s form', (_, Form) => {
  const codeRefused = async (error: object) => {
    hooks.core.passwordlessSignIn.mockRejectedValue(error);
    render(<Form />);
    await press(() => state().onPasswordless?.(values('')));
    expect(state().error?.message).toBe('Server text');
    expect(hooks.sso).not.toHaveBeenCalled();
  };

  it('offers the connection the refusal names', async () => {
    await codeRefused(requestRefusal);
    await press(() => state().companyLogin?.onStart('conn-1'));
    expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(email));
  });

  it('shows the text alone when the refusal names none', async () => {
    await codeRefused({ ...requestRefusal, connection_id: undefined });
    expect(state().companyLogin).toBeUndefined();
  });

  it('offers no connection with SSO off', async () => {
    appSettings = { ...loaded, sso: undefined };
    await codeRefused(requestRefusal);
    expect(state().companyLogin).toBeUndefined();
  });

  it.each(['sso.redirect', 'federated.redirect'])(
    'offers it after a refused start of another button (%s)',
    async (operation) => {
      render(<Form />);
      await press(() => state().onProvider?.('facebook' as never));
      await failStart(requestRefusal, operation);
      expect(state().error?.message).toBe('Server text');
      expect(state().companyLogin?.connectionId).toBe('conn-1');
      await press(() => state().companyLogin?.onStart('conn-1'));
      expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(undefined));
    },
  );
});

it('opens the connection a request takes after a password', async () => {
  hooks.core.signIn.mockRejectedValue(requestRefusal);
  render(<SignInForm />);
  await press(() => state().onPassword?.(values()));
  expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(email));
});

describe('a sign-in form opened with the refusal in its address', () => {
  const refused = 'error=error.company.login_required&message=Server+text';

  it.each([true, false])(
    'shows the text and the button and starts nothing, also beside connection= (late settings: %s)',
    async (late) => {
      if (late) appSettings = null;
      window.history.replaceState(null, '', `/signin?appid=app-1&${refused}&connection_id=conn-1&connection=conn-9&iss=x`);
      const form = (
        <StrictMode>
          <SignInForm />
        </StrictMode>
      );
      const view = render(form);
      await act(async () => undefined);
      appSettings = loaded;
      view.rerender(
        <StrictMode>
          <SignInForm redirectUrl='/home' />
        </StrictMode>,
      );
      await act(async () => undefined);

      expect(window.location.search).toBe('?appid=app-1');
      expect(state().error?.message).toBe(refusalText);
      expect(state().companyLogin?.connectionId).toBe('conn-1');
      expect(hooks.sso).not.toHaveBeenCalled();
      // The browser's Google prompt would offer the refused account again.
      expect(hooks.google).not.toHaveBeenCalled();

      await press(() => state().companyLogin?.onStart('conn-1'));
      expect(hooks.sso).toHaveBeenCalledExactlyOnceWith('conn-1', hint(undefined));
    },
  );

  it('shows the text alone without a connection', async () => {
    window.history.replaceState(null, '', `/signin?${refused}`);
    render(<SignInForm />);
    await act(async () => undefined);
    expect(state().error?.message).toBe(refusalText);
    expect(state().companyLogin).toBeUndefined();
  });
});
