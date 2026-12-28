import { PassflowBankLockStepUpRequiredError } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import axios, { type AxiosError } from 'axios';
import { type PropsWithChildren, useEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { bankLockKeysScreen } from '@/components/form/bank-lock/keys-screen';
import { bankLockRequestScreen } from '@/components/form/bank-lock/request-screen';
import { authTokens, deferred, type HttpReply } from '@/components/provider/__tests__/support/federated-harness';
import type { UpgradeDialogState } from '@/components/ui/upgrade-dialog';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { useBankLockKeys } from '@/hooks/use-bank-lock-keys';
import { useBankLockRequest } from '@/hooks/use-bank-lock-request';
import { usePassflow } from '@/hooks/use-passflow';
import { useUpgrade } from '@/hooks/use-upgrade';
import { keyFixture, requestFixture, requestId, rights, signStart, tenantId } from '@/test/bank-lock-fixtures';
import { withBankLockStepUp } from '@/utils/bank-lock';
import { calls, failure, infoPath, openPage, person, provider, settings, signedOut } from './support/hosted-page';

const keys = '/user/bank-lock/keys';
const request = '/user/bank-lock/tenants/' + tenantId + '/requests/' + requestId;
const commit = '/auth/session/upgrade';
const paths = {
  add: keys + '/add/start',
  remove: keys + '/desk-key',
  sign: request + '/sign/start',
  veto: request + '/veto',
  withdraw: request + '/cancel',
};
type Action = keyof typeof paths;
const actions = Object.keys(paths) as Action[];
const reasons = ['same', 'changed', 'failed', 'ended'] as const;
type Reason = (typeof reasons)[number];
const answer = (reason: Reason) => {
  if (reason === 'failed') return failure(500);
  if (reason === 'ended') return signedOut;
  return person(reason === 'same' ? 'reader' : 'other', '2');
};
const warning = {
  kind: 'failed',
  message: 'Your sign-in changed or could not be checked. Reopen this page.',
  retry: { label: 'Try again', onClick: expect.any(Function) },
};
const loading = { kind: 'loading', message: 'Loading…' };
const formatTime = (time: string) => time;

function useKeys() {
  const page = useBankLockKeys();
  const screen = bankLockKeysScreen({
    ...page,
    formatTime,
    onReload: page.reload,
    onAskAdd: page.askAdd,
    onAdd: page.add,
    onAskRemove: page.askRemove,
    onConfirmRemove: page.confirmRemove,
    onBack: page.back,
  });
  return {
    screen,
    phase: page.phase,
    prepare: (action: Action) => {
      if (action === 'remove') page.askRemove('desk-key');
    },
    send: (action: Action) => (action === 'add' ? page.add('Travel') : page.confirmRemove()),
  };
}

function useRequest() {
  const page = useBankLockRequest(tenantId, requestId);
  const screen = bankLockRequestScreen({
    ...page,
    formatTime,
    onReload: page.reload,
    onSign: page.startSign,
    onUseKey: page.finishSign,
    onAsk: page.ask,
    onConfirm: page.confirm,
    onBack: page.back,
  });
  return {
    screen,
    phase: page.phase,
    prepare: (action: Action) => {
      if (action === 'withdraw' || action === 'veto') page.ask(action);
    },
    send: (action: Action) => (action === 'sign' ? page.startSign() : page.confirm()),
  };
}

async function bank(action: Action, hosted = true) {
  const isKeys = action === 'add' || action === 'remove';
  const read = isKeys ? keys : request;
  const net = openPage(isKeys ? '/web/bank-lock/keys' : '/web/bank-lock', '', person(), hosted);
  const pending = requestFixture({
    state: action === 'veto' ? 'waiting' : 'created',
    viewer: rights({ can_sign: action === 'sign', can_veto: action === 'veto', can_cancel: action === 'withdraw' }),
  });
  net.endpoints.set(keys, { data: { keys: [keyFixture()] } });
  net.endpoints.set(request, { data: pending });
  const normal = {
    // Stop the add at the first response; reaching the server is the behavior under test.
    add: failure(400, 'error.banklock.origin.not_allowed'),
    remove: { status: 204, data: undefined },
    sign: { data: signStart() },
    veto: { data: requestFixture({ state: 'vetoed' }) },
    withdraw: { data: requestFixture({ state: 'cancelled' }) },
  }[action];
  net.endpoints.set(paths[action], normal);
  net.endpoints.set(commit, { status: 204, data: undefined });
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
  const events: string[] = [];
  let dialog: UpgradeDialogState | undefined;
  const Provider = provider({
    hostedSession: hosted || undefined,
    signInRequired: hosted,
    upgrade: {
      renderDialog: ({ open, state }) => {
        dialog = open ? state : undefined;
        return null;
      },
      onSignInRequired: () => {
        events.push('sign-in');
      },
    },
  });

  // Show the page once the first viewer is known. Do not remount it when that viewer changes.
  function Account({ children }: PropsWithChildren) {
    const core = usePassflow();
    const { appSettings } = useAppSettings();
    const { isSignedIn } = useAuth();
    const [shown, setShown] = useState(false);
    useEffect(() => {
      if (!hosted) core.setTokens(authTokens());
    }, [core]);
    useEffect(() => {
      if (isSignedIn && appSettings) setShown(true);
    }, [isSignedIn, appSettings]);
    return shown ? <>{children}</> : null;
  }
  const usePage = isKeys ? useKeys : useRequest;
  const { result } = renderHook(() => ({ ...usePage(), core: usePassflow(), upgrade: useUpgrade() }), {
    wrapper: ({ children }: PropsWithChildren) => (
      <Provider>
        <Account>{children}</Account>
      </Provider>
    ),
  });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current?.phase.kind).toBe('ready'));
  const mark = net.requests.length;
  const traffic = () =>
    net.requests
      .slice(mark)
      .filter((r) => r.path === infoPath || r.path.startsWith('/user/bank-lock/'))
      .map((r) => r.method.toUpperCase() + ' ' + r.path);
  const write = (action === 'remove' ? 'DELETE ' : 'POST ') + paths[action];

  function begin() {
    act(() => result.current.prepare(action));
    let done!: Promise<void>;
    act(() => {
      done = result.current.send(action);
    });
    return done;
  }
  async function refreshAsOther() {
    net.endpoints.set(infoPath, person('other'));
    await act(async () => {
      await result.current.core.hostedSession!.refresh();
    });
  }
  // After a veto's step-up a failed check may show in the prompt, and an ended session leaves the screen as it is.
  async function expectRefusal(reason: Reason, afterVeto = false) {
    if (reason === 'ended') {
      await waitFor(() => expect(events).toEqual(['sign-in']));
      if (!afterVeto) {
        expect(result.current.screen.kind).not.toBe('failed');
        expect(result.current.screen).not.toHaveProperty('error', expect.any(String));
      }
    } else if (afterVeto && reason === 'failed' && dialog?.kind === 'transport') {
      expect(dialog.message).toMatch(/\S/);
      expect(events).toEqual([]);
    } else {
      expect(result.current.phase).toEqual({ kind: 'load_failed', failure: { kind: 'person_changed' } });
      expect(result.current.screen).toMatchObject(warning);
      expect(events).toEqual([]);
    }
  }
  return { net, result, read, traffic, write, begin, refreshAsOther, expectRefusal, events, normal };
}

