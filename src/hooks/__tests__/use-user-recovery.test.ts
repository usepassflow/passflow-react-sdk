import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUserRecovery } from '@/hooks/use-user-recovery';
import { createUserRecoveryClient, type UserRecoveryClient } from '@/utils/user-recovery-client';

vi.mock('@/hooks/use-upgrade', () => ({
  useUpgrade: vi.fn(),
}));

import { useUpgrade } from '@/hooks/use-upgrade';

const resetLinkResult = { expires_at: '2026-12-05T10:00:00Z', email_sent: true };
const clearResult = { email_sent: true };
const codeResult = { code: 'K7Q2-9XWD-4M8P', expires_at: '2026-12-04T10:15:00Z', email_sent: false };

/** A real refusal, produced by the public client from a server error answer. */
const refusal = async (status: number, id?: string, message = 'refused') => {
  const client = createUserRecoveryClient({
    url: 'https://auth.example.com',
    getAccessToken: () => 'admin-token',
    fetch: (async () =>
      new Response(JSON.stringify(id ? { error: { id, message } } : {}), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
  });
  return client.clearSecondFactors('user-1').catch((error: unknown) => error);
};
const stepUpRefusal = () => refusal(403, 'error.2fa.recovery.step_up_required', 'step up');

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const elevate = vi.fn();
const upgrade = (enabled: boolean) =>
  vi.mocked(useUpgrade).mockReturnValue({ enabled, elevate } as unknown as ReturnType<typeof useUpgrade>);

const makeClient = () => ({
  sendResetLink: vi.fn(async () => resetLinkResult),
  clearSecondFactors: vi.fn(async () => clearResult),
  issueBypassCode: vi.fn(async () => codeResult),
});

type Options = { appId?: string; onStepUpRequired?: () => Promise<boolean> };
const render = (client: ReturnType<typeof makeClient>, options: Options = { appId: 'app-1' }) =>
  renderHook(() => useUserRecovery({ userId: 'user-1', client: client as unknown as UserRecoveryClient, ...options }));

const run = async (result: { current: ReturnType<typeof useUserRecovery> }, action: 'reset_link' | 'clear' | 'bypass_code') => {
  act(() => result.current.ask(action));
  await act(async () => {
    await result.current.confirm();
  });
};

const calls = (client: ReturnType<typeof makeClient>) =>
  client.sendResetLink.mock.calls.length +
  client.clearSecondFactors.mock.calls.length +
  client.issueBypassCode.mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  upgrade(false);
});

