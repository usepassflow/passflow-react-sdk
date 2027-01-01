import type { AccountRecoveryResult, AccountRecoverySecondFactor, AppSettings, AuthStrategies } from '@passflow/core';
import { describe, expect, it, vi } from 'vitest';
import type { AccountRecoveryPhase, UseAccountRecoveryResult } from '@/hooks/use-account-recovery';
import {
  type AccountRecoveryContext,
  accountRecoveryIdentifier,
  getAccountRecoveryScreen,
  withKnownFactors,
} from '../screen-state';

const internal = (identity: string, challenge = 'password') =>
  ({ type: 'internal', strategy: { identity, challenge, transport: 'none' } }) as AuthStrategies;
const passkey = { type: 'passkey', strategy: {} } as AuthStrategies;
const google = { type: 'fim', strategy: { fim_type: 'google' } } as AuthStrategies;

const settings = (auth_strategies: AuthStrategies[], methods?: string[]) =>
  ({ auth_strategies, ...(methods && { recovery: { methods } }) }) as AppSettings;
const everything = settings([internal('email'), passkey, google], ['email_code', 'recovery_code', 'admin_request']);

const recoveryAt = (phase: AccountRecoveryPhase, rest: Partial<UseAccountRecoveryResult> = {}) => {
  const act = () => vi.fn(async () => undefined);
  return {
    phase,
    who: { email: 'ann@example.com' },
    newLogin: null,
    busy: null,
    error: null,
    identify: vi.fn(),
    chooseProof: act(),
    resendEmailCode: act(),
    submitProof: act(),
    chooseFactor: act(),
    resendFactorCode: act(),
    submitFactor: act(),
    askAdmin: act(),
    createPasskey: act(),
    openPassword: vi.fn(),
    setPassword: act(),
    back: vi.fn(),
    startAgain: vi.fn(),
    cancel: vi.fn(),
    ...rest,
  } satisfies UseAccountRecoveryResult;
};

const context = (rest: Partial<AccountRecoveryContext> = {}): AccountRecoveryContext => ({
  appSettings: everything,
  passwordPolicy: null,
  code: '',
  onCodeChange: vi.fn(),
  onField: vi.fn(),
  onPick: vi.fn(),
  onLeave: vi.fn(),
  ...rest,
});

/** The state, with the kind the test expects. */
const stateOf = (
  phase: AccountRecoveryPhase,
  rest?: Partial<UseAccountRecoveryResult>,
  given?: Partial<AccountRecoveryContext>,
): any => getAccountRecoveryScreen(recoveryAt(phase, rest), context(given)).state;

const emailCode: AccountRecoveryPhase = { kind: 'email-code', recoveryId: 'r1', codeLength: 8, minutes: 10 };
const totp = { method: 'totp' } as const;
const sms = { method: 'sms_otp', sent_to: '+61*****12' } as const;

describe('the titles', () => {
  const result: AccountRecoveryResult = { status: 'recovered', set_up: 'passkey', removed: [] };
  it.each([
    [{ kind: 'who' }, 'Get back into your account', 'account-recovery'],
    [{ kind: 'how' }, 'How can you prove it is you?', 'account-recovery'],
    [emailCode, 'Check your email', 'email-code'],
    [{ kind: 'recovery-code' }, 'Enter a recovery code', 'two-factor-code'],
    [{ kind: 'token' }, 'Enter your recovery token', 'two-factor-code'],
    [{ kind: 'asked' }, 'We told the administrator', 'status'],
    [{ kind: 'second-factor', factors: [totp] }, 'One more check', 'two-factor-methods'],
    [{ kind: 'second-factor-code', factors: [totp], factor: totp }, 'One more check', 'two-factor-code'],
    [{ kind: 'admin-only', reason: 'no-factor' }, 'Only an administrator can help', 'status'],
    [{ kind: 'admin-only', reason: 'no-login' }, 'Only an administrator can help', 'status'],
    [{ kind: 'set-up', methods: ['passkey'], minutes: 10 }, 'Set up a new login', 'account-recovery'],
    [{ kind: 'password' }, 'Set a password', 'new-password'],
    [{ kind: 'done', result, hadAuthenticator: false }, 'Your new login is ready', 'account-recovery'],
    [{ kind: 'ended', finishUnknown: false }, 'This recovery has ended', 'status'],
    [{ kind: 'ended', finishUnknown: true }, "We can't tell if your new login was saved", 'status'],
    [{ kind: 'incomplete' }, 'Your new login is saved', 'status'],
  ] as [AccountRecoveryPhase, string, string][])('%j', (phase, title, kind) => {
    const screen = getAccountRecoveryScreen(recoveryAt(phase), context());
    expect(screen.title).toBe(title);
    expect(screen.state.kind).toBe(kind);
  });
});

