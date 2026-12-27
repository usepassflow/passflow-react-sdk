import type { PasswordlessApprovalInfo } from '@passflow/core';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { approvalApprovedMessage } from '@/utils';
import { VerifyChallengeOTP } from '../verify-challenge-otp';

const passflow = vi.hoisted(() => ({ getPasswordlessApproval: vi.fn(), decidePasswordlessApproval: vi.fn() }));

vi.mock('@/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks')>()),
  useAppSettings: () => ({ currentStyles: null, loginAppTheme: null }),
  usePassflow: () => passflow,
}));

const infoFor = (app_name: string) =>
  ({
    state: 'pending',
    app_name,
    browser: 'Firefox',
    os: 'Linux',
    location: null,
    requested_at: '2026-12-27T10:00:00Z',
  }) as PasswordlessApprovalInfo;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const open = (challengeId: string, otp: string) => {
  window.history.replaceState(null, '', `/?flow=approval&challenge_id=${challengeId}&otp=${otp}`);
  return <VerifyChallengeOTP numInputs={6} shouldAutoFocus={false} signUpPath='/signup' />;
};

const approve = () => screen.getByRole('button', { name: 'Sign in' });

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it('hides the details of the first request while the second one is read', async () => {
  passflow.getPasswordlessApproval.mockResolvedValueOnce(infoFor('App A')).mockReturnValueOnce(new Promise(() => {}));
  const { rerender } = render(open('a', '111111'));
  await screen.findByText('App A');

  rerender(open('b', '222222'));

  expect(screen.queryByText('App A')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
});

it.each([
  { name: 'another request', challengeId: 'b', otp: '222222' },
  { name: 'another code of the same request', challengeId: 'a', otp: '222222' },
])('a late answer does not show on $name', async ({ challengeId, otp }) => {
  const decided = deferred<void>();
  passflow.getPasswordlessApproval.mockResolvedValueOnce(infoFor('App A')).mockResolvedValueOnce(infoFor('App B'));
  passflow.decidePasswordlessApproval.mockReturnValueOnce(decided.promise);
  const { rerender } = render(open('a', '111111'));
  await screen.findByText('App A');
  act(() => approve().click());
  expect(passflow.decidePasswordlessApproval).toHaveBeenCalledWith('a', '111111', true);

  rerender(open(challengeId, otp));
  await screen.findByText('App B');
  expect(approve()).toBeEnabled();
  await act(async () => decided.resolve());

  expect(screen.getByText('App B')).toBeInTheDocument();
  expect(screen.queryByText(approvalApprovedMessage)).not.toBeInTheDocument();
});
