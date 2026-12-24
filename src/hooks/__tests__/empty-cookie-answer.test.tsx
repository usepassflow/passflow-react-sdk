import {
  PassflowEvent,
  useEmailCodeStep,
  useGoogleNative,
  useJoinInvite,
  usePasswordlessComplete,
  useResetPassword,
  useSignIn,
  useSignUp,
} from '@passflow/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  claims,
  credentials,
  json,
  noContent,
  observe,
  page,
  ready,
  refused,
  signIn,
  usePage,
} from '../../../tests/unit/support/cookie-page';
import { APP_ID, jwt } from '../../../tests/unit/support/handoff-harness';
import { appSettingsFixture } from '../../../tests/unit/support/passflow-fixtures';

const empty = { token_delivery: 'cookie', cookies: [], expires_in: 3600 };
const code = (challenge_id: string) => ({
  challenge_id,
  email_verification_required: true,
  message: 'We sent a code to r***@example.test.',
});
const codeError = "We couldn't verify the code. Go back and start again.";
const linkError = 'This verification request is no longer available. Start again to request a new link or code.';
const actions = [
  { name: 'password sign-in', path: '/auth/login', error: "We couldn't sign you in. Check your details and try again." },
  {
    name: 'passkey',
    path: '/auth/passkey/authenticate/complete',
    error: "We couldn't complete passkey sign-in. Try again or use another sign-in method.",
  },
  {
    name: 'security-key',
    path: '/auth/webauthn/authenticate/complete',
    error: "We couldn't complete security key sign-in. Try again or use another sign-in method.",
  },
  {
    name: 'Google picker',
    path: '/auth/federated/native/complete/google',
    error: "We couldn't sign you in with Google. Try again or use another sign-in method.",
  },
  {
    name: 'password sign-up',
    path: '/auth/register',
    error: "We couldn't create your account. Check the information you entered and try again.",
  },
  { name: 'new password', path: '/auth/password/change', error: "We couldn't save your password. Try again." },
  { name: 'check emailed code', path: '/auth/validate', error: codeError },
  { name: 'resend emailed code', path: '/auth/login', error: codeError },
  { name: 'passwordless code', path: '/auth/passwordless/complete', error: linkError },
  { name: 'passwordless link', path: '/auth/passwordless/complete', error: linkError },
  { name: 'invitation', path: '/user/tenant/join', error: "We couldn't accept this invitation. Try again." },
] as const;
type Action = (typeof actions)[number];
const pickerSettings = {
  auth_strategies: [...appSettingsFixture.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
  google: {
    client_id: 'client.apps.googleusercontent.com',
    fedcm_active_config_url: 'https://accounts.google.com/gsi/fedcm.json',
    fedcm_passive_config_url: 'https://accounts.google.com/gsi/fedcm/passive.json',
    token_delivery: 'cookie',
  },
};

// jsdom has no browser credential store. Supply just the responses a browser would
// give; the SDK still has to start and complete both ceremonies over HTTP.
function browserCredentials() {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('IdentityCredential', class {});
  vi.stubGlobal('PublicKeyCredential', class {});
  const nav = Object.create(navigator);
  const bytes = () => new Uint8Array([1, 2, 3]).buffer;
  const get = async (options: CredentialRequestOptions & { identity?: unknown }) => {
    if (options.identity) return { token: jwt({ ...claims(), nonce: 'nonce-1' }), isAutoSelected: false };
    return {
      type: 'public-key',
      id: 'AQID',
      rawId: bytes(),
      authenticatorAttachment: 'cross-platform',
      getClientExtensionResults: () => ({}),
      response: { authenticatorData: bytes(), clientDataJSON: bytes(), signature: bytes(), userHandle: null },
    };
  };
  Object.defineProperties(nav, {
    userAgentData: { value: { brands: [{ brand: 'Chromium', version: '132' }] } },
    credentials: { value: { get } },
  });
  vi.stubGlobal('navigator', nav);
}

function useActions() {
  const session = usePage();
  return {
    ...session,
    login: useSignIn(),
    register: useSignUp(),
    google: useGoogleNative(),
    reset: useResetPassword(),
    join: useJoinInvite(),
    passwordless: usePasswordlessComplete(),
    mail: useEmailCodeStep({ resend: () => session.core.signIn(credentials) }),
  };
}

function perform(name: Action['name'], hooks: ReturnType<typeof useActions>) {
  switch (name) {
    case 'password sign-in':
      return hooks.login.fetch(credentials, 'password');
    case 'passkey':
    case 'security-key':
      return hooks.login.fetch({ email: credentials.email, relying_party_id: location.hostname, scopes: ['openid'] }, name);
    case 'Google picker':
      return hooks.google.signIn();
    case 'password sign-up':
      return hooks.register.fetch({ user: credentials }, 'password');
    case 'new password':
      return hooks.reset.fetch(credentials.password, jwt({ ...claims(), type: 'password_reset' }));
    case 'check emailed code':
      return hooks.mail.verify('123456');
    case 'resend emailed code':
      return hooks.mail.resend();
    case 'passwordless code':
    case 'passwordless link':
      return hooks.passwordless.fetch({
        challenge_id: 'original',
        otp: '123456',
        challenge_type: name === 'passwordless code' ? 'otp' : 'magic_link',
      });
    case 'invitation':
      return hooks.join.fetch(
        jwt({
          ...claims(),
          type: 'invite',
          invite_id: 'invite',
          aud: [APP_ID],
          tenant_name: 'Workspace',
          passflow_tm: { team: { tenant_id: 'team', groups: {} } },
        }),
      );
  }
}

async function attempt(action: Action, step: object = {}) {
  const { name, path } = action;
  const net = page({
    provider: { url: location.origin, googleNative: true },
    settings: { security_keys: 'sign_in', ...(name === 'Google picker' ? pickerSettings : {}) },
  });
  browserCredentials();
  if (name === 'passkey' || name === 'security-key') {
    net.routes.set(path.replace('/complete', '/start'), {
      data: {
        challenge_id: 'credential',
        publicKey: {
          challenge: 'dGVzdC1wYXNza2V5LWNoYWxsZW5nZQ',
          rpId: location.hostname,
          userVerification: 'preferred',
          allowCredentials: [{ type: 'public-key', id: 'AQID', transports: ['usb'] }],
          timeout: 60000,
        },
      },
    });
  }
  net.routes.set('/auth/federated/native/start/google', {
    data: { challenge_id: 'native-1', nonce: 'nonce-1', expires_in: 600 },
  });
  const { result } = renderHook(useActions, { wrapper: net.Provider });
  const core = name === 'invitation' ? await signIn(result) : await ready(result);
  if (name === 'Google picker') await waitFor(() => expect(result.current.google.available).toBe(true));
  if (name === 'check emailed code' || name === 'resend emailed code') {
    act(() => {
      expect(result.current.mail.enter(code('original'))).toBe(true);
    });
  }
  const { events } = observe(core);
  net.routes.set(path, { data: { ...empty, ...step } });
  let answer: unknown;
  await act(async () => {
    answer = await perform(name, result.current);
  });

  // In particular, a failed browser prompt or missing fixture cannot pass a copy-only assertion.
  expect(net.calls(path)).toHaveLength(1);
  expect(events).not.toContain(PassflowEvent.SignIn);
  expect(net.navigations).toEqual([]);
  expect(result.current.auth.isSignedIn).toBe(name === 'invitation');
  expect(core.isAuthenticated()).toBe(name === 'invitation');
  return { answer, hooks: result.current };
}

describe('An empty cookie list with no next step', () => {
  it.each(actions)('$name reports the action error instead of a successful ending', async (action) => {
    const { answer, hooks } = await attempt(action);
    const { error } = action;
    switch (action.name) {
      case 'password sign-in':
      case 'passkey':
      case 'security-key':
      case 'password sign-up': {
        const form = action.name === 'password sign-up' ? hooks.register : hooks.login;
        expect(answer).toBe(false);
        expect(form.isError).toBe(true);
        expect(form.error?.message).toBe(error);
        expect(form.readError()?.message).toBe(error);
        expect(form.emailCode.step.kind).toBe('none');
        break;
      }
      case 'Google picker':
        expect(answer).toMatchObject({ status: 'failed', error: { message: error } });
        break;
      case 'new password':
        expect(answer).toBe(false);
        expect(hooks.reset).toMatchObject({ isError: true, error });
        break;
      case 'check emailed code':
      case 'resend emailed code':
        expect(answer).toBeNull();
        expect(hooks.mail.error).toBe(error);
        expect(hooks.mail.step).toMatchObject({ kind: 'code', challengeId: 'original' });
        break;
      case 'passwordless code':
      case 'passwordless link':
        expect(answer).toBeNull();
        expect(hooks.passwordless).toMatchObject({ isError: true, error });
        expect(hooks.passwordless.readError()).toBe(error);
        break;
      case 'invitation':
        expect(answer).toBeNull();
        expect(hooks.join).toMatchObject({ isError: true, error });
    }
  });
});

describe('An empty cookie list that names the next step', () => {
  it.each(actions)('$name leaves the second factor pending', async (action) => {
    const tfa_token = jwt({ ...claims(), type: '2fa', challenge_id: 'factor' });
    const { answer, hooks } = await attempt(action, { tfa_token, challenge_id: 'factor' });
    switch (action.name) {
      case 'Google picker':
        expect(answer).toMatchObject({ status: 'two-factor-required', answer: { tfa_token } });
        break;
      case 'password sign-in':
      case 'passkey':
      case 'security-key':
      case 'password sign-up':
        expect(answer).toBe('two-factor-required');
        expect(hooks.core.isTwoFactorVerificationRequired()).toBe(true);
        break;
      case 'new password':
        expect(hooks.reset.isError).toBe(false);
        expect(hooks.core.isTwoFactorVerificationRequired()).toBe(true);
        break;
      default:
        // A hook forwarding an answer must expose the factor to its caller.
        expect(answer).toMatchObject({ tfa_token });
    }
  });

  it.each(actions)('$name never finishes sign-in while an emailed code is owed', async (action) => {
    const next = code('new-code');
    const { answer, hooks } = await attempt(action, next);
    const expected = { kind: 'code', challengeId: 'new-code' };
    switch (action.name) {
      case 'Google picker':
        expect(answer).toMatchObject({ status: 'email-code-required', answer: next });
        break;
      case 'password sign-in':
      case 'passkey':
      case 'security-key':
      case 'password sign-up':
      case 'new password': {
        const form =
          action.name === 'password sign-up' ? hooks.register : action.name === 'new password' ? hooks.reset : hooks.login;
        expect(answer).toBe(false);
        expect(form.isError).toBe(false);
        expect(form.emailCode.step).toMatchObject(expected);
        break;
      }
      case 'resend emailed code':
        expect(answer).toBeNull();
        expect(hooks.mail.step).toMatchObject(expected);
        expect(hooks.mail.error).toBeNull();
        break;
      case 'check emailed code':
        if (answer === null) expect(hooks.mail.step).toMatchObject(expected);
        else expect(answer).toMatchObject(next);
        expect(hooks.mail.error).toBeNull();
        break;
      case 'passwordless code':
      case 'passwordless link':
        // The server never owes this step here: a failure, not a sign-in.
        expect(answer).toBeNull();
        expect(hooks.passwordless.isError).toBe(true);
        break;
      default:
        expect(answer).toMatchObject(next);
    }
  });
});

describe('Sessions owned outside cookie delivery', () => {
  it('accepts a hosted-session answer even when it also carries an empty cookie list', async () => {
    const net = page({ provider: { url: location.origin, hostedSession: true } });
    const info = '/auth/session/info';
    net.routes.set(info, refused(401, 'error.api.hosted_session.required'));
    net.routes.set('/auth/login', { data: { ...empty, hosted_session: true, sign_in_method: 'password' } });
    const { result } = renderHook(() => ({ ...usePage(), form: useSignIn() }), { wrapper: net.Provider });
    await ready(result);
    await waitFor(() => expect(result.current.auth.isSessionLoading).toBe(false));
    const now = Math.floor(Date.now() / 1000);
    net.routes.set(info, { data: { sub: 'reader', acr: '1', auth_time: now, expires_at: now + 3600, app_id: APP_ID } });
    await act(async () => {
      expect(await result.current.form.fetch(credentials, 'password')).toBe('signed-in');
    });
    expect(result.current.auth.isSignedIn).toBe(true);
    expect(result.current.form.error).toBeNull();
  });

  it('accepts a BFF handoff even when the response also carries an empty cookie list', async () => {
    const callbackUrl = '/api/auth/callback';
    const net = page({ provider: { tokenExchange: { enabled: true, callbackUrl } } });
    const tokens = json();
    net.routes.set('/auth/login', { data: { ...tokens, ...empty } });
    net.routes.set(callbackUrl, noContent);
    const { result } = renderHook(() => ({ ...usePage(), form: useSignIn() }), { wrapper: net.Provider });
    await ready(result);
    await act(async () => {
      expect(await result.current.form.fetch(credentials, 'password')).toBe('signed-in');
    });
    expect(net.calls(callbackUrl)).toHaveLength(1);
    expect(net.calls(callbackUrl)[0]!.body).toMatchObject({ access_token: tokens.access_token });
    expect(result.current.form.error).toBeNull();
  });
});