describe('who it is', () => {
  const view = (appSettings: AppSettings, field?: AccountRecoveryContext['field']) =>
    stateOf({ kind: 'who' }, {}, { appSettings, field }).view;

  it('asks for the login of the app and advises only what the app has', () => {
    expect(view(everything)).toMatchObject({
      field: 'email',
      otherFields: [],
      advice: { passkey: true, password: true, provider: true },
    });
    expect(view(settings([internal('username')]))).toMatchObject({
      field: 'username',
      advice: { passkey: false, password: true, provider: false },
    });
    expect(view(settings([internal('email', 'otp')])).advice.password).toBe(false);
    expect(view(settings([internal('email'), internal('username')])).field).toBe('email_or_username');
  });

  it('offers the other login of an app that has two', () => {
    const both = settings([internal('email'), internal('phone')]);
    expect(view(both)).toMatchObject({ field: 'email', otherFields: ['phone'] });
    expect(view(both, 'phone')).toMatchObject({ field: 'phone', otherFields: ['email'] });
  });

  it('offers every kind when the app names none', () => {
    expect(view(settings([passkey]))).toMatchObject({ field: 'email', otherFields: ['phone', 'username'] });
  });

  it.each([
    ['email', 'ann@example.com', { email: 'ann@example.com' }],
    ['phone', '+14155550123', { phone: '+14155550123' }],
    ['username', 'ann', { username: 'ann' }],
    ['email_or_username', 'ann@example.com', { email: 'ann@example.com' }],
    ['email_or_username', 'ann', { username: 'ann' }],
  ] as const)('sends %s %s as its own kind', (field, value, who) => {
    expect(accountRecoveryIdentifier(field, value)).toEqual(who);
  });
});

describe('how to prove it', () => {
  it('always takes a token, and only the ways the app offers', () => {
    expect(stateOf({ kind: 'how' }).view.options).toEqual(['email_code', 'recovery_code', 'admin_request', 'admin_token']);
    const none = settings([passkey]);
    expect(stateOf({ kind: 'how' }, {}, { appSettings: none }).view.options).toEqual(['admin_token']);
  });

  it('leaves out a way this version does not know', () => {
    const appSettings = settings([passkey], ['video_call', 'email_code']);
    expect(stateOf({ kind: 'how' }, {}, { appSettings }).view.options).toEqual(['email_code', 'admin_token']);
  });

  it('marks the pressed way only while it is sent', () => {
    expect(stateOf({ kind: 'how' }, { busy: 'check' }, { picked: 'email_code' }).view.busyOption).toBe('email_code');
    expect(stateOf({ kind: 'how' }, {}, { picked: 'email_code' }).view.busyOption).toBeUndefined();
  });

  it('names a typed email address and no other login', () => {
    expect(stateOf(emailCode)).toMatchObject({
      message: 'If ann@example.com is the verified address of an account, a code is on its way. It works for 10 minutes.',
      length: 8,
      resend: { label: 'Send a new code', restartKey: 'r1' },
    });
    expect(stateOf(emailCode, { who: { phone: '+14155550123' } }).message).toBe(
      'If this account has a verified email address, a code is on its way. It works for 10 minutes.',
    );
  });

  it('locks the code while it is checked, and every button while a new one is sent', () => {
    expect(stateOf(emailCode, { busy: 'check' })).toMatchObject({ busy: true, resend: { busy: false } });
    expect(stateOf(emailCode, { busy: 'send' })).toMatchObject({
      busy: false,
      resend: { busy: true, locksStep: true },
    });
  });
});

describe('a code', () => {
  it('goes on only when something is typed', () => {
    const empty = { code: '  ' };
    expect(stateOf({ kind: 'token' }, {}, empty).canSubmit).toBe(false);
    expect(stateOf({ kind: 'token' }, {}, { code: 'TOKEN' }).canSubmit).toBe(true);
  });

  it('of an authenticator may have any length from 6', () => {
    const phase: AccountRecoveryPhase = { kind: 'second-factor-code', factors: [totp], factor: totp };
    expect(stateOf(phase, {}, { code: '12345' }).canSubmit).toBe(false);
    expect(stateOf(phase, {}, { code: '123456' })).toMatchObject({ canSubmit: true, factor: { type: 'totp-any-length' } });
  });

  it('that was sent has the length the server said', () => {
    const sent = { challenge_id: 'c1', expires_in: 300, code_length: 6, sent_to: '+61*****12' };
    const phase: AccountRecoveryPhase = { kind: 'second-factor-code', factors: [sms], factor: sms, sent };
    expect(stateOf(phase, {}, { code: '123456' })).toMatchObject({
      label: 'Code sent to +61*****12',
      factor: { type: 'sent', digits: 6 },
      resend: { restartKey: 'c1' },
      canSubmit: true,
    });
    expect(stateOf(phase, {}, { code: '12345' }).canSubmit).toBe(false);
  });
});

