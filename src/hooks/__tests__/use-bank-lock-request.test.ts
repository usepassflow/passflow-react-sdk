import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBankLockRequest } from '@/hooks/use-bank-lock-request';
import { usePassflow } from '@/hooks/use-passflow';
import { useUpgrade } from '@/hooks/use-upgrade';
import { challengeError, elevated, refusal } from '@/test/bank-lock-errors';
import {
  closed,
  deferred,
  notConfigured,
  origin,
  requestFixture,
  requestId,
  rights,
  signStart,
  tenantId,
} from '@/test/bank-lock-fixtures';

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: vi.fn() }));

const bankLock = { getRequest: vi.fn(), startSign: vi.fn(), finishSign: vi.fn(), veto: vi.fn(), cancelRequest: vi.fn() };
const elevate = vi.fn();
const setUpgrade = (enabled: boolean) =>
  vi.mocked(useUpgrade).mockReturnValue({ enabled, elevate } as ReturnType<typeof useUpgrade>);
const original = () => requestFixture({ viewer: rights({ can_sign: true, can_cancel: true, can_veto: true }) });
const mount = () => renderHook(({ id }) => useBankLockRequest(tenantId, id), { initialProps: { id: requestId } });
const ready = async () => {
  const hook = mount();
  await waitFor(() => expect(hook.result.current.phase.kind).toBe('ready'));
  return hook.result;
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(usePassflow).mockReturnValue({ bankLock } as unknown as ReturnType<typeof usePassflow>);
  bankLock.getRequest.mockImplementation(async () => original());
  setUpgrade(true);
});

