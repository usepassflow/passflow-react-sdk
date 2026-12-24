import { usePushEnrolment, useUpgrade } from '@passflow/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import {
  api,
  type Call,
  cookie,
  deferred,
  expectSessionRequest,
  json,
  noContent,
  originId,
  page,
  type Reply,
  refused,
  setupText,
  signIn,
  usePage,
} from '../../../tests/unit/support/cookie-page';

const refresh = '/auth/refresh';
const challenge = '/auth/device/challenge';
const push = '/user/device/push';
const registered = [`POST ${challenge}`, `PUT ${push}`];
const refreshPost = `POST ${refresh}`;
const recovered = [...registered, refreshPost, ...registered];
const expired = {
  status: 401,
  data: { error: { id: 'error.api.request.token.invalid', message: 'Access expired', status: 401 } },
};
const generalFailure = "We couldn't turn on sign-in approvals.";

function browser() {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  vi.stubGlobal('isSecureContext', true);
  const permission = deferred<NotificationPermission>();
  let asked = false;
  const notification = {
    permission: 'default',
    requestPermission() {
      asked = true;
      return permission.promise;
    },
  };
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  const data = { endpoint: 'https://push.example/device', keys: { auth: 'auth', p256dh: 'key' } };
  const registration = {
    active: { state: 'activated' },
    pushManager: {
      getSubscription: async () => null,
      subscribe: async () => ({ ...data, toJSON: () => data, unsubscribe: async () => true }),
    },
  };
  const nav = Object.create(navigator);
  Object.defineProperty(nav, 'serviceWorker', {
    value: {
      getRegistration: async () => registration,
      register: async () => registration,
      ready: Promise.resolve(registration),
    },
  });
  vi.stubGlobal('navigator', nav);
  return {
    asked: () => asked,
    allow() {
      notification.permission = 'granted';
      permission.resolve('granted');
    },
  };
}

async function setup(mode: 'cookie' | 'json_body' = 'cookie', cookies = ['access', 'refresh']) {
  const net = page({
    settings: { token_delivery: mode, push: { webpush_vapid_public_key: 'AQID' } },
    provider: { deviceKey: true, upgrade: { renderDialog: () => null } },
  });
  const permission = browser();
  const tokens = json();
  const grant = mode === 'cookie' ? { ...cookie('1'), cookies } : tokens;
  // Supply the refresh challenge so signing a refresh needs no device-challenge round trip.
  const refresh_challenge = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  net.routes.set('/auth/login', { data: { ...grant, refresh_challenge } });
  net.routes.set('/user/device/key', { status: 201, data: {} });
  net.routes.set(challenge, { data: { challenge: 'key-enrolment' } });
  net.routes.set('/v2/user/2fa/trusted-devices', { data: { devices: [] } });
  net.routes.set('/v2/user/2fa/methods', {
    data: { registered_methods: [{ method: 'totp', reaches_acr_max: '2', requires_prepare: false }], total_count: 1 },
  });
  net.routes.set('/user/2fa/status', { data: { enabled: true, totp_digits: 6 } });
  net.routes.set(refresh, ({ body }) => ({
    data: { ...cookie(body && typeof body === 'object' && 'upgrade' in body ? '2' : '1'), refresh_challenge },
  }));
  net.routes.set(push, noContent);
  const { result } = renderHook(
    () => ({
      ...usePage(),
      ...usePushEnrolment('/worker.js'),
      upgrade: useUpgrade(),
    }),
    { wrapper: net.Provider },
  );
  const core = await signIn(result);
  await act(async () => {
    await core.enrolDeviceKey();
  });
  await waitFor(() => expect(result.current.status.kind).toBe('idle'));

  // Only requests initiated by turning on approvals count; enrolment has its own challenge.
  net.requests.length = 0;
  net.routes.set(challenge, () => ({ data: { challenge: `push-${net.calls(challenge).length}` } }));
  const trace = () =>
    net.requests.filter((r) => [refresh, challenge, push].includes(r.path)).map((r) => `${r.method} ${r.path}`);
  async function turnOn() {
    act(() => result.current.turnOn());
    await waitFor(() => expect(permission.asked()).toBe(true));
    expect(trace()).toEqual([]);
    await act(async () => {
      permission.allow();
    });
  }
  const enrolled = () => waitFor(() => expect(result.current.status.kind).toBe('enrolled'));

  function expectEnrolments(count: number) {
    expect(net.calls(challenge)).toHaveLength(count);
    expect(net.calls(push)).toHaveLength(count);
    for (const [index, request] of net.calls(push).entries()) {
      expect(net.calls(challenge)[index]!.origin).toBe(api);
      expectProof(request, `push-${index + 1}`);
      if (mode === 'cookie') {
        expectSessionRequest(request);
      } else {
        expect(request.origin).toBe(api);
        expect(request.headers.get('Authorization')).toBe(`Bearer ${tokens.access_token}`);
        expect(request.headers.has('X-Passflow-CSRF')).toBe(false);
      }
    }
  }

  function expectRefreshes(count: number) {
    expect(net.calls(refresh)).toHaveLength(count);
    for (const request of net.calls(refresh)) {
      expectSessionRequest(request);
      expect(request.body).toEqual({});
    }
  }

  return { net, result, trace, turnOn, enrolled, expectEnrolments, expectRefreshes };
}

