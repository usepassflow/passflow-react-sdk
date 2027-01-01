// @vitest-environment jsdom
import { PassflowEvent, useAccountRecovery } from '@passflow/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { credentials, deferred, observe, page, ready, refused, signIn, usePage } from './support/cookie-page';

const prefix = '/auth/recovery/';
const email = credentials.email;
const code = 'ABCD-EFGH';
const password = credentials.password;
const session = 'recovery-test-session';
const ended = refused(401, 'error.recovery.session.ended');
const incomplete = refused(500, 'error.recovery.incomplete');
const invalid = refused(401, 'error.recovery.proof.invalid');

const setupReply = (...set_up: ('passkey' | 'password')[]) => ({
  data: { next: 'set_up', set_up, expires_in: 600, recovery_session: session },
});
const factorReply = (...second_factors: { method: string; sent_to?: string }[]) => ({
  data: { next: 'second_factor', second_factors, expires_in: 600, recovery_session: session },
});
const recovered = { status: 'recovered', set_up: 'password', removed: ['password', 'google'], recovery_codes_left: 3 };
const lost = () => {
  throw new TypeError('Network connection lost');
};

async function mount(options?: Parameters<typeof useAccountRecovery>[0]) {
  const net = page({
    path: '/web/recovery?state=from-the-app',
    settings: { recovery: { methods: ['email_code', 'recovery_code', 'admin_request'] } },
  });
  const { result } = renderHook(() => ({ ...usePage(), recovery: useAccountRecovery(options) }), {
    wrapper: net.Provider,
  });
  const core = await ready(result);
  return {
    net,
    result,
    core,
    recovery: () => result.current.recovery,
    calls: (path: string) => net.calls(prefix + path),
    posts: () => net.requests.filter(({ path }) => path.startsWith(prefix)).map(({ path }) => path.slice(prefix.length)),
  };
}
type Harness = Awaited<ReturnType<typeof mount>>;

function identify(h: Harness, who: Parameters<ReturnType<typeof useAccountRecovery>['identify']>[0] = { email }) {
  act(() => h.recovery().identify(who));
}

async function openCode(h: Harness) {
  identify(h);
  await act(() => h.recovery().chooseProof('recovery_code'));
}

async function reachSetup(h: Harness, ...methods: ('passkey' | 'password')[]) {
  h.net.routes.set(prefix + 'verify', setupReply(...methods));
  await openCode(h);
  await act(() => h.recovery().submitProof(code));
  expect(h.recovery().phase).toEqual({ kind: 'set-up', methods, minutes: 10 });
}

async function openNewPassword(h: Harness) {
  await reachSetup(h, 'password');
  act(() => h.recovery().openPassword());
  expect(h.recovery().phase.kind).toBe('password');
}

function expectOnePost(h: Harness, path: string, body: object) {
  expect(h.calls(path)).toMatchObject([{ method: 'POST', body }]);
}

function factor(h: Harness) {
  const phase = h.recovery().phase;
  if (phase.kind !== 'second-factor' || phase.factors.length !== 1) {
    throw new Error('Expected a single second factor');
  }
  return phase.factors[0]!;
}

it('REQ-4 prefills the linked hook but does not verify until submitted', async () => {
  const h = await mount({ link: { token: code, userId: 'linked-user' } });
  h.net.routes.set(prefix + 'verify', setupReply('password'));

  expect(h.recovery().phase).toEqual({ kind: 'token', token: code });
  expect(h.recovery().who).toEqual({ user_id: 'linked-user' });
  expect(h.posts()).toEqual([]);

  await act(() => h.recovery().submitProof(code));

  expectOnePost(h, 'verify', { method: 'admin_token', code, user_id: 'linked-user' });
  expect(h.recovery().phase.kind).toBe('set-up');
});

it('REQ-6 verifies against the replacement email challenge after resending', async () => {
  const h = await mount();
  h.net.routes.set(prefix + 'start', { data: { recovery_id: 'original', code_length: 6, expires_in: 600 } });
  h.net.routes.set(prefix + 'verify', setupReply('password'));
  identify(h);
  await act(() => h.recovery().chooseProof('email_code'));
  expect(h.recovery().phase).toEqual({ kind: 'email-code', recoveryId: 'original', codeLength: 6, minutes: 10 });

  h.net.routes.set(prefix + 'start', { data: { recovery_id: 'replacement', code_length: 8, expires_in: 600 } });
  await act(() => h.recovery().resendEmailCode());

  expect(h.recovery().phase).toEqual({ kind: 'email-code', recoveryId: 'replacement', codeLength: 8, minutes: 10 });
  expect(h.calls('start')).toMatchObject([
    { method: 'POST', body: { email } },
    { method: 'POST', body: { email } },
  ]);
  await act(() => h.recovery().submitProof('01234567'));
  expectOnePost(h, 'verify', { method: 'email_code', recovery_id: 'replacement', code: '01234567' });
});