describe('useBankLockRequest', () => {
  it('REQ-1 goes from loading to ready and reads again when the request ID changes', async () => {
    const first = deferred<ReturnType<typeof original>>();
    const next = requestFixture({ id: 'request-2', state: 'executed' });
    bankLock.getRequest.mockReturnValueOnce(first.promise).mockResolvedValueOnce(next);
    const { result, rerender } = mount();

    expect(result.current.phase.kind).toBe('loading');
    expect(result.current.request).toBeNull();
    await act(async () => first.resolve(original()));
    expect(result.current.request).toEqual(original());

    rerender({ id: 'request-2' });
    await waitFor(() => expect(result.current.request).toEqual(next));
    expect(bankLock.getRequest.mock.calls).toEqual([
      [tenantId, requestId],
      [tenantId, 'request-2'],
    ]);
  });

  it('REQ-10 publishes a failed load then recovers on explicit reload', async () => {
    bankLock.getRequest.mockRejectedValueOnce(refusal(notConfigured, 501));
    const { result } = mount();
    await waitFor(() =>
      expect(result.current.phase).toMatchObject({
        kind: 'load_failed',
        failure: { kind: 'not_configured' },
      }),
    );

    act(() => result.current.reload());

    await waitFor(() => expect(result.current.request).toEqual(original()));
    expect(result.current.phase.kind).toBe('ready');
    expect(bankLock.getRequest).toHaveBeenCalledTimes(2);
  });

  for (const outcome of ['back', 'complete'] as const) {
    it(`REQ-4 REQ-6 preserves the sign start without touching the key; then ${outcome}`, async () => {
      const result = await ready();
      const pending = deferred<ReturnType<typeof signStart>>();
      const start = signStart();
      bankLock.startSign.mockReturnValueOnce(pending.promise);
      let signing!: Promise<void>;
      act(() => {
        signing = result.current.startSign();
      });
      expect(result.current.signStarting).toBe(true);
      expect(result.current.phase.kind).toBe('ready');
      expect(bankLock.finishSign).not.toHaveBeenCalled();

      await act(async () => {
        pending.resolve(start);
        await signing;
      });
      expect(result.current.phase).toMatchObject({ kind: 'sign', busy: false, start });
      expect(result.current.signStarting).toBe(false);
      expect(bankLock.startSign.mock.calls).toEqual([[tenantId, requestId]]);
      expect(bankLock.finishSign).not.toHaveBeenCalled();

      if (outcome === 'back') {
        act(() => result.current.back());
        expect(result.current.phase.kind).toBe('ready');
        expect(result.current.request).toEqual(original());
        expect(bankLock.finishSign).not.toHaveBeenCalled();
      } else {
        const done = deferred<ReturnType<typeof original>>();
        const updated = requestFixture({ state: 'signing', viewer: rights({ signed: true }) });
        bankLock.finishSign.mockReturnValueOnce(done.promise);
        let finishing!: Promise<void>;
        act(() => {
          finishing = result.current.finishSign();
        });
        expect(result.current.phase).toMatchObject({ kind: 'sign', busy: true });

        await act(async () => {
          done.resolve(updated);
          await finishing;
        });
        expect(bankLock.finishSign.mock.calls).toEqual([[tenantId, requestId, start]]);
        expect(result.current.request).toEqual(updated);
        expect(result.current.phase).toMatchObject({ kind: 'ready', done: 'signed' });
      }
      expect(bankLock.getRequest).toHaveBeenCalledTimes(1);
    });
  }

  it('REQ-5 sends withdrawal only after confirmation and publishes the server answer', async () => {
    const result = await ready();
    const done = deferred<ReturnType<typeof original>>();
    const updated = requestFixture({ state: 'cancelled' });
    bankLock.cancelRequest.mockReturnValueOnce(done.promise);

    act(() => result.current.ask('withdraw'));
    expect(result.current.phase).toMatchObject({ kind: 'confirm', action: 'withdraw', busy: false });
    expect(bankLock.cancelRequest).not.toHaveBeenCalled();
    let confirming!: Promise<void>;
    act(() => {
      confirming = result.current.confirm();
    });
    expect(result.current.phase).toMatchObject({ kind: 'confirm', busy: true });
    await act(async () => {
      done.resolve(updated);
      await confirming;
    });

    expect(result.current.phase).toMatchObject({ kind: 'ready', done: 'withdrawn' });
    expect(result.current.request).toEqual(updated);
    expect(bankLock.cancelRequest.mock.calls).toEqual([[tenantId, requestId]]);
    expect(bankLock.getRequest).toHaveBeenCalledTimes(1);
  });

  it.each(['start', 'finish', 'withdraw', 'veto', 'failed reread'] as const)(
    'REQ-7 REQ-12 an identified 409 during %s rereads once and keeps the action failure',
    async (operation) => {
      const result = await ready();
      const updated = requestFixture({ state: 'expired', viewer: rights() });
      if (operation === 'failed reread') bankLock.getRequest.mockRejectedValueOnce(new TypeError('Network failure'));
      else bankLock.getRequest.mockResolvedValueOnce(updated);
      const failure = refusal(closed, 409);
      if (operation === 'start') {
        bankLock.startSign.mockRejectedValueOnce(failure);
        await act(() => result.current.startSign());
      } else if (operation === 'finish') {
        bankLock.startSign.mockResolvedValueOnce(signStart());
        await act(() => result.current.startSign());
        bankLock.finishSign.mockRejectedValueOnce(failure);
        await act(() => result.current.finishSign());
      } else {
        const action = operation === 'veto' ? 'veto' : 'withdraw';
        (action === 'veto' ? bankLock.veto : bankLock.cancelRequest).mockRejectedValueOnce(failure);
        act(() => result.current.ask(action));
        await act(() => result.current.confirm());
      }

      const expected = operation === 'failed reread' ? original() : updated;
      await waitFor(() => expect(result.current.request).toEqual(expected));
      expect(bankLock.getRequest.mock.calls).toEqual([
        [tenantId, requestId],
        [tenantId, requestId],
      ]);
      expect(result.current.phase).toMatchObject({ kind: 'ready', failure: { kind: 'error', id: closed, status: 409 } });
    },
  );

  it.each([
    ['origin', refusal(origin, 400)],
    ['server error', refusal('server_failure', 500)],
    ['network error', new TypeError('Failed to fetch')],
    ['unconfigured', refusal(notConfigured, 501)],
  ] as const)('REQ-7 REQ-10 REQ-11 REQ-12 %s does not reread the request', async (name, failure) => {
    const result = await ready();
    bankLock.startSign.mockRejectedValueOnce(failure);

    await act(() => result.current.startSign());

    expect(bankLock.getRequest).toHaveBeenCalledTimes(1);
    if (name === 'origin') {
      expect(result.current.phase.kind).toBe('origin');
      act(() => result.current.back());
      expect(result.current.phase.kind).toBe('ready');
    } else if (name === 'unconfigured') {
      expect(result.current.phase).toMatchObject({ failure: { kind: 'not_configured' } });
    } else {
      expect(result.current.phase).toMatchObject({ kind: 'ready', failure: { kind: 'error' } });
      expect(result.current.request).toEqual(original());
    }
  });

  // No step-up could run here, although the server asked for one: after a new login that did not start, the page still
  // has its link. When the server itself asks for a new login, that login is the way on.
  it.each([
    ['the server asks for a step-up', { availableFactors: ['totp'], signInRequired: false }, 'step_up'],
    ['the server names no factors', {}, 'step_up'],
    ['the server asks for a new login', { availableFactors: [], signInRequired: true }, 'ready'],
    ['an older server sends an empty list', { availableFactors: [] }, 'ready'],
  ] as const)('a veto that ends in sign_in_required when %s', async (_case, challenge, kind) => {
    const result = await ready();
    const refused = challengeError('error.banklock.veto.step_up_required', 401);
    Object.assign(refused.challenge, challenge);
    bankLock.veto.mockRejectedValueOnce(refused);
    elevate.mockResolvedValue({ status: 'error', kind: 'sign_in_required' });
    act(() => result.current.ask('veto'));
    await act(() => result.current.confirm());
    expect(result.current.phase).toEqual({ kind });
  });

  // What `elevate` answered decides the fallback: an `unavailable` error or the inert `idle` answer means no step-up
  // can run in this app, so the page offers the request's approval link (`step_up`); `null` (the user closed the
  // dialog) shows nothing. `enabled` is not read: `closed-while-disabled` answers `null` with the flag off.
  const answers = {
    success: () => elevated('success'),
    cancelled: () => null,
    'closed-while-disabled': () => null,
    failed: () => elevated('error'),
    unavailable: () => ({ status: 'error', kind: 'unavailable' }),
    idle: () => ({ status: 'idle' }),
  } as const;
  const elsewhere = new Set<keyof typeof answers>(['unavailable', 'idle']);

  it.each(Object.keys(answers) as (keyof typeof answers)[])(
    'REQ-16 REQ-17 REQ-18 veto after a challenge: %s',
    async (outcome) => {
      setUpgrade(outcome !== 'closed-while-disabled');
      const result = await ready();
      const updated = requestFixture({ state: 'vetoed', viewer: rights({ vetoed: true }) });
      bankLock.veto
        .mockRejectedValueOnce(challengeError('error.banklock.veto.step_up_required', 401))
        .mockResolvedValueOnce(updated);
      elevate.mockResolvedValue(answers[outcome]());

      act(() => result.current.ask('veto'));
      expect(bankLock.veto).not.toHaveBeenCalled();
      await act(() => result.current.confirm());

      expect(bankLock.getRequest).toHaveBeenCalledTimes(1);
      expect(bankLock.veto.mock.calls).toEqual(
        Array.from({ length: outcome === 'success' ? 2 : 1 }, () => [tenantId, requestId]),
      );
      expect(result.current.request).toEqual(outcome === 'success' ? updated : original());
      if (outcome === 'success') expect(result.current.phase).toMatchObject({ kind: 'ready', done: 'vetoed' });
      else if (elsewhere.has(outcome)) {
        expect(result.current.phase.kind).toBe('step_up');
        act(() => result.current.back());
        expect(result.current.phase).toEqual({ kind: 'ready' });
      } else {
        expect(result.current.phase).toMatchObject({ kind: 'ready' });
        if (result.current.phase.kind !== 'ready') throw new Error('Expected ready after the dialog');
        expect(result.current.phase.failure).toBeUndefined();
        expect(result.current.phase.done).toBeUndefined();
      }
    },
  );

  describe('when the ids change while an action runs', () => {
    const otherId = 'request-2';
    const other = () => requestFixture({ id: otherId, viewer: rights({ can_sign: true, can_cancel: true, can_veto: true }) });
    const actions = ['startSign', 'finishSign', 'veto', 'cancelRequest'] as const;
    type Hook = ReturnType<typeof mount>;

    beforeEach(() => {
      bankLock.getRequest.mockImplementation(async (_tenant: string, id: string) => (id === requestId ? original() : other()));
    });

    /** Shows the first request and starts the action, whose call to the server answers with `reply`. */
    const started = async (action: (typeof actions)[number], reply: () => Promise<unknown>) => {
      const hook = mount();
      const { result } = hook;
      await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
      if (action === 'finishSign') {
        bankLock.startSign.mockResolvedValueOnce(signStart());
        await act(() => result.current.startSign());
      }
      if (action === 'veto' || action === 'cancelRequest') {
        act(() => result.current.ask(action === 'veto' ? 'veto' : 'withdraw'));
      }
      bankLock[action].mockImplementationOnce(reply);
      let done!: Promise<void>;
      await act(async () => {
        done = action === 'startSign' || action === 'finishSign' ? result.current[action]() : result.current.confirm();
      });
      return { hook, done };
    };
    const moveOn = async ({ result, rerender }: Hook) => {
      rerender({ id: otherId });
      await waitFor(() => expect(result.current.request).toEqual(other()));
      expect(result.current.signStarting).toBe(false);
    };
    const expectOnlyOther = ({ result }: Hook) => {
      expect(result.current.request).toEqual(other());
      expect(result.current.phase).toEqual({ kind: 'ready' });
      expect(result.current.signStarting).toBe(false);
    };

    for (const action of actions) {
      it.each(['answer', 'refusal'] as const)(`drops the late ${action} %s`, async (outcome) => {
        const gate = deferred<void>();
        const { hook, done } = await started(action, async () => {
          await gate.promise;
          if (outcome === 'refusal') throw refusal(closed, 409);
          return action === 'startSign' ? signStart() : requestFixture({ state: 'signing' });
        });
        await moveOn(hook);

        await act(async () => {
          gate.resolve();
          await done;
        });

        expectOnlyOther(hook);
        expect(bankLock.getRequest.mock.calls).toEqual([
          [tenantId, requestId],
          [tenantId, otherId],
        ]);
      });
    }

    it.each(['veto', 'cancelRequest'] as const)('drops the late re-read after a refused %s', async (action) => {
      const reread = deferred<ReturnType<typeof original>>();
      const { hook, done } = await started(action, async () => {
        bankLock.getRequest.mockReturnValueOnce(reread.promise);
        throw refusal(closed, 409);
      });
      await act(() => done);
      expect(hook.result.current.phase).toMatchObject({ kind: 'ready', failure: { kind: 'error', id: closed } });
      await moveOn(hook);

      await act(async () => reread.resolve(requestFixture({ state: 'expired' })));

      expectOnlyOther(hook);
    });

    it('keeps the new sign start pending when the old one answers', async () => {
      const gate = deferred<ReturnType<typeof signStart>>();
      const { hook, done } = await started('startSign', () => gate.promise);
      await moveOn(hook);
      bankLock.startSign.mockReturnValueOnce(new Promise(() => {}));
      await act(async () => void hook.result.current.startSign());

      await act(async () => {
        gate.resolve(signStart());
        await done;
      });

      expect(hook.result.current.signStarting).toBe(true);
      expect(hook.result.current.phase).toEqual({ kind: 'ready' });
    });

    it('sends nothing when the step-up of the old veto succeeds', async () => {
      const prompt = deferred<ReturnType<typeof elevated>>();
      elevate.mockReturnValueOnce(prompt.promise);
      const { hook, done } = await started('veto', async () => {
        throw challengeError('error.banklock.veto.step_up_required', 401);
      });
      expect(elevate).toHaveBeenCalledTimes(1);
      await moveOn(hook);

      await act(async () => {
        prompt.resolve(elevated('success'));
        await done;
      });

      expect(bankLock.veto.mock.calls).toEqual([[tenantId, requestId]]);
      expectOnlyOther(hook);
    });

    it('opens no step-up when the old veto is refused for one', async () => {
      const gate = deferred<void>();
      const { hook, done } = await started('veto', async () => {
        await gate.promise;
        throw challengeError('error.banklock.veto.step_up_required', 401);
      });
      await moveOn(hook);

      await act(async () => {
        gate.resolve();
        await done;
      });

      expect(elevate).not.toHaveBeenCalled();
      expectOnlyOther(hook);
    });

    it.each(['startSign', 'veto', 'cancelRequest'] as const)(
      'sends no %s when the ids change while the person is checked',
      async (action) => {
        const state = { status: 'signed-in', session: { sub: 'user-1' } };
        const person = deferred<typeof state>();
        vi.mocked(usePassflow).mockReturnValue({
          bankLock,
          hostedSession: { state, refresh: () => person.promise },
          subscribe: vi.fn(),
          unsubscribe: vi.fn(),
        } as unknown as ReturnType<typeof usePassflow>);
        const { hook, done } = await started(action, async () => original());
        await moveOn(hook);

        await act(async () => {
          person.resolve(state);
          await done;
        });

        expect(bankLock[action]).not.toHaveBeenCalled();
        expectOnlyOther(hook);
      },
    );

    it('keeps the late sign start after a reload of the same ids', async () => {
      const gate = deferred<ReturnType<typeof signStart>>();
      const { hook, done } = await started('startSign', () => gate.promise);
      await act(async () => hook.result.current.reload());

      await act(async () => {
        gate.resolve(signStart());
        await done;
      });

      expect(hook.result.current.phase).toEqual({ kind: 'sign', start: signStart(), busy: false });
    });
  });
});