describe('useUserRecovery confirmation (REQ-UR-4)', () => {
  it('starts idle', () => {
    const { result } = render(makeClient());
    expect(result.current.phase).toEqual({ kind: 'idle' });
  });

  for (const action of ['reset_link', 'clear', 'bypass_code'] as const) {
    it(`asking for ${action} only opens a confirmation; nothing is sent`, () => {
      const client = makeClient();
      const { result } = render(client);

      act(() => result.current.ask(action));

      expect(result.current.phase).toEqual({ kind: 'confirm', action });
      expect(calls(client)).toBe(0);
    });

    it(`cancelling ${action} goes back to idle and sends nothing`, () => {
      const client = makeClient();
      const { result } = render(client);

      act(() => result.current.ask(action));
      act(() => result.current.cancel());

      expect(result.current.phase).toEqual({ kind: 'idle' });
      expect(calls(client)).toBe(0);
    });
  }

  it('confirming reset_link sends the link through the app and shows done', async () => {
    const client = makeClient();
    const { result } = render(client);

    await run(result, 'reset_link');

    expect(client.sendResetLink).toHaveBeenCalledTimes(1);
    expect(client.sendResetLink).toHaveBeenCalledWith('user-1', 'app-1');
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'done', action: 'reset_link', result: resetLinkResult }));
  });

  it('confirming clear clears and shows done', async () => {
    const client = makeClient();
    const { result } = render(client);

    await run(result, 'clear');

    expect(client.clearSecondFactors).toHaveBeenCalledTimes(1);
    expect(client.clearSecondFactors).toHaveBeenCalledWith('user-1');
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'done', action: 'clear', result: clearResult }));
  });

  it('confirming bypass_code shows the code', async () => {
    const client = makeClient();
    const { result } = render(client);

    await run(result, 'bypass_code');

    expect(client.issueBypassCode).toHaveBeenCalledTimes(1);
    expect(client.issueBypassCode).toHaveBeenCalledWith('user-1');
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'code', result: codeResult }));
  });

  it('is working while the action is in flight', async () => {
    const client = makeClient();
    const held = deferred<typeof clearResult>();
    client.clearSecondFactors.mockReturnValue(held.promise);
    const { result } = render(client);

    act(() => result.current.ask('clear'));
    let pending!: Promise<unknown>;
    act(() => {
      pending = Promise.resolve(result.current.confirm());
    });

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'working', action: 'clear' }));
    await act(async () => {
      held.resolve(clearResult);
      await pending;
    });
    expect(result.current.phase).toEqual({ kind: 'done', action: 'clear', result: clearResult });
  });

  it('done() goes back to idle and drops the bypass code (shown once)', async () => {
    const client = makeClient();
    const { result } = render(client);
    await run(result, 'bypass_code');
    await waitFor(() => expect(result.current.phase.kind).toBe('code'));

    act(() => result.current.done());

    expect(result.current.phase).toEqual({ kind: 'idle' });
    expect(JSON.stringify(result.current)).not.toContain(codeResult.code);
  });

  it('reset_link without an app id fails without a request', async () => {
    const client = makeClient();
    const { result } = render(client, {});

    await run(result, 'reset_link');

    expect(client.sendResetLink).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.phase).toMatchObject({ kind: 'failed', action: 'reset_link' }));
  });
});

describe('useUserRecovery failures (REQ-UR-5)', () => {
  it('a refused action is failed with the error', async () => {
    const client = makeClient();
    const error = await refusal(500);
    client.clearSecondFactors.mockRejectedValue(error);
    const { result } = render(client);

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'failed', action: 'clear', error }));
  });

  it('confirm() from failed retries the same action', async () => {
    const client = makeClient();
    client.issueBypassCode.mockRejectedValueOnce(await refusal(500));
    const { result } = render(client);
    await run(result, 'bypass_code');
    await waitFor(() => expect(result.current.phase.kind).toBe('failed'));

    await act(async () => {
      await result.current.confirm();
    });

    expect(client.issueBypassCode).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'code', result: codeResult }));
  });
});

