import { type AccountRecoverySecondFactor, type AccountRecoveryStep, PassflowError } from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type UseAccountRecoveryOptions, useAccountRecovery } from '../use-account-recovery';

vi.mock('../use-passflow', () => ({ usePassflow: vi.fn() }));

import { usePassflow } from '../use-passflow';

const recovery = {
  start: vi.fn(),
  requestAdmin: vi.fn(),
  verify: vi.fn(),
  sendSecondFactor: vi.fn(),
  verifySecondFactor: vi.fn(),
  addPasskey: vi.fn(),
  setPassword: vi.fn(),
  cancel: vi.fn(),
};
const passflow = { recovery };

const ann = { email: 'ann@example.com' };
const started = (recovery_id = 'first') => ({ recovery_id, expires_in: 600, code_length: 8 });
const sent = (challenge_id: string) => ({ challenge_id, expires_in: 300, code_length: 6, sent_to: '+61*****12' });
const setUp: AccountRecoveryStep = { next: 'set_up', expires_in: 600, set_up: ['passkey', 'password'] };
const totp: AccountRecoverySecondFactor = { method: 'totp' };
const sms: AccountRecoverySecondFactor = { method: 'sms_otp', sent_to: '+61*****12' };
const owes = (...second_factors: AccountRecoverySecondFactor[]): AccountRecoveryStep => ({
  next: 'second_factor',
  expires_in: 600,
  second_factors,
});
const recovered = { status: 'recovered', set_up: 'password', removed: ['passkey'] };
const refusal = (id: string, status: number) => new PassflowError({ id, status, message: 'Raw', location: '', time: '' });
const ended = refusal('error.recovery.session.ended', 401);
const lost = refusal('error.service.unavailable', 0);

const open = (options?: UseAccountRecoveryOptions, strict = false) =>
  renderHook(() => useAccountRecovery(options), { wrapper: strict ? StrictMode : undefined });
type Opened = ReturnType<typeof open>['result'];

const toHow = (result: Opened) => act(() => result.current.identify(ann));
/** Proves the account with a recovery code, which answers `step`. */
const prove = async (result: Opened, step: AccountRecoveryStep) => {
  recovery.verify.mockResolvedValueOnce(step);
  toHow(result);
  await act(() => result.current.chooseProof('recovery_code'));
  await act(() => result.current.submitProof('AAAA-BBBB'));
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(usePassflow).mockReturnValue(passflow as never);
  recovery.start.mockResolvedValue(started());
  recovery.requestAdmin.mockResolvedValue({ status: 'ok' });
});

describe('the first proof', () => {
  it('asks who it is first and sends nothing for it', () => {
    const { result } = open();
    expect(result.current.phase).toEqual({ kind: 'who' });
    toHow(result);
    expect(result.current.phase).toEqual({ kind: 'how' });
    expect(result.current.who).toEqual(ann);
    expect(recovery.start).not.toHaveBeenCalled();
  });

  it('emails a code, then checks it with the id of the last one sent', async () => {
    const { result } = open();
    toHow(result);
    await act(() => result.current.chooseProof('email_code'));
    expect(recovery.start).toHaveBeenCalledWith(ann);
    expect(result.current.phase).toEqual({ kind: 'email-code', recoveryId: 'first', codeLength: 8, minutes: 10 });

    recovery.start.mockResolvedValueOnce(started('second'));
    await act(() => result.current.resendEmailCode());
    expect(result.current.phase).toMatchObject({ kind: 'email-code', recoveryId: 'second' });

    recovery.verify.mockResolvedValueOnce(setUp);
    await act(() => result.current.submitProof('12345678'));
    expect(recovery.verify).toHaveBeenCalledWith({ method: 'email_code', recovery_id: 'second', code: '12345678' });
    expect(result.current.phase).toEqual({ kind: 'set-up', methods: ['passkey', 'password'], minutes: 10 });
  });

  it('checks a recovery code for the account that was named', async () => {
    const { result } = open();
    await prove(result, setUp);
    expect(recovery.verify).toHaveBeenCalledWith({ method: 'recovery_code', code: 'AAAA-BBBB', ...ann });
  });

  it('checks a token typed by hand for the account that was named', async () => {
    const { result } = open();
    toHow(result);
    await act(() => result.current.chooseProof('admin_token'));
    expect(result.current.phase).toEqual({ kind: 'token', token: undefined });
    recovery.verify.mockResolvedValueOnce(setUp);
    await act(() => result.current.submitProof('TOKEN'));
    expect(recovery.verify).toHaveBeenCalledWith({ method: 'admin_token', code: 'TOKEN', ...ann });
  });

  it('keeps the step after a wrong code', async () => {
    const { result } = open();
    recovery.verify.mockRejectedValueOnce(refusal('error.recovery.proof.invalid', 401));
    toHow(result);
    await act(() => result.current.chooseProof('recovery_code'));
    await act(() => result.current.submitProof('WRONG'));
    expect(result.current.phase).toEqual({ kind: 'recovery-code' });
    expect(result.current.error).toBe('That code is wrong or no longer works.');
    expect(result.current.busy).toBeNull();
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'how' });
    expect(result.current.error).toBeNull();
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'who' });
  });

  it('sends the person to the administrator for a new token when theirs is refused', async () => {
    const { result } = open({ link: { token: 'TOKEN', userId: 'u1' } });
    recovery.verify.mockRejectedValueOnce(refusal('error.recovery.proof.invalid', 401));
    await act(() => result.current.submitProof('TOKEN'));
    expect(result.current.phase).toEqual({ kind: 'token', token: 'TOKEN' });
    expect(result.current.error).toBe('That token is wrong or no longer works. Ask your administrator for a new one.');
  });

  it('takes one call at a time', async () => {
    const { result } = open();
    toHow(result);
    await act(() => Promise.all([result.current.chooseProof('email_code'), result.current.chooseProof('email_code')]));
    expect(recovery.start).toHaveBeenCalledOnce();
  });
});

