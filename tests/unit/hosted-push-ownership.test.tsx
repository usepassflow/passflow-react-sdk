import { Passflow } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Fragment, type PropsWithChildren, useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { authTokens, deferred, type HttpReply } from '@/components/provider/__tests__/support/federated-harness';
import type { UpgradeDialogState } from '@/components/ui/upgrade-dialog';
import { useAppSettings } from '@/hooks/use-app-settings';
import { usePassflow } from '@/hooks/use-passflow';
import { usePushEnrolment } from '@/hooks/use-push-enrolment';
import { useUpgrade } from '@/hooks/use-upgrade';
import { accountApp, calls, failure, infoPath, openPage, person, provider, settings, signedOut } from './support/hosted-page';

const devices = '/v2/user/2fa/trusted-devices';
const push = '/user/device/push';
const commit = '/auth/session/upgrade';
const vapid = 'AQID';
const here = {
  id: 'here',
  current: true,
  trusted: true,
  created_at: '2026-01-01T00:00:00Z',
  expires_at: '2099-01-01T00:00:00Z',
};
const approval = { registered_at: '2026-02-01T00:00:00Z' };
const elsewhere = { ...here, id: 'elsewhere', current: false, push_approval: approval };
const owned = { data: { devices: [elsewhere, { ...here, push_approval: approval }] } };
const notOurs = { data: { devices: [elsewhere, here] } };
const changed = 'Your sign-in changed or could not be checked. Reopen this page.';
const unavailable =
  "This action needs a security level that isn't set up for this account. " +
  'Add a passkey on this device, or contact customer support.';

type Key = 'matching' | 'other' | 'unknown';
type Offer = 'listed' | 'fresh' | 'impossible' | 'legacy';
const offerBody = (offer: Exclude<Offer, 'legacy'>) => ({
  error: 'upgrade_required',
  acr_values: '2',
  max_age: 90,
  totp_digits: 8,
  available_factors: offer === 'listed' ? ['totp', 'recovery_codes'] : [],
  sign_in_required: offer === 'fresh',
});

function refusal(offer: Offer) {
  if (offer !== 'legacy') return Response.json(offerBody(offer), { status: 403 });
  return Response.json(
    { error: { id: 'error.2fa.push.step_up_required', status: 403 } },
    {
      status: 403,
      headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600' },
    },
  );
}

// Keep the browser subscription separate from the account's device grants.
function browser(initial?: Key) {
  const changes: string[] = [];
  const onCreate = { current: () => {} };
  const onPermission = { current: () => {} };
  function subscription(key: Key) {
    const data = { endpoint: 'https://push.example/' + key, keys: { auth: 'auth', p256dh: 'key' } };
    const bytes = key === 'other' ? [4, 5, 6] : [1, 2, 3];
    return {
      ...data,
      toJSON: () => data,
      options: { applicationServerKey: key === 'unknown' ? null : new Uint8Array(bytes).buffer },
      async unsubscribe() {
        changes.push('removed ' + key);
        active = null;
        return true;
      },
    };
  }
  let active = initial ? subscription(initial) : null;
  const registration = {
    active: { state: 'activated' },
    pushManager: {
      getSubscription: async () => active,
      async subscribe(options: PushSubscriptionOptionsInit) {
        const key = options.applicationServerKey;
        const matches =
          typeof key === 'string' ? key === vapid : key && Array.from(new Uint8Array(key as ArrayBuffer)).join(',') === '1,2,3';
        if (active) {
          if (matches && active.endpoint === 'https://push.example/matching') return active;
          throw new DOMException('Existing subscription', 'InvalidStateError');
        }
        changes.push(matches ? 'created matching' : 'created wrong key');
        active = subscription(matches ? 'matching' : 'other');
        onCreate.current();
        return active;
      },
    },
  };
  const nav = Object.create(navigator);
  Object.defineProperty(nav, 'serviceWorker', {
    value: {
      register: async () => registration,
      getRegistration: async () => registration,
      ready: Promise.resolve(registration),
    },
  });
  vi.stubGlobal('navigator', nav);
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    permission: initial ? 'granted' : 'default',
    async requestPermission() {
      this.permission = 'granted';
      onPermission.current();
      return 'granted';
    },
  });
  return {
    changes,
    onCreate,
    onPermission,
    changeKey: (key: Key) => {
      active = subscription(key);
    },
  };
}

