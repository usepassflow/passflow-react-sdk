import { PassflowError } from '@passflow/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { until, untilCalled } from '@/test/utils/until';

type Strategy = { type: string; strategy: Record<string, string> };

const emailPassword: Strategy = {
  type: 'internal',
  strategy: { identity: 'email', challenge: 'password', transport: 'none' },
};
const emailMagicLink: Strategy = {
  type: 'internal',
  strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' },
};
const emailOtp: Strategy = {
  type: 'internal',
  strategy: { identity: 'email', challenge: 'otp', transport: 'email' },
};

let authStrategies: Strategy[] = [emailPassword];

const navigate = vi.fn();
const passflow = {
  signIn: vi.fn(),
  passkeyAuthenticate: vi.fn(),
  passwordlessSignIn: vi.fn(),
  isTwoFactorVerificationRequired: vi.fn(() => false),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
};

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));
vi.mock('@/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks')>()),
  usePassflow: () => passflow,
  useNavigation: () => ({ navigate }),
  useProvider: () => ({ federatedWithRedirect: vi.fn() }),
  useSignInEnding: () => ({ ending: 'none', retry: vi.fn(), finishSignIn: vi.fn() }),
  useAppSettings: () => ({
    appSettings: { auth_strategies: authStrategies },
    scopes: ['id'],
    createTenantForNewUser: false,
    passwordPolicy: null,
    currentStyles: null,
    isError: false,
    error: null,
    loginAppTheme: null,
  }),
}));

import { SignInForm } from '..';

const email = 'shared@example.com';
const serverMessage =
  'More than one account uses this email and none has confirmed it. Sign in with the email link to confirm it.';
const fixedCopy = "We couldn't sign you in. Check your details and try again.";

const emailSharedUnverified = () =>
  new PassflowError({
    id: 'error.api.login.email_shared_unverified',
    message: serverMessage,
    status: 403,
    location: '',
    time: '',
  });

const usernamePassword: Strategy = {
  type: 'internal',
  strategy: { identity: 'username', challenge: 'password', transport: 'none' },
};

const signInWithPassword = async (container: HTMLElement, identifier = email) => {
  const user = userEvent.setup();
  await user.click(container.querySelector('input#email_or_username') as HTMLInputElement);
  await user.paste(identifier);
  await user.click(container.querySelector('input#password') as HTMLInputElement);
  await user.paste('Correct-horse-battery-9!');
  await user.click(screen.getByRole('button', { name: 'Sign In' }));
  await untilCalled(passflow.signIn);
  expect(passflow.signIn).toHaveBeenCalledTimes(1);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  window.history.replaceState(null, '', '/signin?appid=app-1');
  passflow.signIn.mockRejectedValue(emailSharedUnverified());
  passflow.passwordlessSignIn.mockResolvedValue({ challenge_id: 'row', expires_at: '2099-11-04T17:12:00Z' });
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
  authStrategies = [emailPassword];
});

describe('SignInForm email shared by accounts and unconfirmed', () => {
  // REGRESSION: password sign-in by an email several accounts share unconfirmed — the email link is the way in
  for (const [name, strategies] of [
    ['email link', [emailPassword, emailMagicLink]],
    ['email link and email code', [emailPassword, emailOtp, emailMagicLink]],
  ] as const) {
    it(`sends the email link and opens its waiting screen when the app offers ${name}`, async () => {
      authStrategies = [...strategies];
      const { container } = render(<SignInForm />);

      await signInWithPassword(container);

      await untilCalled(navigate);
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(passflow.passwordlessSignIn).toHaveBeenCalledTimes(1);
      expect(passflow.passwordlessSignIn.mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({ email, challenge_type: 'magic_link' }),
      );
      const [{ to }] = navigate.mock.calls[0] as [{ to: string; search: string }];
      expect(to).toBe('/verify-challenge-magic-link');
      expect(screen.queryByText(fixedCopy)).toBeNull();
      expect(screen.queryByText(serverMessage)).toBeNull();
    });
  }

  it('names Forgot password and sends no link when the app does not offer email link', async () => {
    authStrategies = [emailPassword];
    const { container } = render(<SignInForm />);

    await signInWithPassword(container);

    const message = 'More than one account uses this email address. Choose Forgot password to confirm it is yours.';
    expect(await until(() => screen.queryByText(message))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Forgot Password?' })).toBeInTheDocument();
    expect(screen.queryByText(serverMessage)).toBeNull();
    expect(passflow.passwordlessSignIn).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("shows the server's message when the app offers neither an email link nor a password reset", async () => {
    authStrategies = [emailPassword];
    const { container } = render(<SignInForm forgotPasswordPath={null} />);

    await signInWithPassword(container);

    expect(await until(() => screen.queryByText(serverMessage))).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Forgot Password?' })).toBeNull();
    expect(screen.queryByText(fixedCopy)).toBeNull();
    expect(passflow.passwordlessSignIn).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("shows the server's message and sends no link when the password sign-in used a username", async () => {
    authStrategies = [usernamePassword, emailPassword, emailMagicLink];
    const { container } = render(<SignInForm />);

    await signInWithPassword(container, 'jack_r');

    expect(await until(() => screen.queryByText(serverMessage))).toBeTruthy();
    expect(passflow.signIn.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ username: 'jack_r' }));
    expect(passflow.passwordlessSignIn).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('sends no link for another 403 when the app offers email link', async () => {
    authStrategies = [emailPassword, emailMagicLink];
    passflow.signIn.mockRejectedValue(
      new PassflowError({ id: 'error.api.anti_bot.failed', message: 'Server text', status: 403, location: '', time: '' }),
    );
    const { container } = render(<SignInForm />);

    await signInWithPassword(container);

    expect(await until(() => screen.queryByRole('alert'))).toBeTruthy();
    expect(passflow.passwordlessSignIn).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