describe('useUserRecovery step-up (REQ-UR-6)', () => {
  it('without a callback or an upgrade provider, a step-up refusal shows the notice', async () => {
    const client = makeClient();
    client.clearSecondFactors.mockRejectedValue(await stepUpRefusal());
    const { result } = render(client);

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'step_up', action: 'clear' }));
    expect(elevate).not.toHaveBeenCalled();
    expect(client.clearSecondFactors).toHaveBeenCalledTimes(1);
  });

  it('the callback is asked first; true repeats the action once', async () => {
    upgrade(true);
    const client = makeClient();
    client.clearSecondFactors.mockRejectedValueOnce(await stepUpRefusal());
    const onStepUpRequired = vi.fn(async () => true);
    const { result } = render(client, { appId: 'app-1', onStepUpRequired });

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'done', action: 'clear', result: clearResult }));
    expect(onStepUpRequired).toHaveBeenCalledTimes(1);
    expect(elevate).not.toHaveBeenCalled();
    expect(client.clearSecondFactors).toHaveBeenCalledTimes(2);
  });

  it('the callback answering false shows the notice without a retry', async () => {
    upgrade(true);
    const client = makeClient();
    client.clearSecondFactors.mockRejectedValue(await stepUpRefusal());
    const onStepUpRequired = vi.fn(async () => false);
    const { result } = render(client, { appId: 'app-1', onStepUpRequired });

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'step_up', action: 'clear' }));
    expect(client.clearSecondFactors).toHaveBeenCalledTimes(1);
  });

  it('a callback that throws counts as false', async () => {
    const client = makeClient();
    client.issueBypassCode.mockRejectedValue(await stepUpRefusal());
    const onStepUpRequired = vi.fn(async () => {
      throw new Error('popup closed');
    });
    const { result } = render(client, { appId: 'app-1', onStepUpRequired });

    await run(result, 'bypass_code');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'step_up', action: 'bypass_code' }));
    expect(client.issueBypassCode).toHaveBeenCalledTimes(1);
  });

  it('with an upgrade provider and no callback, elevates to level 2 and repeats once on success', async () => {
    upgrade(true);
    elevate.mockResolvedValue({ status: 'success' });
    const client = makeClient();
    client.sendResetLink.mockRejectedValueOnce(await stepUpRefusal());
    const { result } = render(client);

    await run(result, 'reset_link');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'done', action: 'reset_link', result: resetLinkResult }));
    expect(elevate).toHaveBeenCalledTimes(1);
    expect(elevate).toHaveBeenCalledWith(expect.objectContaining({ acrValues: '2' }));
    expect(client.sendResetLink).toHaveBeenCalledTimes(2);
    expect(client.sendResetLink).toHaveBeenLastCalledWith('user-1', 'app-1');
  });

  it('an elevation that does not succeed shows the notice', async () => {
    upgrade(true);
    elevate.mockResolvedValue({ status: 'cancelled' });
    const client = makeClient();
    client.clearSecondFactors.mockRejectedValue(await stepUpRefusal());
    const { result } = render(client);

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'step_up', action: 'clear' }));
    expect(client.clearSecondFactors).toHaveBeenCalledTimes(1);
  });

  it('a retry refused again with step-up shows the notice; only one retry', async () => {
    const client = makeClient();
    client.clearSecondFactors.mockRejectedValue(await stepUpRefusal());
    const onStepUpRequired = vi.fn(async () => true);
    const { result } = render(client, { appId: 'app-1', onStepUpRequired });

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'step_up', action: 'clear' }));
    expect(onStepUpRequired).toHaveBeenCalledTimes(1);
    expect(client.clearSecondFactors).toHaveBeenCalledTimes(2);
  });

  it('a retry refused with another error is failed', async () => {
    const client = makeClient();
    const other = await refusal(500);
    client.clearSecondFactors.mockRejectedValueOnce(await stepUpRefusal()).mockRejectedValueOnce(other);
    const onStepUpRequired = vi.fn(async () => true);
    const { result } = render(client, { appId: 'app-1', onStepUpRequired });

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'failed', action: 'clear', error: other }));
    expect(client.clearSecondFactors).toHaveBeenCalledTimes(2);
  });

  it('a 403 that is not step-up is a plain failure', async () => {
    const client = makeClient();
    const forbidden = await refusal(403, 'error.forbidden');
    client.clearSecondFactors.mockRejectedValue(forbidden);
    const onStepUpRequired = vi.fn(async () => true);
    const { result } = render(client, { appId: 'app-1', onStepUpRequired });

    await run(result, 'clear');

    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'failed', action: 'clear', error: forbidden }));
    expect(onStepUpRequired).not.toHaveBeenCalled();
  });
});