async function setup(options: { key?: Key; list?: HttpReply; token?: boolean; offer?: Offer | 'refused' } = {}) {
  const net = openPage('/web/push-enrolment', '', person(), !options.token);
  const device = browser(options.key);
  const events: string[] = [];
  const prompts: string[] = [];
  const dialogs: UpgradeDialogState[] = [];
  const puts: Request[] = [];
  const rawDevices: string[] = [];
  const proofs: Request[] = [];
  const success = { status: 204, data: undefined };
  net.endpoints.set(commit, success);
  net.endpoints.set(devices + '/here/push', success);
  net.endpoints.set('/v2/user/2fa/methods', {
    data: {
      registered_methods: ['totp', 'passkey'].map((method) => ({
        method,
        reaches_acr_max: '2',
        requires_prepare: false,
      })),
      total_count: 2,
    },
  });
  net.endpoints.set('/user/2fa/status', { data: { enabled: true, totp_digits: 6 } });
  let reply: HttpReply = options.list ?? owned;
  function setList(next: HttpReply) {
    reply = next;
    net.endpoints.set(devices, next);
  }
  setList(reply);

  vi.spyOn(Passflow.prototype, 'devicePushProof').mockResolvedValue('device-proof');
  const original = fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(typeof input === 'string' ? new URL(input, location.href) : input, init);
    const path = new URL(request.url).pathname;
    if (path === '/app/settings' && request.headers.get('X-Passflow-ClientID') === accountApp) {
      return Response.json({ push: { webpush_vapid_public_key: vapid } });
    }
    if (path === '/auth/device/challenge') {
      proofs.push(request);
      return Response.json({ challenge: 'challenge' });
    }
    if (path === push) {
      puts.push(request);
      if (options.offer === 'refused') return Response.json(failure(400).data, { status: 400 });
      if (puts.length === 1 && options.offer) return refusal(options.offer);
      return new Response(null, { status: 204 });
    }
    if (path === devices || path.startsWith(devices + '/')) {
      rawDevices.push(request.method + ' ' + path);
      if (request.method === 'DELETE' || reply.status === 204) return new Response(null, { status: 204 });
      return Response.json(reply.data, { status: reply.status ?? 200 });
    }
    return original(input, init);
  });

  // HostedSession.fetch returns raw responses; the core API also supports token-mode calls.
  const deviceTraffic = () => [
    ...rawDevices,
    ...net.requests.filter((r) => r.path.startsWith(devices)).map((r) => r.method.toUpperCase() + ' ' + r.path),
  ];
  const Provider = provider({
    hostedSession: options.token ? undefined : true,
    signInRequired: !options.token,
    navigate: ({ to }) => {
      events.push('navigate ' + to);
    },
    upgrade: {
      renderDialog: ({ open, state }) => {
        if (open) dialogs.push(state);
        return null;
      },
      onSignInRequired: () => {
        events.push('sign-in');
      },
    },
  });
  // Reopen just the card, with the same browser and signed-in account.
  let visit = 0;
  const { result, rerender } = renderHook(
    () => {
      useAppSettings();
      const upgrade = useUpgrade();
      useLayoutEffect(() => {
        prompts.push(upgrade.status);
      }, [upgrade.status]);
      return { ...usePushEnrolment('/worker.js'), upgrade, core: usePassflow() };
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <Provider>
          <Fragment key={visit}>{children}</Fragment>
        </Provider>
      ),
    },
  );
  const reopen = () => {
    visit++;
    rerender();
  };
  if (options.token) act(() => result.current.core.setTokens(authTokens()));
  await net.releaseSettings(options.token ? { ...settings(net), push: { webpush_vapid_public_key: vapid } } : settings(net));
  const ready = async (kind: 'idle' | 'enrolled') => {
    await waitFor(() => expect(result.current.status.kind).toBe(kind));
  };
  const turnOn = () => act(() => result.current.turnOn());
  const writes = () => puts.map((r) => r.method);
  const reads = () => calls(net, infoPath).map((r) => r.method.toUpperCase());
  return {
    net,
    result,
    ready,
    reopen,
    device,
    deviceTraffic,
    proofs,
    setList,
    turnOn,
    writes,
    reads,
    events,
    prompts,
    dialogs,
  };
}