describe('the link of an administrator', () => {
  it('opens the token step for the account it names, and sends nothing', async () => {
    const { result } = open({ link: { token: 'TOKEN', userId: 'u1' } });
    expect(result.current.phase).toEqual({ kind: 'token', token: 'TOKEN' });
    expect(recovery.verify).not.toHaveBeenCalled();
    recovery.verify.mockResolvedValueOnce(setUp);
    await act(() => result.current.submitProof('TOKEN'));
    expect(recovery.verify).toHaveBeenCalledWith({ method: 'admin_token', code: 'TOKEN', user_id: 'u1' });
  });

  it('asks who it is first when the link names nobody', () => {
    const { result } = open({ link: { token: 'TOKEN' } });
    expect(result.current.phase).toEqual({ kind: 'who' });
    toHow(result);
    expect(result.current.phase).toEqual({ kind: 'token', token: 'TOKEN' });
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'how' });
  });

  it('goes back to the first step, as the other proofs need an address', () => {
    const { result } = open({ link: { token: 'TOKEN', userId: 'u1' } });
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'who' });
    toHow(result);
    expect(result.current.phase).toEqual({ kind: 'how' });
  });

  it('asks who it is before it asks an administrator', async () => {
    const { result } = open({ link: { token: 'TOKEN', userId: 'u1' } });
    recovery.verify.mockResolvedValueOnce(owes());
    await act(() => result.current.submitProof('TOKEN'));
    await act(() => result.current.askAdmin());
    expect(result.current.phase).toEqual({ kind: 'who' });
    expect(recovery.requestAdmin).not.toHaveBeenCalled();
    await act(async () => result.current.identify(ann));
    expect(recovery.requestAdmin).toHaveBeenCalledWith(ann);
    expect(result.current.phase).toEqual({ kind: 'asked' });
  });
});

it.each([
  ['recovery_code', { method: 'recovery_code', ...ann }],
  ['admin_token', { method: 'admin_token', ...ann }],
] as const)('sends a pasted %s without spaces', async (proof, sentWith) => {
  const { result } = open();
  toHow(result);
  await act(() => result.current.chooseProof(proof));
  recovery.verify.mockResolvedValueOnce(owes({ method: 'recovery_code' }));
  await act(() => result.current.submitProof(' ABCD EFGH-JKMN PQRS '));
  expect(recovery.verify).toHaveBeenCalledWith({ ...sentWith, code: 'ABCDEFGH-JKMNPQRS' });
  await act(() => result.current.chooseFactor({ method: 'recovery_code' }));
  recovery.verifySecondFactor.mockResolvedValueOnce(setUp);
  await act(() => result.current.submitFactor('ABCD EFGH'));
  expect(recovery.verifySecondFactor).toHaveBeenCalledWith({ method: 'recovery_code', code: 'ABCDEFGH' });
});