function expectProof(request: Call, jti: string) {
  const { proof } = request.body as { proof: string };
  expect(proof).toMatch(/^[^.]+\.[^.]+\.[^.]+$/);
  const payload = Buffer.from(proof.split('.')[1]!, 'base64url').toString();
  expect(JSON.parse(payload)).toMatchObject({ use: 'push_enrol', jti });
}

describe('Turning on sign-in approvals', () => {
  it.each([{ cookies: ['access'] }, { cookies: ['access', 'refresh'] }])(
    'enrols after permission without refreshing a working session ($cookies)',
    async ({ cookies }) => {
      const { turnOn, trace, enrolled, expectEnrolments } = await setup('cookie', cookies);
      await turnOn();
      await enrolled();
      expect(trace()).toEqual(registered);
      expectEnrolments(1);
    },
  );

  it('waits for PUT 401, refreshes once and enrols again with a fresh proof per click', async () => {
    const { net, result, turnOn, trace, enrolled, expectEnrolments, expectRefreshes } = await setup();
    const firstPut = deferred<Reply>();
    const gate = deferred<Reply>();
    net.routes.set(push, firstPut.promise);
    net.routes.set(refresh, gate.promise);
    await turnOn();
    await waitFor(() => expect(trace()).toEqual(registered));
    expectEnrolments(1);

    net.routes.set(push, noContent);
    await act(async () => {
      firstPut.resolve(expired);
    });
    await waitFor(() => expect(trace()).toEqual([...registered, refreshPost]));
    expectRefreshes(1);
    await act(async () => {
      gate.resolve({ data: { ...cookie(), refresh_challenge: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA' } });
    });
    await enrolled();
    expect(trace()).toEqual(recovered);
    expectEnrolments(2);

    // "Set up again" is a new click with its own refresh allowance.
    net.routes.set(push, () => (net.calls(push).length === 3 ? expired : noContent));
    act(() => result.current.turnOn());
    await waitFor(() => expect(net.calls(push)).toHaveLength(4));
    await enrolled();
    expect(trace()).toEqual([...recovered, ...recovered]);
    expectRefreshes(2);
    expectEnrolments(4);
  });

  it('stops with a retryable general failure when the second PUT also answers 401', async () => {
    const { net, result, turnOn, trace, expectEnrolments, expectRefreshes } = await setup();
    net.routes.set(push, () => (net.calls(push).length <= 2 ? expired : noContent));
    await turnOn();
    await waitFor(() =>
      expect(result.current.status).toMatchObject({
        kind: 'error',
        message: generalFailure,
        canRetry: true,
      }),
    );
    expect(trace()).toEqual(recovered);
    expectRefreshes(1);
    expectEnrolments(2);
  });

  it('uses a JSON access token for the signed PUT without refreshing', async () => {
    const { turnOn, trace, enrolled, expectEnrolments } = await setup('json_body');
    await turnOn();
    await enrolled();
    expect(trace()).toEqual(registered);
    expectEnrolments(1);
  });

  it('does not start cookie recovery when a JSON bearer PUT answers 401', async () => {
    const { net, result, turnOn, trace, expectEnrolments } = await setup('json_body');
    net.routes.set(push, expired);
    await turnOn();
    await waitFor(() => expect(result.current.status.kind).toBe('error'));
    expect(trace()).toEqual(registered);
    expectEnrolments(1);
  });

  it('repeats only the challenge and signed PUT after the step-up commit', async () => {
    const { net, result, turnOn, trace, enrolled, expectEnrolments } = await setup();
    net.routes.set(push, () =>
      net.calls(push).length === 1
        ? {
            ...refused(403, 'error.2fa.push.step_up_required'),
            headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=90' },
          }
        : noContent,
    );
    await turnOn();
    await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
    expect(trace()).toEqual(registered);
    act(() => result.current.upgrade.selectFactor('totp'));
    await act(async () => {
      await result.current.upgrade.submit('123456');
    });
    await enrolled();

    expect(trace()).toEqual([...registered, refreshPost, ...registered]);
    const commit = net.calls(refresh)[0]!;
    expectSessionRequest(commit);
    expect(commit.body).toMatchObject({ upgrade: expect.any(Object) });
    expectEnrolments(2);
  });

  it.each([
    { reason: 'unlisted origin', response: refused(403, originId), message: setupText, canRetry: false },
    { reason: 'server failure', response: refused(500), message: generalFailure, canRetry: true },
  ])('stops after PUT 401 and a failed refresh: $reason', async ({ response, message, canRetry }) => {
    const { net, result, trace, turnOn, expectEnrolments, expectRefreshes } = await setup();
    net.routes.set(push, expired);
    net.routes.set(refresh, response);
    await turnOn();
    await waitFor(() => expect(result.current.status).toMatchObject({ kind: 'error', message, canRetry }));
    expect(trace()).toEqual([...registered, refreshPost]);
    expectEnrolments(1);
    expectRefreshes(1);
  });
});
