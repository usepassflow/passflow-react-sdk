import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID,
  type UserRecoveryClient,
  UserRecoveryError,
} from '@/utils/user-recovery-client';
import { UserRecovery } from '..';

const code = { code: 'K7Q2-9XWD-4M8P', expires_at: '2026-12-27T10:15:00Z', email_sent: false };

const client = {
  sendResetLink: vi.fn<UserRecoveryClient['sendResetLink']>(),
  clearSecondFactors: vi.fn<UserRecoveryClient['clearSecondFactors']>(),
  issueBypassCode: vi.fn<UserRecoveryClient['issueBypassCode']>(),
};
const onStepUpRequired = vi.fn<() => Promise<boolean>>();
const onComplete = vi.fn();

const card = (userId: string) => (
  <UserRecovery userId={userId} client={client} onStepUpRequired={onStepUpRequired} onComplete={onComplete} />
);

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const press = (name: string | RegExp) => act(async () => screen.getByRole('button', { name }).click());
const askForCode = () => press(/Create a one-time code/);
const createCode = async () => {
  await askForCode();
  await press('Create code');
};
const expectActions = () => expect(screen.getByTestId('user-recovery')).toHaveAttribute('data-state', 'actions');
const stepUpRefusal = () => new UserRecoveryError(403, USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('UserRecovery when userId changes', () => {
  it('drops the code on screen, and "Copied." with it', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } });
    client.issueBypassCode.mockResolvedValue(code);
    const { rerender } = render(card('user-a'));
    await createCode();
    await press('Copy');
    expect(screen.getByText('Copied.')).toBeInTheDocument();

    rerender(card('user-b'));

    expectActions();
    expect(screen.queryByText(code.code)).not.toBeInTheDocument();
    await createCode();
    expect(client.issueBypassCode).toHaveBeenLastCalledWith('user-b');
    expect(screen.queryByText('Copied.')).not.toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('closes an open confirmation, which then sends nothing', async () => {
    const { rerender } = render(card('user-a'));
    await askForCode();

    rerender(card('user-b'));

    expectActions();
    expect(screen.queryByRole('button', { name: 'Create code' })).not.toBeInTheDocument();
    expect(client.issueBypassCode).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'success', settle: (call: ReturnType<typeof deferred<typeof code>>) => call.resolve(code) },
    { name: 'failure', settle: (call: ReturnType<typeof deferred<typeof code>>) => call.reject(new Error('down')) },
    { name: 'step-up refusal', settle: (call: ReturnType<typeof deferred<typeof code>>) => call.reject(stepUpRefusal()) },
  ])('drops the late $name of a running call', async ({ settle }) => {
    const call = deferred<typeof code>();
    client.issueBypassCode.mockReturnValueOnce(call.promise);
    const { rerender } = render(card('user-a'));
    await createCode();

    rerender(card('user-b'));
    expectActions();
    await act(async () => settle(call));

    expectActions();
    expect(onStepUpRequired).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('drops a late answer also when the first user is shown again', async () => {
    const call = deferred<typeof code>();
    client.issueBypassCode.mockReturnValueOnce(call.promise);
    const { rerender } = render(card('user-a'));
    await createCode();

    rerender(card('user-b'));
    rerender(card('user-a'));
    await act(async () => call.resolve(code));

    expectActions();
  });

  it.each([true, false])('sends nothing after a step-up of the first user settles with %s', async (elevated) => {
    const stepUp = deferred<boolean>();
    client.issueBypassCode.mockRejectedValueOnce(stepUpRefusal());
    onStepUpRequired.mockReturnValueOnce(stepUp.promise);
    const { rerender } = render(card('user-a'));
    await createCode();
    expect(onStepUpRequired).toHaveBeenCalledTimes(1);

    rerender(card('user-b'));
    await act(async () => stepUp.resolve(elevated));

    expectActions();
    expect(client.issueBypassCode).toHaveBeenCalledTimes(1);
  });
});