describe('an administrator', () => {
  it('is asked as a first proof', async () => {
    const { result } = open();
    toHow(result);
    await act(() => result.current.chooseProof('admin_request'));
    expect(recovery.requestAdmin).toHaveBeenCalledWith(ann);
    expect(result.current.phase).toEqual({ kind: 'asked' });
  });

  it.each([
    ['no-factor', owes()],
    ['no-login', { next: 'admin' } as AccountRecoveryStep],
  ])('is the only help: %s', async (reason, step) => {
    const { result } = open();
    await prove(result, step);
    expect(result.current.phase).toEqual({ kind: 'admin-only', reason });
    await act(() => result.current.askAdmin());
    expect(result.current.phase).toEqual({ kind: 'asked' });
  });
});

describe('the second factor', () => {
  it('takes an authenticator code without sending one, and remembers the app for the last page', async () => {
    const { result } = open();
    await prove(result, owes(totp, sms));
    expect(result.current.phase).toEqual({ kind: 'second-factor', factors: [totp, sms] });
    await act(() => result.current.chooseFactor(totp));
    expect(recovery.sendSecondFactor).not.toHaveBeenCalled();
    recovery.verifySecondFactor.mockResolvedValueOnce(setUp);
    await act(() => result.current.submitFactor('123456'));
    expect(recovery.verifySecondFactor).toHaveBeenCalledWith({ method: 'totp', code: '123456' });

    recovery.setPassword.mockResolvedValueOnce(recovered);
    act(() => result.current.openPassword());
    await act(() => result.current.setPassword('new password'));
    expect(result.current.phase).toEqual({ kind: 'done', result: recovered, hadAuthenticator: true });
  });

  it('texts a code, and checks it with the challenge of the last one sent', async () => {
    const { result } = open();
    await prove(result, owes(sms));
    recovery.sendSecondFactor.mockResolvedValueOnce(sent('one')).mockResolvedValueOnce(sent('two'));
    await act(() => result.current.chooseFactor(sms));
    expect(result.current.phase).toEqual({ kind: 'second-factor-code', factors: [sms], factor: sms, sent: sent('one') });
    await act(() => result.current.resendFactorCode());
    recovery.verifySecondFactor.mockResolvedValueOnce(setUp);
    await act(() => result.current.submitFactor('123456'));
    expect(recovery.verifySecondFactor).toHaveBeenCalledWith({ method: 'sms_otp', code: '123456', challenge_id: 'two' });
    expect(result.current.phase).toMatchObject({ kind: 'set-up' });
  });

  it('keeps the list when no code could be sent, and goes back to it from a code', async () => {
    const { result } = open();
    await prove(result, owes(sms, totp));
    recovery.sendSecondFactor.mockRejectedValueOnce(lost);
    await act(() => result.current.chooseFactor(sms));
    expect(result.current.phase).toMatchObject({ kind: 'second-factor' });
    expect(result.current.error).toBe('Check your connection and try again.');
    await act(() => result.current.chooseFactor(totp));
    act(() => result.current.back());
    expect(result.current.phase).toEqual({ kind: 'second-factor', factors: [sms, totp] });
  });
});