type Page = Awaited<ReturnType<typeof setup>>;
async function submit(page: Page) {
  await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
  act(() => page.result.current.upgrade.selectFactor('totp'));
  act(() => page.result.current.upgrade.submit('12345678'));
  await waitFor(() => expect(calls(page.net, commit)).toHaveLength(1));
}

describe('Turning approvals on checks the person', () => {
  for (const point of ['permission', 'subscription', 'verified upgrade'] as const) {
    it.each(['changed', 'failed', 'ended'] as const)(
      `${point}: registers nothing when the session check says %s`,
      async (reason) => {
        const replay = point === 'verified upgrade';
        const page = await setup({ offer: replay ? 'listed' : undefined });
        await page.ready('idle');
        const { net, result, device, events } = page;
        const gate = deferred<HttpReply>();
        let before = page.reads().length;
        const hold = () => {
          before = page.reads().length;
          net.endpoints.set(infoPath, gate.promise);
        };
        if (point === 'permission') device.onPermission.current = hold;
        if (point === 'subscription') device.onCreate.current = hold;
        page.turnOn();
        if (replay) {
          await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
          const verified = deferred<HttpReply>();
          const start = page.reads().length;
          net.endpoints.set(infoPath, verified.promise);
          await submit(page);
          await waitFor(() => expect(page.reads()).toHaveLength(start + 1));
          hold();
          await act(async () => {
            verified.resolve(person('reader', '2'));
          });
        }
        await waitFor(() => expect(page.reads().slice(before)).toEqual(['POST']));
        expect(page.writes()).toEqual(replay ? ['PUT'] : []);
        expect(device.changes).toEqual(point === 'permission' ? [] : ['created matching']);
        const answer = reason === 'changed' ? person('other', '2') : reason === 'failed' ? failure(500) : signedOut;
        await act(async () => {
          gate.resolve(answer);
        });
        if (reason === 'ended') {
          await waitFor(() => expect(events).toEqual(['sign-in']));
          expect(result.current.status.kind).not.toBe('error');
        } else {
          await waitFor(() =>
            expect(result.current.status).toMatchObject({
              kind: 'error',
              message: changed,
              canRetry: false,
            }),
          );
          expect(events).toEqual([]);
        }
        expect(page.writes()).toEqual(replay ? ['PUT'] : []);
        expect(page.deviceTraffic()).toEqual([]);
        if (point === 'permission') {
          expect(device.changes).toEqual([]);
          expect(page.proofs).toEqual([]);
        }
      },
    );
  }

  it('turns on without a session check when the app holds the tokens', async () => {
    const page = await setup({ token: true });
    await page.ready('idle');
    page.turnOn();
    await page.ready('enrolled');
    expect(page.writes()).toEqual(['PUT']);
    expect(page.reads()).toEqual([]);
  });
});

const cases: { name: string; list: HttpReply; kind: 'idle' | 'enrolled'; key?: Key; token?: boolean }[] = [
  { name: 'current approved', list: owned, kind: 'enrolled' },
  { name: 'other key with current approval', key: 'other', list: owned, kind: 'enrolled' },
  { name: 'other key with unreadable list', key: 'other', list: failure(500), kind: 'enrolled' },
  {
    name: 'other key with step-up requested',
    key: 'other',
    list: { status: 403, data: offerBody('listed') },
    kind: 'enrolled',
  },
  { name: 'current and approval on different rows', list: notOurs, kind: 'idle' },
  { name: 'empty', list: { data: { devices: [] } }, kind: 'idle' },
  { name: 'null devices', list: { data: { devices: null } }, kind: 'idle' },
  { name: 'missing devices', list: { data: {} }, kind: 'idle' },
  { name: 'non-array devices', list: { data: { devices: {} } }, kind: 'enrolled' },
  { name: 'server error', list: failure(500), kind: 'enrolled' },
  { name: 'step-up requested', list: { status: 403, data: offerBody('listed') }, kind: 'enrolled' },
  { name: 'created instead of OK', list: { status: 201, data: { devices: [] } }, kind: 'enrolled' },
  { name: 'no content', list: { status: 204, data: undefined }, kind: 'enrolled' },
  { name: 'undisclosed key with approval', key: 'unknown', list: owned, kind: 'enrolled' },
  { name: 'undisclosed key without approval', key: 'unknown', list: notOurs, kind: 'idle' },
  { name: 'token mode without approval', list: notOurs, token: true, kind: 'idle' },
];