it('REQ-5 verifies a saved recovery code with the typed username', async () => {
  const h = await mount();
  h.net.routes.set(prefix + 'verify', setupReply('password'));
  identify(h, { username: 'reader' });
  await act(() => h.recovery().chooseProof('recovery_code'));
  expect(h.recovery().phase.kind).toBe('recovery-code');
  expect(h.posts()).toEqual([]);

  await act(() => h.recovery().submitProof('abcd-efgh'));

  expectOnePost(h, 'verify', { method: 'recovery_code', code, username: 'reader' });
  expect(h.recovery().phase.kind).toBe('set-up');
});

it.each([
  {
    label: 'one owed factor',
    reply: factorReply({ method: 'totp' }),
    phase: { kind: 'second-factor', factors: [{ method: 'totp' }] },
  },
  { label: 'no answerable factor', reply: factorReply(), phase: { kind: 'admin-only', reason: 'no-factor' } },
  { label: 'setup', reply: setupReply('passkey'), phase: { kind: 'set-up', methods: ['passkey'], minutes: 10 } },
  { label: 'no allowed setup', reply: { data: { next: 'admin' } }, phase: { kind: 'admin-only', reason: 'no-login' } },
])('REQ-8 maps $label to the matching phase', async ({ reply, phase }) => {
  const h = await mount();
  h.net.routes.set(prefix + 'verify', reply);
  await openCode(h);
  await act(() => h.recovery().submitProof(code));
  expect(h.recovery().phase).toMatchObject(phase);
});

it('REQ-9 replaces the SMS challenge when the code is resent', async () => {
  const h = await mount();
  const sent_to = '+61*****12';
  h.net.routes.set(prefix + 'verify', factorReply({ method: 'sms_otp', sent_to }));
  h.net.routes.set(prefix + 'second-factor/send', {
    data: { method: 'sms_otp', sent_to, challenge_id: 'sms-original', code_length: 6 },
  });
  h.net.routes.set(prefix + 'second-factor/verify', setupReply('password'));
  await openCode(h);
  await act(() => h.recovery().submitProof(code));
  const sms = factor(h);
  await act(() => h.recovery().chooseFactor(sms));
  expect(h.recovery().phase).toMatchObject({
    kind: 'second-factor-code',
    sent: { challenge_id: 'sms-original', code_length: 6 },
  });

  h.net.routes.set(prefix + 'second-factor/send', {
    data: { method: 'sms_otp', sent_to, challenge_id: 'sms-replacement', code_length: 6 },
  });
  await act(() => h.recovery().resendFactorCode());
  await act(() => h.recovery().submitFactor('012345'));

  expect(h.calls('second-factor/send')).toMatchObject([
    { method: 'POST', body: { method: 'sms_otp' } },
    { method: 'POST', body: { method: 'sms_otp' } },
  ]);
  expectOnePost(h, 'second-factor/verify', { method: 'sms_otp', code: '012345', challenge_id: 'sms-replacement' });
  expect(h.recovery().phase.kind).toBe('set-up');
});

it.each([
  { method: 'totp', value: '01234567' },
  { method: 'recovery_code', value: code },
])('REQ-9 verifies $method directly without a code send', async ({ method, value }) => {
  const h = await mount();
  h.net.routes.set(prefix + 'verify', factorReply({ method }));
  h.net.routes.set(prefix + 'second-factor/verify', setupReply('passkey'));
  await openCode(h);
  await act(() => h.recovery().submitProof(code));
  const selected = factor(h);

  await act(() => h.recovery().chooseFactor(selected));
  await act(() => h.recovery().submitFactor(value));

  expect(h.posts()).toEqual(['verify', 'second-factor/verify']);
  expectOnePost(h, 'second-factor/verify', { method, code: value });
  expect(h.recovery().phase.kind).toBe('set-up');
});