describe('the new login', () => {
  it('creates a passkey for the named relying party', async () => {
    const { result } = open({ relyingPartyId: 'example.com' });
    await prove(result, setUp);
    recovery.addPasskey.mockResolvedValueOnce({ ...recovered, set_up: 'passkey' });
    await act(() => result.current.createPasskey());
    expect(recovery.addPasskey).toHaveBeenCalledWith({ relyingPartyId: 'example.com' });
    expect(result.current.phase).toMatchObject({ kind: 'done', hadAuthenticator: false });
  });

  it.each([
    [
      ['passkey', 'password'],
      "The passkey wasn't created. It needs your fingerprint, face or PIN. Try again or set a password.",
    ],
    [['passkey'], "The passkey wasn't created. It needs your fingerprint, face or PIN. Try again, or use another device."],
  ] as const)('stays when the passkey prompt is closed: %j', async (methods, message) => {
    const { result } = open();
    await prove(result, { next: 'set_up', expires_in: 600, set_up: [...methods] });
    recovery.addPasskey.mockRejectedValueOnce(new DOMException('closed', 'NotAllowedError')).mockRejectedValueOnce(ended);
    await act(() => result.current.createPasskey());
    expect(result.current.phase).toMatchObject({ kind: 'set-up' });
    expect(result.current.error).toBe(message);
    await act(() => result.current.createPasskey());
    expect(result.current.phase).toEqual({ kind: 'ended', finishUnknown: false });
  });

  const again = "The passkey wasn't saved. Try again";
  it.each([
    ['error.otp.expired', 'That took too long. Try again.', 'That took too long. Try again.'],
    ['error.otp.already.used', `${again} or set a password.`, `${again}.`],
    ['error.passkey.assertion.invalid', `${again} or set a password.`, `${again}.`],
    ['error.passkey.invalid.strategy', `${again} or set a password.`, `${again}.`],
    [
      'error.request.challenge.unsupported.by.app',
      "A passkey can't be set up on this page. Set a password.",
      "A passkey can't be set up on this page. Contact the service.",
    ],
    [
      'error.passkey.rp.not.allowed.for.app',
      "A passkey can't be set up on this page. Set a password.",
      "A passkey can't be set up on this page. Contact the service.",
    ],
    ...['error.recovery.passkey_not_verified'].map((id) => {
      const text = 'This passkey did not check that it is you. Create one that asks for your fingerprint, face or PIN.';
      return [id, text, text] as const;
    }),
  ] as const)('stays when the server refuses the passkey, and the next one is taken: %s', async (id, withPassword, alone) => {
    for (const [methods, text] of [
      [['passkey', 'password'], withPassword],
      [['passkey'], alone],
    ] as const) {
      const { result } = open();
      await prove(result, { next: 'set_up', expires_in: 600, set_up: [...methods] });
      recovery.addPasskey.mockRejectedValueOnce(refusal(id, 400)).mockResolvedValueOnce({ ...recovered, set_up: 'passkey' });
      await act(() => result.current.createPasskey());
      expect(result.current).toMatchObject({ phase: { kind: 'set-up', methods }, error: text, busy: null });
      await act(() => result.current.createPasskey());
      expect(result.current).toMatchObject({ phase: { kind: 'done' }, error: null });
    }
  });

  it('stays at the password when a rule refuses it', async () => {
    const { result } = open();
    await prove(result, setUp);
    act(() => result.current.openPassword());
    recovery.setPassword.mockRejectedValueOnce(refusal('password.reject.compromised', 400));
    await act(() => result.current.setPassword('new password'));
    expect(result.current).toMatchObject({
      phase: { kind: 'password' },
      error: 'This password was found in a data breach. Choose another one.',
      busy: null,
    });
  });

  it('goes back from the password to the same set-up step', async () => {
    const { result } = open();
    await prove(result, setUp);
    const before = result.current.phase;
    act(() => result.current.openPassword());
    expect(result.current.phase).toEqual({ kind: 'password' });
    act(() => result.current.back());
    expect(result.current.phase).toEqual(before);
  });

  it('says when an old login may still work', async () => {
    const { result } = open();
    await prove(result, setUp);
    recovery.addPasskey.mockRejectedValueOnce(refusal('error.recovery.incomplete', 500));
    await act(() => result.current.createPasskey());
    expect(result.current.phase).toEqual({ kind: 'incomplete' });
  });
});

describe('a finish that got no answer', () => {
  it.each([
    ['setPassword', lost],
    ['setPassword', refusal('error.service.unavailable', 503)],
    ['addPasskey', lost],
  ] as const)('is remembered when the session has ended: %s', async (call, error) => {
    const { result } = open();
    await prove(result, setUp);
    recovery[call].mockRejectedValueOnce(error).mockRejectedValueOnce(ended);
    const finish = () => (call === 'addPasskey' ? result.current.createPasskey() : result.current.setPassword('new password'));
    await act(finish);
    expect(result.current.phase).toMatchObject({ kind: 'set-up' });
    await act(finish);
    expect(result.current.phase).toEqual({ kind: 'ended', finishUnknown: true });

    act(() => result.current.startAgain());
    recovery.verify.mockRejectedValueOnce(ended);
    toHow(result);
    await act(() => result.current.chooseProof('recovery_code'));
    await act(() => result.current.submitProof('AAAA'));
    expect(result.current.phase).toEqual({ kind: 'ended', finishUnknown: false });
  });

  it('names the login that is saved or may be', async () => {
    const { result } = open();
    await prove(result, setUp);
    expect(result.current.newLogin).toBeNull();
    recovery.addPasskey.mockRejectedValueOnce(refusal('error.otp.expired', 400)).mockRejectedValueOnce(lost);
    await act(() => result.current.createPasskey());
    expect(result.current.newLogin).toBeNull();
    await act(() => result.current.createPasskey());
    expect(result.current.newLogin).toBe('passkey');
    recovery.setPassword.mockRejectedValueOnce(refusal('error.recovery.incomplete', 500));
    await act(() => result.current.setPassword('new password'));
    expect(result.current.newLogin).toBe('password');
    act(() => result.current.startAgain());
    expect(result.current.newLogin).toBeNull();
  });

  it.each([
    ['a refused password', refusal('password.length.policy', 400)],
    ['checks the server could not make', refusal('error.rate_limit.unavailable', 503)],
    ['a passkey that checked nobody', refusal('error.recovery.passkey_not_verified', 400)],
  ])('is not one the server refused: %s', async (_name, error) => {
    const { result } = open();
    await prove(result, setUp);
    recovery.setPassword.mockRejectedValueOnce(error).mockRejectedValueOnce(ended);
    await act(() => result.current.setPassword('new password'));
    await act(() => result.current.setPassword('new password'));
    expect(result.current.phase).toEqual({ kind: 'ended', finishUnknown: false });
  });
});