function expectReadWithoutPrompt(page: Page) {
  expect(page.deviceTraffic()).toEqual(['GET ' + devices]);
  expect(page.prompts).not.toContain('challenged');
  expect(page.dialogs).toEqual([]);
  expect(page.net.forwards).toEqual([]);
  expect(page.device.changes).toEqual([]);
  expect(page.writes()).toEqual([]);
}

describe('Approvals when the page opens', () => {
  it.each(cases)('$name: shows $kind, with no prompt and no redirect', async ({ key, list, kind, token }) => {
    const page = await setup({ key: key ?? 'matching', list, token });
    await page.ready(kind);
    expect(page.result.current.status).toEqual({ kind });
    expect(page.events).toEqual([]);
    expectReadWithoutPrompt(page);
  });

  it('an ended session goes to sign-in once, with no prompt', async () => {
    const page = await setup({ key: 'matching', list: signedOut });
    await page.ready('enrolled');
    await waitFor(() => expect(page.events).toEqual(['sign-in']));
    expectReadWithoutPrompt(page);
  });
});

describe('Turning approvals off', () => {
  for (const [key, token] of [
    ['matching', true],
    ['matching', false],
    ['other', false],
  ] as const) {
    it.each([true, false])(
      `${key} key, token mode ${token}: removes only this person's approval here, present: %s`,
      async (owns) => {
        const page = await setup({ key, token, list: owned });
        await page.ready('enrolled');
        page.setList(owns ? owned : notOurs);
        const before = page.deviceTraffic().length;
        act(() => page.result.current.turnOff());
        await waitFor(() => expect(page.deviceTraffic().slice(before)).toContain('GET ' + devices));
        await page.ready('idle');
        expect(page.deviceTraffic().filter((r) => r.startsWith('DELETE '))).toEqual(
          owns ? ['DELETE ' + devices + '/here/push'] : [],
        );
        expect(page.device.changes).toEqual([]);
        expect(page.writes()).toEqual([]);
      },
    );
  }
});

describe('A subscription made through another app', () => {
  it.each([true, false])('is replaced only on a click after the warning, known when the page opens: %s', async (known) => {
    const page = await setup({ key: known ? 'other' : undefined, list: notOurs });
    await page.ready('idle');
    expect(page.events).toEqual([]);
    if (known) {
      expectReadWithoutPrompt(page);
    } else {
      page.device.changeKey('other');
      await act(async () => {
        page.result.current.turnOn();
      });
      await page.ready('idle');
    }
    expect(page.result.current.status).toEqual({ kind: 'idle', replacesOtherApp: true });
    expect(page.writes()).toEqual([]);
    expect(page.device.changes).toEqual([]);
    page.turnOn();
    await page.ready('enrolled');
    expect(page.device.changes).toEqual(['removed other', 'created matching']);
    expect(page.writes()).toEqual(['PUT']);
    expect(page.events).toEqual([]);
    expect(page.net.forwards).toEqual([]);
  });

  it.each(['cancelled', 'refused', 'changed'] as const)(
    'leaves no new subscription and reopens off when turning on ends with: %s',
    async (why) => {
      const page = await setup({ key: 'other', list: notOurs, offer: why === 'cancelled' ? 'listed' : 'refused' });
      await page.ready('idle');
      expectReadWithoutPrompt(page);
      if (why === 'changed') {
        page.device.onCreate.current = () => {
          page.net.endpoints.set(infoPath, person('other'));
        };
      }
      page.turnOn();
      if (why === 'cancelled') {
        await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
        expect(page.device.changes).toEqual(['removed other', 'created matching']);
        act(() => page.result.current.upgrade.cancel());
      } else if (why === 'changed') {
        await waitFor(() =>
          expect(page.result.current.status).toMatchObject({
            kind: 'error',
            message: changed,
            canRetry: false,
          }),
        );
      }
      await waitFor(() => expect(page.device.changes).toEqual(['removed other', 'created matching', 'removed matching']));
      expect(calls(page.net, commit)).toEqual([]);
      const expected = why === 'changed' ? [] : ['PUT'];
      expect(page.writes()).toEqual(expected);
      page.reopen();
      await page.ready('idle');
      expect(page.writes()).toEqual(expected);
      expect(page.events).toEqual([]);
      expect(page.net.forwards).toEqual([]);
    },
  );

  it('is left alone when it already uses the key of this app by the time of the click', async () => {
    const page = await setup({ key: 'other', list: notOurs, offer: 'refused' });
    await page.ready('idle');
    expectReadWithoutPrompt(page);
    page.device.changeKey('matching');
    page.turnOn();
    await waitFor(() => expect(page.writes()).toEqual(['PUT']));
    await waitFor(() => expect(page.result.current.status.kind).not.toBe('working'));
    expect(page.device.changes).toEqual([]);
    expect(page.events).toEqual([]);
  });
});