const check = 'POST ' + infoPath;
for (const action of actions) {
  describe(`Bank lock, ${action}`, () => {
    it.each(reasons)('writes only once the session check answers with the same person: %s', async (reason) => {
      const page = await bank(action);
      const gate = deferred<HttpReply>();
      page.net.endpoints.set(infoPath, gate.promise);
      const done = page.begin();
      await waitFor(() => expect(page.traffic()).toEqual([check]));
      await act(async () => {
        gate.resolve(answer(reason));
        await done;
      });
      expect(page.traffic()).toEqual(reason === 'same' ? [check, page.write] : [check]);
      if (reason !== 'same') await page.expectRefusal(reason);
      else expect(page.events).toEqual([]);
      if (reason === 'ended') {
        const stays: Partial<Record<Action, object>> = {
          add: { kind: 'naming', name: 'Travel' },
          remove: { kind: 'confirm_remove', keyId: 'desk-key', busy: false },
        };
        expect(page.result.current.phase).toEqual(stays[action] ?? { kind: 'ready' });
      }
    });

    it('writes without a session check when the app holds the tokens', async () => {
      const page = await bank(action, false);
      const done = page.begin();
      await act(() => done);
      expect(page.traffic()).toEqual([page.write]);
      expect(calls(page.net, infoPath)).toEqual([]);
    });
  });
}