it('REQ-9 keeps the factor step usable after a wrong second proof', async () => {
  const h = await mount();
  h.net.routes.set(prefix + 'verify', factorReply({ method: 'totp' }));
  h.net.routes.set(prefix + 'second-factor/verify', invalid);
  await openCode(h);
  await act(() => h.recovery().submitProof(code));
  const selected = factor(h);
  await act(() => h.recovery().chooseFactor(selected));

  await act(() => h.recovery().submitFactor('00000000'));

  expect(h.recovery().phase).toMatchObject({ kind: 'second-factor-code', factor: selected });
  expect(h.recovery().error).toBe('That code is wrong or no longer works.');
  h.net.routes.set(prefix + 'second-factor/verify', setupReply('password'));
  await act(() => h.recovery().submitFactor('01234567'));
  expect(h.recovery().phase.kind).toBe('set-up');
  expect(h.recovery().error).toBeNull();
});

it('REQ-11 exposes a successful password result without signing anyone in', async () => {
  const h = await mount();
  h.net.routes.set(prefix + 'password', { data: recovered });
  await openNewPassword(h);
  const events = observe(h.core);
  try {
    await act(() => h.recovery().setPassword(password));

    expect(h.recovery().phase).toMatchObject({ kind: 'done', result: recovered });
    expect(h.result.current.auth.isSignedIn).toBe(false);
    expect(h.core.isAuthenticated()).toBe(false);
    expect(h.net.calls('/auth/login')).toEqual([]);
    expect(events.events).not.toContain(PassflowEvent.SignIn);
  } finally {
    events.stop();
  }
});

it('REQ-11 does not replace or sign out an already stored session during recovery', async () => {
  const h = await mount();
  await signIn(h.result);
  h.net.routes.set(prefix + 'password', { data: recovered });
  await openNewPassword(h);
  const events = observe(h.core);
  try {
    await act(() => h.recovery().setPassword(password));

    expect(h.recovery().phase.kind).toBe('done');
    expect(h.core.isAuthenticated()).toBe(true);
    expect(h.result.current.auth.isSignedIn).toBe(true);
    expect(h.net.calls('/auth/login')).toHaveLength(1);
    expect(events.events).not.toContain(PassflowEvent.SignIn);
    expect(events.events).not.toContain(PassflowEvent.SignOut);
  } finally {
    events.stop();
  }
});

it.each([
  { label: 'invalid proof', reply: invalid, message: 'That code is wrong or no longer works.' },
  {
    label: 'unavailable method',
    reply: refused(400, 'error.recovery.not_offered'),
    message: 'This service does not offer this way to recover an account.',
  },
  { label: 'unknown refusal', reply: refused(400, 'error.test.unknown'), message: 'Something went wrong. Try again later.' },
])('REQ-14 a $label shows safe copy and keeps the proof step', async ({ reply, message }) => {
  const h = await mount();
  h.net.routes.set(prefix + 'verify', reply);
  await openCode(h);

  await act(() => h.recovery().submitProof(code));

  expect(h.recovery().phase.kind).toBe('recovery-code');
  expect(h.recovery().error).toBe(message);
  expect(h.recovery().error).not.toContain('Private diagnostic');
});

function mockNativePrompt(create: () => Promise<Credential | null>) {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal(
    'PublicKeyCredential',
    class PublicKeyCredential {
      static async isUserVerifyingPlatformAuthenticatorAvailable() {
        return true;
      }
      static async isConditionalMediationAvailable() {
        return false;
      }
    },
  );
  const browser = navigator;
  vi.stubGlobal(
    'navigator',
    new Proxy(browser, {
      get(target, property) {
        if (property === 'credentials') return { create };
        return Reflect.get(target, property, target);
      },
    }),
  );
}

it('REQ-14 an explicitly unverified passkey leaves setup available', async () => {
  const h = await mount();
  mockNativePrompt(async () => null);
  await reachSetup(h, 'passkey');
  h.net.routes.set(prefix + 'passkey/start', refused(400, 'error.recovery.passkey_not_verified'));

  await act(() => h.recovery().createPasskey());

  expect(h.recovery().phase.kind).toBe('set-up');
  expect(h.recovery().error).toBe(
    'This passkey did not check that it is you. Create one that asks for your fingerprint, face or PIN.',
  );
});

it('REQ-15 marks the outcome unknown when a lost password answer is followed by Ended', async () => {
  const h = await mount();
  await openNewPassword(h);
  h.net.routes.set(prefix + 'password', lost);

  await act(() => h.recovery().setPassword(password));

  expect(h.recovery().phase.kind).toBe('password');
  expect(h.calls('password')).toHaveLength(1);
  h.net.routes.set(prefix + 'password', ended);
  await act(() => h.recovery().setPassword(password));

  expect(h.calls('password')).toHaveLength(2);
  expect(h.recovery().phase).toEqual({ kind: 'ended', finishUnknown: true });
});