describe('A step-up asked for by turning approvals on', () => {
  it('offers only the listed factors the person has, with the asked code length, then registers once more', async () => {
    const page = await setup({ offer: 'listed' });
    await page.ready('idle');
    page.turnOn();
    await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
    expect(page.writes()).toEqual(['PUT']);
    expect(page.result.current.upgrade.factorTypes).toEqual(['totp']);
    expect(page.result.current.upgrade.challenge).toMatchObject({ acrValues: '2', maxAge: 90, totpDigits: 8 });
    expect(page.dialogs.at(-1)).toMatchObject({
      kind: 'challenge',
      factors: [{ type: 'totp', input: 'code', code: { maxLength: 8 } }],
    });
    page.net.endpoints.set(infoPath, person('reader', '2'));
    await submit(page);
    await page.ready('enrolled');
    expect(page.writes()).toEqual(['PUT', 'PUT']);
    expect(page.events).toEqual([]);
  });

  it('goes to sign-in once with no prompt and no second registration', async () => {
    const page = await setup({ offer: 'fresh' });
    await page.ready('idle');
    page.turnOn();
    await waitFor(() => expect(page.events).toEqual(['sign-in']));
    expect(page.prompts).not.toContain('challenged');
    expect(page.dialogs).toEqual([]);
    expect(page.writes()).toEqual(['PUT']);
    expect(calls(page.net, commit)).toEqual([]);
    expect(page.net.forwards).toEqual([]);
  });

  it('says in the prompt and then on the card that nothing can answer, with no retry', async () => {
    const page = await setup({ offer: 'impossible' });
    await page.ready('idle');
    page.turnOn();
    await waitFor(() => expect(page.dialogs.at(-1)).toMatchObject({ kind: 'unsatisfiable', detail: unavailable }));
    const dialog = page.dialogs.at(-1);
    if (dialog?.kind !== 'unsatisfiable') throw new Error('Expected an explanation');
    act(dialog.onDismiss);
    await waitFor(() =>
      expect(page.result.current.status).toMatchObject({
        kind: 'error',
        message: unavailable,
        canRetry: false,
      }),
    );
    expect(page.dialogs.some((state) => state.kind === 'challenge')).toBe(false);
    expect(page.events).toEqual([]);
    expect(page.net.forwards).toEqual([]);
    expect(page.writes()).toEqual(['PUT']);
    expect(calls(page.net, commit)).toEqual([]);
  });

  it('opens the prompt for the older answer with its header', async () => {
    const page = await setup({ offer: 'legacy' });
    await page.ready('idle');
    page.turnOn();
    await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
    expect(page.result.current.upgrade.challenge).toMatchObject({ acrValues: '2', requiredLevel: 2, maxAge: 600 });
    expect(page.writes()).toEqual(['PUT']);
    act(() => page.result.current.upgrade.cancel());
  });
});