for (const action of ['remove', 'withdraw'] as const) {
  describe(`Bank lock, ${action} after the session changed`, () => {
    it('refuses a new person even when the page already knows about them', async () => {
      const page = await bank(action);
      await page.refreshAsOther();
      const done = page.begin();
      await act(() => done);
      expect(page.traffic()).toEqual([check, check]);
      await page.expectRefusal('changed');
    });

    it.each(['signed in', 'ended', 'failed'] as const)(
      'Try again checks the session before it loads anything: %s',
      async (outcome) => {
        const page = await bank(action);
        page.net.endpoints.set(infoPath, failure(500));
        const done = page.begin();
        await act(() => done);
        await page.expectRefusal('failed');
        const state = page.result.current.screen;
        if (state.kind !== 'failed' || !state.retry) throw new Error('Expected a retryable page');
        const gate = deferred<HttpReply>();
        page.net.endpoints.set(infoPath, gate.promise);
        act(state.retry.onClick);
        await waitFor(() => expect(page.traffic()).toEqual([check, check]));
        const next = outcome === 'signed in' ? person('other') : answer(outcome);
        page.net.endpoints.set(infoPath, next);
        await act(async () => {
          gate.resolve(next);
        });
        if (outcome === 'signed in') {
          await waitFor(() => expect(page.result.current.phase.kind).toBe('ready'));
          const retry = page.begin();
          await act(() => retry);
          expect(page.traffic()).toEqual([check, check, 'GET ' + page.read, check, page.write]);
        } else {
          await page.expectRefusal(outcome);
          if (outcome === 'ended') expect(page.result.current.screen).toMatchObject(loading);
          expect(page.traffic()).toEqual([check, check]);
        }
      },
    );
  });
}

it('Bank lock, finishing a signature goes to the key without another session check', async () => {
  const nav = Object.create(navigator);
  const bytes = () => new Uint8Array([1, 2, 3]).buffer;
  const credential = {
    type: 'public-key',
    id: 'AQID',
    rawId: bytes(),
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: bytes(), authenticatorData: bytes(), signature: bytes(), userHandle: null },
  };
  Object.defineProperty(nav, 'credentials', { value: { get: async () => credential } });
  vi.stubGlobal('navigator', nav);
  vi.stubGlobal('PublicKeyCredential', class {});
  const page = await bank('sign');
  const finish = request + '/sign/complete';
  page.net.endpoints.set(finish, { data: requestFixture({ state: 'signing' }) });
  const start = page.begin();
  await act(() => start);
  const state = page.result.current.screen;
  if (state.kind !== 'sign') throw new Error('Expected the hash to confirm');
  page.net.endpoints.set(infoPath, signedOut);
  await act(async () => {
    await state.onConfirm();
  });
  await waitFor(() => expect(page.result.current.phase).toMatchObject({ kind: 'ready', done: 'signed' }));
  expect(page.traffic()).toEqual([check, page.write, 'POST ' + finish]);
});

async function vetoPageWithChallenge() {
  // The landing adapter drops response headers. Restore the veto challenge before
  // the client's error handling runs; a session-expiry 401 must stay untouched.
  const create = axios.create;
  const factory = vi.spyOn(axios, 'create').mockImplementation((config) => {
    const client = create(config);
    client.interceptors.response.use(undefined, (error: AxiosError) => {
      const { response } = error;
      const url = error.config?.url ?? response?.config?.url;
      if (response?.status === 401 && url?.includes(paths.veto)) {
        response.headers ??= {};
        response.headers['www-authenticate'] = 'Bearer error="insufficient_user_authentication", acr_values="2", max_age=600';
      }
      throw error;
    });
    return client;
  });
  try {
    return await bank('veto');
  } finally {
    factory.mockRestore();
  }
}