describe('the second factor', () => {
  it("lists the person's factors in the server's order", () => {
    const factors = [sms, totp, { method: 'email_otp' } as const, { method: 'recovery_code' } as const];
    const recovery = recoveryAt({ kind: 'second-factor', factors });
    const { state } = getAccountRecoveryScreen(recovery, context());
    if (state.kind !== 'two-factor-methods') throw new Error(state.kind);
    expect(state.options).toEqual([
      { id: 'sms_otp', label: 'Text a code to +61*****12' },
      { id: 'totp', label: 'Authenticator app' },
      { id: 'email_otp', label: 'Email a code' },
      { id: 'recovery_codes', label: 'Recovery code' },
    ]);
    state.onSelect('recovery_codes');
    expect(recovery.chooseFactor).toHaveBeenCalledWith({ method: 'recovery_code' });
  });

  it('leaves out a factor this version does not know, and with none left only an administrator can help', () => {
    const unknown = { method: 'voice_call' } as unknown as AccountRecoverySecondFactor;
    expect(withKnownFactors({ kind: 'second-factor', factors: [unknown, sms] })).toEqual({
      kind: 'second-factor',
      factors: [sms],
    });
    expect(withKnownFactors({ kind: 'second-factor', factors: [unknown] })).toEqual({
      kind: 'admin-only',
      reason: 'no-factor',
    });
    expect(withKnownFactors(emailCode)).toBe(emailCode);
  });

  it('offers to ask an administrator only where the app takes requests', () => {
    const phase: AccountRecoveryPhase = { kind: 'admin-only', reason: 'no-factor' };
    expect(stateOf(phase).primaryAction.label).toBe('Ask an administrator');
    const withoutRequests = stateOf(phase, {}, { appSettings: settings([passkey], ['email_code']) });
    expect(withoutRequests.primaryAction).toBeUndefined();
    expect(withoutRequests.secondaryAction.label).toBe('Back to login');
  });
});

describe('the set-up on a login page whose passkey the app may not accept', () => {
  const setUp = (methods: ('passkey' | 'password')[], isPasskeyForThisPageOnly?: boolean) =>
    stateOf({ kind: 'set-up', methods, minutes: 10 }, {}, { isPasskeyForThisPageOnly }).view;

  it('offers only the password when there is one', () => {
    expect(setUp(['passkey', 'password'], true)).toMatchObject({ methods: ['password'] });
  });

  it('offers a passkey with a warning when there is no password', () => {
    expect(setUp(['passkey'], true)).toMatchObject({ methods: ['passkey'], passkeyWorks: 'this-page' });
  });

  it('offers both elsewhere, with no warning', () => {
    expect(setUp(['passkey', 'password'])).toMatchObject({ methods: ['passkey', 'password'], passkeyWorks: undefined });
  });
});

describe('the last page', () => {
  const done = (result: Partial<AccountRecoveryResult>, hadAuthenticator = false) =>
    stateOf({
      kind: 'done',
      result: { status: 'recovered', set_up: 'passkey', removed: [], ...result },
      hadAuthenticator,
    }).view;

  it('names the removed logins each once, and the providers it does not know only once', () => {
    const removed = ['google', 'password', 'passkey', 'passkey', 'security_key', 'facebook', 'google', 'oidc', 'corporate'];
    expect(done({ removed })).toMatchObject({
      removedLogins: ['passkey', 'security_key', 'password'],
      removedProviders: [{ name: 'Google' }, { name: 'Facebook' }, {}],
    });
    expect(done({ removed: ['password'] })).toMatchObject({ removedLogins: ['password'], removedProviders: [] });
    expect(done({ removed: [] })).toMatchObject({ removedLogins: [], removedProviders: [] });
  });

  it('counts the recovery codes that are left', () => {
    expect(done({ recovery_codes_left: 6 }).codesLeft).toBe(6);
    expect(done({ recovery_codes_left: 0 }).codesLeft).toBeUndefined();
  });

  it.each([
    ['password', true, 0, true],
    ['password', true, undefined, true],
    ['password', true, 2, false],
    ['password', false, 0, false],
    ['passkey', true, 0, false],
  ] as const)('set up %s, authenticator %s, %s codes: needs it %s', (set_up, had, recovery_codes_left, needs) => {
    expect(done({ set_up, recovery_codes_left }, had).needsAuthenticator).toBe(needs);
  });
});

it('ends with the login first when the new login may be saved', () => {
  const recovery = recoveryAt({ kind: 'ended', finishUnknown: true });
  const ctx = context();
  const { state } = getAccountRecoveryScreen(recovery, ctx);
  if (state.kind !== 'status') throw new Error(state.kind);
  expect(state.message).toBe('Try to log in with it first. If that does not work, start again.');
  state.primaryAction?.onClick();
  expect(ctx.onLeave).toHaveBeenCalledOnce();
  state.secondaryAction?.onClick();
  expect(recovery.startAgain).toHaveBeenCalledOnce();
});