it('REQ-15 a definite password refusal does not mark a subsequent ended answer unknown', async () => {
  const h = await mount();
  await openNewPassword(h);
  h.net.routes.set(prefix + 'password', refused(400, 'error.test.definite_refusal'));

  await act(() => h.recovery().setPassword(password));
  expect(h.recovery().phase.kind).toBe('password');
  h.net.routes.set(prefix + 'password', ended);
  await act(() => h.recovery().setPassword(password));

  expect(h.recovery().phase).toEqual({ kind: 'ended', finishUnknown: false });
});

it('REQ-15 Start again clears uncertainty before a separate recovery ends', async () => {
  const h = await mount();
  await openNewPassword(h);
  h.net.routes.set(prefix + 'password', lost);
  await act(() => h.recovery().setPassword(password));

  act(() => h.recovery().startAgain());

  expect(h.recovery().phase.kind).toBe('who');
  expect(h.recovery().who).toBeNull();
  await openNewPassword(h);
  h.net.routes.set(prefix + 'password', ended);
  await act(() => h.recovery().setPassword(password));
  expect(h.recovery().phase).toEqual({ kind: 'ended', finishUnknown: false });
});

it('REQ-16 ignores a first proof that answers after cancellation', async () => {
  const h = await mount();
  const reply = deferred<ReturnType<typeof setupReply>>();
  h.net.routes.set(prefix + 'verify', reply.promise);
  await openCode(h);
  let submission: Promise<void> | undefined;
  act(() => {
    submission = h.recovery().submitProof(code);
  });
  await waitFor(() => expect(h.calls('verify')).toHaveLength(1));

  act(() => h.recovery().cancel());
  const cancelledPhase = h.recovery().phase;
  await act(async () => {
    reply.resolve(setupReply('password'));
    await submission;
  });

  expect(h.recovery().phase).toEqual(cancelledPhase);
  expect(h.recovery().error).toBeNull();
});

it('REQ-16 ignores a cancelled passkey prompt that later closes', async () => {
  const h = await mount();
  let entered = false;
  const close = deferred<void>();
  mockNativePrompt(async () => {
    entered = true;
    await close.promise;
    throw new DOMException('Prompt closed', 'NotAllowedError');
  });
  h.net.routes.set(prefix + 'passkey/start', {
    data: {
      challenge_id: 'passkey-start',
      publicKey: {
        challenge: 'AQID',
        rp: { id: location.hostname, name: 'Test App' },
        user: { id: 'AQ', name: email, displayName: email },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      },
    },
  });
  await reachSetup(h, 'passkey');
  let submission: Promise<void> | undefined;
  act(() => {
    submission = h.recovery().createPasskey();
  });
  // Wait until the native prompt is actually open, then cancel the recovery before it settles.
  await waitFor(() => expect(entered).toBe(true));
  act(() => h.recovery().cancel());
  const cancelledPhase = h.recovery().phase;
  await act(async () => {
    close.resolve();
    await submission;
  });

  expect(h.recovery().phase).toEqual(cancelledPhase);
  expect(h.recovery().phase.kind).not.toBe('ended');
  expect(h.recovery().error).toBeNull();
  expect(h.calls('passkey/complete')).toEqual([]);
});

it('REQ-13 maps incomplete to its own terminal phase even though the status is 500', async () => {
  const h = await mount();
  await openNewPassword(h);
  h.net.routes.set(prefix + 'password', incomplete);
  await act(() => h.recovery().setPassword(password));
  expect(h.recovery().phase).toEqual({ kind: 'incomplete' });
  expect(h.result.current.auth.isSignedIn).toBe(false);
});

it('REQ-16 does not show Ended when a cancelled passkey request receives an ended refusal', async () => {
  const h = await mount();
  mockNativePrompt(async () => null);
  const reply = deferred<typeof ended>();
  h.net.routes.set(prefix + 'passkey/start', reply.promise);
  await reachSetup(h, 'passkey');

  let submission: Promise<void> | undefined;
  act(() => {
    submission = h.recovery().createPasskey();
  });
  await waitFor(() => expect(h.calls('passkey/start')).toHaveLength(1));
  act(() => h.recovery().cancel());
  const cancelledPhase = h.recovery().phase;
  await act(async () => {
    reply.resolve(ended);
    await submission;
  });

  expect(h.recovery().phase).toEqual(cancelledPhase);
  expect(h.recovery().phase.kind).not.toBe('ended');
  expect(h.recovery().error).toBeNull();
  expect(h.calls('passkey/complete')).toEqual([]);
});
