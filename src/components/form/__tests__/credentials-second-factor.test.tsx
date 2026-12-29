import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoginCredentialsState, LoginScreenProps } from '@/components/ui';

// The sign-in and sign-up forms render `LoginScreen`; these tests drive the
// callbacks it is handed, the way a submit would, and watch where they go.
let screenProps: LoginScreenProps | undefined;
let oidcRedirectFollowed = false;

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  LoginScreen: (props: LoginScreenProps) => {
    screenProps = props;
    return null;
  },
}));

vi.mock('@/components/provider/passflow-provider', () => ({
  hasFollowedOIDCRedirect: () => oidcRedirectFollowed,
  readParentChallengeIdFromURL: () => undefined,
}));

const navigate = vi.fn();
const passflow = { isTwoFactorVerificationRequired: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() };
const signIn = vi.fn();
const signUp = vi.fn();

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));

vi.mock('@/hooks', () => ({
  usePassflow: () => passflow,
  useNavigation: () => ({ navigate }),
  useSignInEnding: () => ({ ending: 'none', retry: vi.fn(), finishSignIn: async (target: string) => navigate({ to: target }) }),
  useGoogleNative: () => ({
    available: false,
    autoAvailable: false,
    pending: false,
    isPending: () => false,
    cancelAuto: vi.fn(),
    autoSignIn: vi.fn(),
    signIn: vi.fn(),
  }),
  useProvider: () => ({ federatedWithRedirect: vi.fn(), federatedWithPopup: vi.fn() }),
  useAppSettings: () => ({
    appSettings: {
      auth_strategies: [{ type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } }],
      defaults: { redirect: '/dashboard' },
    },
    scopes: ['openid'],
    createTenantForNewUser: false,
    passwordPolicy: null,
    currentStyles: null,
    isError: false,
    error: '',
    loginAppTheme: null,
  }),
  // REQ-13: these cases drive credential callbacks, without a human check or email-code completion.
  useAntiBot: () => undefined,
  usePasswordlessComplete: () => ({ fetch: vi.fn(), readError: () => '' }),
  useSignIn: () => ({
    fetch: signIn,
    isError: false,
    error: '',
    readError: () => null,
    reset: vi.fn(),
    isLoading: false,
    emailCode: { step: { kind: 'none' } },
  }),
  useSignUp: () => ({
    fetch: signUp,
    isError: false,
    error: '',
    readError: () => null,
    reset: vi.fn(),
    isLoading: false,
    emailCode: { step: { kind: 'none' } },
  }),
}));

import { SignInForm } from '../signin';
import { SignUpForm } from '../signup';

const credentials = () => {
  const state = screenProps?.state as LoginCredentialsState | undefined;
  if (state?.kind !== 'credentials') throw new Error('expected the credentials state');
  return state;
};

const values = { method: 'email_or_username' as const, emailOrUsername: 'user@example.com', phone: '', password: 'secret' };

type Path = { name: string; submit: () => void; fetch: typeof signIn };

const paths = (): Path[] => [
  { name: 'sign-in with a password', submit: () => credentials().onPassword(values), fetch: signIn },
  { name: 'sign-in with a passkey', submit: () => credentials().onPasskey?.(values), fetch: signIn },
  { name: 'sign-up with a password', submit: () => credentials().onPassword(values), fetch: signUp },
  { name: 'sign-up with a passkey', submit: () => credentials().onPasskey?.(values), fetch: signUp },
];

const renderFor = (path: Path) =>
  path.fetch === signIn
    ? render(<SignInForm redirectUrl='/dashboard' twoFactorVerifyPath='/web/two-factor-verify' />)
    : render(<SignUpForm redirectUrl='/dashboard' twoFactorVerifyPath='/web/two-factor-verify' />);

describe('credential forms and a second factor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    screenProps = undefined;
    oidcRedirectFollowed = false;
    signIn.mockResolvedValue(true);
    signUp.mockResolvedValue(true);
  });

  for (const path of paths().filter((p) => p.fetch === signUp)) {
    it(`${path.name} leaves the page to a redirect the OIDC interceptor already followed`, async () => {
      passflow.isTwoFactorVerificationRequired.mockReturnValue(false);
      oidcRedirectFollowed = true;
      renderFor(path);

      path.submit();

      await waitFor(() => expect(path.fetch).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve));
      expect(navigate).not.toHaveBeenCalled();
    });
  }

  it('sign-up with a passkey sends the typed email address', async () => {
    render(<SignUpForm redirectUrl='/dashboard' twoFactorVerifyPath='/web/two-factor-verify' />);

    credentials().onPasskey?.(values);

    await waitFor(() => expect(signUp).toHaveBeenCalledTimes(1));
    expect(signUp).toHaveBeenCalledWith(expect.objectContaining({ email: values.emailOrUsername }), 'passkey');
  });

  for (const path of paths()) {
    describe(path.name, () => {
      it('goes to the 2FA screen, not the success redirect, when a factor is owed', async () => {
        passflow.isTwoFactorVerificationRequired.mockReturnValue(true);
        renderFor(path);

        path.submit();

        await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/web/two-factor-verify' }));
        expect(path.fetch).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalledWith(expect.objectContaining({ to: '/dashboard' }));
      });

      it('takes the success redirect when no factor is owed', async () => {
        passflow.isTwoFactorVerificationRequired.mockReturnValue(false);
        renderFor(path);

        path.submit();

        await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/dashboard' }));
        expect(navigate).not.toHaveBeenCalledWith({ to: '/web/two-factor-verify' });
      });
    });
  }
});