describe('useUserRecovery start (REQ-UR-4)', () => {
  it('start(reset_link) from idle sends the link at once, with no confirmation phase', async () => {
    const client = makeClient();
    const held = deferred<typeof resetLinkResult>();
    client.sendResetLink.mockReturnValue(held.promise);
    const kinds: string[] = [];
    const { result } = renderHook(() => {
      const recovery = useUserRecovery({ userId: 'user-1', client: client as unknown as UserRecoveryClient, appId: 'app-1' });
      kinds.push(recovery.phase.kind);
      return recovery;
    });

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.start('reset_link');
    });
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'working', action: 'reset_link' }));
    await act(async () => {
      held.resolve(resetLinkResult);
      await pending;
    });

    expect(result.current.phase).toEqual({ kind: 'done', action: 'reset_link', result: resetLinkResult });
    expect(kinds).not.toContain('confirm');
    expect(client.sendResetLink).toHaveBeenCalledTimes(1);
    expect(client.sendResetLink).toHaveBeenCalledWith('user-1', 'app-1');
  });

  it('start(bypass_code) from idle shows the code after one request', async () => {
    const client = makeClient();
    const { result } = render(client);

    await act(async () => {
      await result.current.start('bypass_code');
    });

    expect(client.issueBypassCode).toHaveBeenCalledWith('user-1');
    expect(calls(client)).toBe(1);
    expect(result.current.phase).toEqual({ kind: 'code', result: codeResult });
  });

  it('start(clear) from idle clears after one request', async () => {
    const client = makeClient();
    const { result } = render(client);

    await act(async () => {
      await result.current.start('clear');
    });

    expect(calls(client)).toBe(1);
    expect(result.current.phase).toEqual({ kind: 'done', action: 'clear', result: clearResult });
  });

  it('a refused start is failed with the error, and confirm() retries it', async () => {
    const client = makeClient();
    const error = await refusal(500);
    client.issueBypassCode.mockRejectedValueOnce(error);
    const { result } = render(client);

    await act(async () => {
      await result.current.start('bypass_code');
    });
    expect(result.current.phase).toEqual({ kind: 'failed', action: 'bypass_code', error });

    await act(async () => {
      await result.current.confirm();
    });
    expect(client.issueBypassCode).toHaveBeenCalledTimes(2);
    expect(result.current.phase).toEqual({ kind: 'code', result: codeResult });
  });

  it('start does nothing while a confirmation is open', async () => {
    const client = makeClient();
    const { result } = render(client);
    act(() => result.current.ask('clear'));

    await act(async () => {
      await result.current.start('bypass_code');
    });

    expect(calls(client)).toBe(0);
    expect(result.current.phase).toEqual({ kind: 'confirm', action: 'clear' });
  });

  it('start does nothing while another action is in flight', async () => {
    const client = makeClient();
    const held = deferred<typeof resetLinkResult>();
    client.sendResetLink.mockReturnValue(held.promise);
    const { result } = render(client);
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.start('reset_link');
    });
    await waitFor(() => expect(result.current.phase.kind).toBe('working'));

    await act(async () => {
      await result.current.start('bypass_code');
    });

    expect(client.issueBypassCode).not.toHaveBeenCalled();
    expect(result.current.phase).toEqual({ kind: 'working', action: 'reset_link' });
    await act(async () => {
      held.resolve(resetLinkResult);
      await pending;
    });
    expect(calls(client)).toBe(1);
  });

  it('start does nothing on a result that has not been closed', async () => {
    const client = makeClient();
    const { result } = render(client);
    await act(async () => {
      await result.current.start('bypass_code');
    });
    expect(result.current.phase.kind).toBe('code');

    await act(async () => {
      await result.current.start('reset_link');
    });

    expect(client.sendResetLink).not.toHaveBeenCalled();
    expect(result.current.phase).toEqual({ kind: 'code', result: codeResult });
  });

  it('ask then confirm still works after a started action was closed', async () => {
    const client = makeClient();
    const { result } = render(client);
    await act(async () => {
      await result.current.start('reset_link');
    });
    act(() => result.current.done());
    expect(result.current.phase).toEqual({ kind: 'idle' });

    await run(result, 'clear');

    expect(client.clearSecondFactors).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.phase).toEqual({ kind: 'done', action: 'clear', result: clearResult }));
  });
});
