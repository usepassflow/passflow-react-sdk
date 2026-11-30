import { describe, expect, it, vi } from 'vitest';
import { getSignOutLoginScreenProps } from '@/components/flow/sign-out/screen';
import type { SignOutInfo, UseSignOutProps } from '@/hooks/use-sign-out';
import { signOutFailedMessage, signOutInfoFailedMessage } from '@/utils/auth-error';

const info: SignOutInfo = { csrf_token: 'csrf-1', app_name: 'Acme Notes', account: 'alex@example.com' };

const signOut = (overrides: Partial<UseSignOutProps> = {}): UseSignOutProps => ({
  status: 'ready',
  info,
  error: null,
  retry: vi.fn(),
  confirm: vi.fn().mockResolvedValue(undefined),
  cancel: vi.fn(),
  ...overrides,
});

const signOutState = (value: UseSignOutProps) => {
  const screen = getSignOutLoginScreenProps(value);
  if (screen?.state.kind !== 'sign-out') throw new Error('expected a sign-out state');
  return { screen, state: screen.state };
};

const statusState = (value: UseSignOutProps) => {
  const screen = getSignOutLoginScreenProps(value);
  if (screen?.state.kind !== 'status') throw new Error('expected a status state');
  return { screen, state: screen.state };
};

describe('getSignOutLoginScreenProps', () => {
  // REQ-10
  it('shows a working status while the info loads', () => {
    const { screen, state } = statusState(signOut({ status: 'loading', info: null }));

    expect(screen.chrome.title).toBe('Sign out');
    expect(state).toMatchObject({ kind: 'status', tone: 'working', message: 'Loading…', testId: 'sign-out-loading' });
  });

  // REQ-10, REQ-9
  it('shows a recoverable error with Try again and Cancel when the info failed', () => {
    const value = signOut({ status: 'info-failed', info: null, error: signOutInfoFailedMessage });
    const { screen, state } = statusState(value);

    expect(screen.chrome.title).toBe('Sign out');
    expect(state).toMatchObject({
      kind: 'status',
      tone: 'error',
      message: "We couldn't load this page. Try again.",
      recoverable: true,
      retryLabel: 'Try again',
      testId: 'sign-out-info-failed',
    });
    expect(state.secondaryAction?.label).toBe('Cancel');

    state.onRetry?.();
    expect(value.retry).toHaveBeenCalledTimes(1);
    state.secondaryAction?.onClick();
    expect(value.cancel).toHaveBeenCalledTimes(1);
  });

  // REQ-10
  it('falls back to the load error copy when info-failed carries no error', () => {
    const { state } = statusState(signOut({ status: 'info-failed', info: null, error: null }));

    expect(state.message).toBe(signOutInfoFailedMessage);
  });

  // REQ-12
  it('shows a "Signing you out" working status while redirecting', () => {
    const { screen, state } = statusState(signOut({ status: 'redirecting' }));

    expect(screen.chrome.title).toBe('Signing you out');
    expect(state).toMatchObject({
      kind: 'status',
      tone: 'working',
      message: 'Signing you out…',
      detail: 'You can close this page if it does not continue on its own.',
      testId: 'sign-out-redirecting',
    });
  });

  // REQ-6
  it('names the app in the title when the server sent app_name', () => {
    expect(signOutState(signOut()).screen.chrome.title).toBe('Sign out of Acme Notes?');
  });

  // REQ-6
  it('uses the generic title without app_name', () => {
    const { screen } = signOutState(signOut({ info: { csrf_token: 'csrf-1', account: 'alex@example.com' } }));

    expect(screen.chrome.title).toBe('Sign out?');
  });

  // REQ-7, REQ-8
  it('maps the ready state to the confirm screen with the account, labels and test ids', () => {
    const { state } = signOutState(signOut());

    expect(state).toMatchObject({
      kind: 'sign-out',
      account: 'alex@example.com',
      busy: false,
      confirmLabel: 'Sign out',
      busyLabel: 'Signing out…',
      cancelLabel: 'Cancel',
      testId: 'sign-out-screen',
      confirmTestId: 'sign-out-confirm',
      cancelTestId: 'sign-out-cancel',
      accountTestId: 'sign-out-account',
    });
    expect(state.error ?? null).toBeNull();
  });

  // REQ-7
  it('has no account when the server sent none', () => {
    const { state } = signOutState(signOut({ info: { csrf_token: 'csrf-1' } }));

    expect(state.account ?? undefined).toBeUndefined();
  });

  // REQ-11
  it('shows the failed sign-out as the confirm screen error', () => {
    const { state } = signOutState(signOut({ error: signOutFailedMessage }));

    expect(state.error).toBe("We couldn't sign you out. Try again.");
    expect(state.busy).toBe(false);
  });

  // REQ-12
  it('is busy while the sign-out is in flight, keeping the confirm screen', () => {
    const { screen, state } = signOutState(signOut({ status: 'signing-out' }));

    expect(screen.chrome.title).toBe('Sign out of Acme Notes?');
    expect(state.busy).toBe(true);
    expect(state.busyLabel).toBe('Signing out…');
  });

  // REQ-8, REQ-9
  it('routes Sign out to confirm and Cancel to cancel', () => {
    const value = signOut();
    const { state } = signOutState(value);

    state.onConfirm();
    expect(value.confirm).toHaveBeenCalledTimes(1);
    expect(value.cancel).not.toHaveBeenCalled();

    state.onCancel();
    expect(value.cancel).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when ready without info', () => {
    expect(getSignOutLoginScreenProps(signOut({ info: null }))).toBeNull();
  });
});