async function challenge(action: 'add' | 'veto') {
  const page = action === 'veto' ? await vetoPageWithChallenge() : await bank(action);
  const denied =
    action === 'add'
      ? failure(403, 'error.banklock.key.step_up_required')
      : failure(401, 'error.banklock.veto.step_up_required');
  page.net.endpoints.set(paths[action], denied);
  const done = page.begin();
  await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
  act(() => page.result.current.upgrade.selectFactor('totp'));
  expect(page.traffic()).toEqual([check, page.write]);
  page.net.endpoints.set(paths[action], page.normal);
  return { ...page, done };
}

for (const action of ['add', 'veto'] as const) {
  describe(`Bank lock, ${action} after a step-up`, () => {
    it.each(reasons)('writes again only for the same person: %s', async (reason) => {
      const page = await challenge(action);
      const verified = deferred<HttpReply>();
      page.net.endpoints.set(infoPath, verified.promise);
      act(() => page.result.current.upgrade.submit('123456'));
      await waitFor(() => expect(calls(page.net, commit)).toHaveLength(1));
      await waitFor(() => expect(page.traffic()).toEqual([check, page.write, check]));
      // With the veto header the post-verification read guards the replay itself.
      // The id-only add challenge leaves a separate pre-write check to the page.
      const expected = [check, page.write, check];
      if (action === 'add') {
        page.net.endpoints.set(infoPath, answer(reason));
        expected.push(check);
      }
      await act(async () => {
        verified.resolve(action === 'veto' ? answer(reason) : person('reader', '2'));
      });
      await act(() => page.done);
      if (reason === 'same') {
        expected.push(page.write);
        expect(page.events).toEqual([]);
        if (action === 'veto') expect(page.result.current.phase).toMatchObject({ done: 'vetoed' });
      } else {
        await page.expectRefusal(reason, action === 'veto');
      }
      expect(page.traffic()).toEqual(expected);
    });
  });

  describe(`Bank lock, ${action} while the step-up is open`, () => {
    it('closes the prompt and says so when the person changes', async () => {
      const page = await challenge(action);
      await page.refreshAsOther();
      await waitFor(() => expect(page.result.current.upgrade.status).not.toBe('challenged'));
      await act(() => page.done);
      await page.expectRefusal('changed');
      expect(calls(page.net, commit)).toEqual([]);
      expect(calls(page.net, paths[action])).toHaveLength(1);
    });

    it('says nothing when the user cancels', async () => {
      const page = await challenge(action);
      act(() => page.result.current.upgrade.cancel());
      await act(() => page.done);
      const screen = page.result.current.screen;
      expect(screen.kind).toBe(action === 'add' ? 'name' : 'request');
      expect(screen).not.toHaveProperty('error', expect.any(String));
      expect(calls(page.net, paths[action])).toHaveLength(1);
      expect(calls(page.net, commit)).toEqual([]);
      expect(page.events).toEqual([]);
    });
  });
}

describe('Bank lock, what the step-up asks for', () => {
  it.each([false, true])('offers the factors the server lists, or a new sign-in: %s', async (fresh) => {
    const page = await bank('add');
    const required = new PassflowBankLockStepUpRequiredError(failure(403, 'error.banklock.key.step_up_required').data.error, {
      status: 403,
      acrValues: '2',
      requiredLevel: 2,
      maxAge: 90,
      signInRequired: fresh,
      availableFactors: fresh ? [] : ['totp', 'recovery_codes'],
      totpDigits: 8,
    });
    let settled!: Promise<unknown>;
    act(() => {
      settled = withBankLockStepUp(async () => {
        throw required;
      }, page.result.current.upgrade.elevate).catch((error: unknown) => error);
    });
    if (fresh) {
      await waitFor(() => expect(page.events).toEqual(['sign-in']));
      expect(page.result.current.upgrade.status).not.toBe('challenged');
    } else {
      await waitFor(() => expect(page.result.current.upgrade.status).toBe('challenged'));
      expect(page.result.current.upgrade.factorTypes).toEqual(['totp']);
      expect(page.result.current.upgrade.challenge).toMatchObject({
        acrValues: '2',
        maxAge: 90,
        totpDigits: 8,
        signInRequired: false,
      });
      act(() => page.result.current.upgrade.cancel());
    }
    await act(async () => {
      await settled;
    });
    expect(calls(page.net, commit)).toEqual([]);
  });
});