describe('a double click', () => {
  const openCode = async (result: Opened) => {
    toHow(result);
    await act(() => result.current.chooseProof('recovery_code'));
  };
  const openSetUp = (result: Opened) => prove(result, setUp);
  const openFactor = async (result: Opened) => {
    await prove(result, owes(totp));
    await act(() => result.current.chooseFactor(totp));
  };

  it.each([
    ['submitProof', 'verify', 'check', openCode, (result: Opened) => result.current.submitProof('AAAA'), setUp, 'set-up'],
    [
      'submitFactor',
      'verifySecondFactor',
      'check',
      openFactor,
      (result: Opened) => result.current.submitFactor('123456'),
      setUp,
      'set-up',
    ],
    [
      'setPassword',
      'setPassword',
      'check',
      openSetUp,
      (result: Opened) => result.current.setPassword('new password'),
      recovered,
      'done',
    ],
    [
      'createPasskey',
      'addPasskey',
      'passkey',
      openSetUp,
      (result: Opened) => result.current.createPasskey(),
      recovered,
      'done',
    ],
  ] as const)('on %s sends one request, and the recovery goes on', async (_name, call, busy, prepare, press, answer, next) => {
    const { result } = open();
    await prepare(result);
    let release: (value: unknown) => void = () => undefined;
    recovery[call].mockClear().mockReturnValue(new Promise((resolve) => (release = resolve)));
    act(() => {
      void press(result);
      void press(result);
    });
    act(() => void press(result));
    expect(recovery[call]).toHaveBeenCalledOnce();
    expect(result.current.busy).toBe(busy);
    await act(async () => release(answer));
    expect(result.current).toMatchObject({ phase: { kind: next }, busy: null, error: null });
  });
});

describe('leaving', () => {
  it('forgets the recovery and the link when it starts again', () => {
    const { result } = open({ link: { token: 'TOKEN' } });
    toHow(result);
    act(() => result.current.startAgain());
    expect(recovery.cancel).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ phase: { kind: 'who' }, who: null, error: null, busy: null });
    toHow(result);
    expect(result.current.phase).toEqual({ kind: 'how' });
  });

  it('cancels on unmount', () => {
    const { unmount } = open();
    unmount();
    expect(recovery.cancel).toHaveBeenCalledOnce();
  });

  it.each(['cancel', 'startAgain'] as const)('ignores a passkey prompt that ends after %s', async (leave) => {
    const { result } = open();
    await prove(result, setUp);
    let endPrompt: (error: unknown) => void = () => undefined;
    recovery.addPasskey.mockReturnValueOnce(new Promise((_, reject) => (endPrompt = reject)));
    act(() => void result.current.createPasskey());
    expect(result.current.busy).toBe('passkey');
    act(() => result.current[leave]());
    const { phase } = result.current;
    await act(async () => endPrompt(ended));
    expect(result.current).toMatchObject({ phase, busy: null, error: null });
  });

  it('ignores a late good answer, and it does not unlock the next call', async () => {
    const { result } = open();
    let answer: (value: unknown) => void = () => undefined;
    recovery.start
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockReturnValueOnce(new Promise(() => undefined));
    toHow(result);
    act(() => void result.current.chooseProof('email_code'));
    act(() => result.current.startAgain());
    toHow(result);
    act(() => void result.current.chooseProof('email_code'));
    await act(async () => answer(started()));
    expect(result.current.phase).toEqual({ kind: 'how' });
    expect(result.current.busy).toBe('check');
  });

  it('works under StrictMode, whose first unmount comes before any call', async () => {
    const { result } = open({ link: { token: 'TOKEN', userId: 'u1' } }, true);
    expect(recovery.cancel).toHaveBeenCalled();
    recovery.verify.mockResolvedValueOnce(setUp);
    await act(() => result.current.submitProof('TOKEN'));
    expect(result.current.phase).toMatchObject({ kind: 'set-up' });
    expect(result.current.busy).toBeNull();
  });
});
