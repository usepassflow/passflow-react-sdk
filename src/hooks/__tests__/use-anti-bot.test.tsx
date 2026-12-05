import { PassflowEvent } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAntiBot } from '@/hooks';
import { antiBotHostFor } from '@/hooks/anti-bot-host';

type Core = {
  subscribe: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
  setAntiBotTokenProvider: ReturnType<typeof vi.fn>;
};
const makeCore = (): Core => ({ subscribe: vi.fn(), unsubscribe: vi.fn(), setAntiBotTokenProvider: vi.fn() });
// A fresh instance per test: the forced check belongs to an instance and is never cleared.
const current = vi.hoisted(() => ({ core: undefined as unknown }));
let core: Core;

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => current.core }));

type Settings = Parameters<typeof useAntiBot>[0];
const settings = (config: object) => config as Settings;
const vendors = ['turnstile', 'hcaptcha', 'recaptcha'] as const;
type SolveEvent = (typeof PassflowEvent)['AntiBotSolving' | 'AntiBotSolved' | 'Error'];

const subscriberOf = () => {
  expect(core.subscribe).toHaveBeenCalled();
  const calls = core.subscribe.mock.calls.filter(([, events]) =>
    (events as unknown[] | undefined)?.includes(PassflowEvent.AntiBotSolving),
  );
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1]![0] as { onAuthChange: (event: SolveEvent, payload?: unknown) => void };
};
const emit = (event: SolveEvent, provider = 'builtin') =>
  act(() => subscriberOf().onAuthChange(event, { operation: 'sign-in', provider }));
const isSolving = (value: unknown) =>
  !!value && (value as { provider?: string }).provider === 'builtin' && (value as { solving?: boolean }).solving === true;
const tokenRequest = (provider: string, siteKey: string) =>
  ({ action: 'passflow_auth', operation: 'sign-up', provider, siteKey }) as Parameters<
    ReturnType<typeof antiBotHostFor>['tokenFor']
  >[0];

describe('REQ-7 useAntiBot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    core = makeCore();
    current.core = core;
  });

  it.each([
    ['unloaded (null)', null],
    ['unloaded (undefined)', undefined],
    ['implicit bot_friendly', {}],
    ['explicit bot_friendly', { bot_mode: 'bot_friendly', anti_bot: { provider: 'turnstile', site_key: 'unused' } }],
    ...vendors.map((provider) => [provider + ' with no site key', { bot_mode: 'human_only', anti_bot: { provider } }] as const),
  ])('draws no check and never sets the token function for %s', (_, config) => {
    const { result } = renderHook(() => useAntiBot(config as Settings));

    expect(result.current).toBeUndefined();
    expect(core.setAntiBotTokenProvider).not.toHaveBeenCalled();
  });

  it.each([undefined, { provider: 'builtin' }])('reports built-in solve state and unsubscribes (anti_bot=%j)', (anti_bot) => {
    const config = settings({ bot_mode: 'human_only', anti_bot });
    const { result, unmount } = renderHook(() => useAntiBot(config));
    expect(result.current).toEqual({ provider: 'builtin', solving: false });
    const subscriber = subscriberOf();
    expect(core.subscribe).toHaveBeenCalledWith(
      subscriber,
      expect.arrayContaining([PassflowEvent.AntiBotSolving, PassflowEvent.AntiBotSolved, PassflowEvent.Error]),
    );
    expect(core.setAntiBotTokenProvider).not.toHaveBeenCalled();

    emit(PassflowEvent.AntiBotSolving);
    expect(result.current).toEqual({ provider: 'builtin', solving: true });
    emit(PassflowEvent.AntiBotSolved);
    expect(result.current).toEqual({ provider: 'builtin', solving: false });
    emit(PassflowEvent.AntiBotSolving);
    expect(result.current).toEqual({ provider: 'builtin', solving: true });
    emit(PassflowEvent.Error);
    expect(result.current).toEqual({ provider: 'builtin', solving: false });

    unmount();
    expect(core.unsubscribe.mock.calls.map(([removedSubscriber]) => removedSubscriber)).toContain(subscriber);
  });

  it.each([
    ['implicit bot_friendly', {}],
    ['explicit bot_friendly', { bot_mode: 'bot_friendly' }],
  ])('shows "checking your browser" while core solves a built-in check on a %s app', (_, config) => {
    const { result } = renderHook(() => useAntiBot(settings(config)));
    expect(isSolving(result.current)).toBe(false);

    emit(PassflowEvent.AntiBotSolving);
    expect(isSolving(result.current)).toBe(true);
    emit(PassflowEvent.AntiBotSolved);
    expect(isSolving(result.current)).toBe(false);
  });

  it('clears the built-in status when the solve fails', () => {
    const { result } = renderHook(() => useAntiBot(settings({})));
    emit(PassflowEvent.AntiBotSolving);
    expect(isSolving(result.current)).toBe(true);
    emit(PassflowEvent.Error);
    expect(isSolving(result.current)).toBe(false);
  });

  it.each(vendors)('shows no built-in status while a %s value is produced', (provider) => {
    const { result } = renderHook(() => useAntiBot(settings({})));
    emit(PassflowEvent.AntiBotSolving, provider);
    expect(isSolving(result.current)).toBe(false);
    expect(result.current).toBeUndefined();
  });

  it.each(vendors)(
    'answers the host with the latest ready %s widget of the app, never setting the token function',
    async (provider) => {
      const { result } = renderHook(() =>
        useAntiBot(settings({ bot_mode: 'human_only', anti_bot: { provider, site_key: 'fake-key' } })),
      );
      expect(result.current).toMatchObject({ provider, siteKey: 'fake-key' });
      const props = result.current;
      if (!props || !('onReady' in props) || !props.onReady) throw new Error('Expected vendor readiness callback');
      const { onReady } = props;
      const host = antiBotHostFor(core);

      const firstWidget = vi.fn().mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2');
      act(() => onReady(firstWidget));
      await expect(host.tokenFor(tokenRequest(provider, 'fake-key'))).resolves.toBe('token-1');
      await expect(host.tokenFor(tokenRequest(provider, 'fake-key'))).resolves.toBe('token-2');
      expect(firstWidget).toHaveBeenCalledTimes(2);

      act(() => onReady(async () => 'replacement-token'));
      await expect(host.tokenFor(tokenRequest(provider, 'fake-key'))).resolves.toBe('replacement-token');

      expect(core.setAntiBotTokenProvider).not.toHaveBeenCalled();
    },
  );

  it('renders the check the server forces on a bot_friendly app with no anti_bot block, and answers it', async () => {
    const { result } = renderHook(() => useAntiBot(settings({ bot_mode: 'bot_friendly' })));
    expect(result.current).toBeUndefined();
    const host = antiBotHostFor(core);

    let pending!: Promise<string>;
    act(() => {
      pending = host.tokenFor(tokenRequest('turnstile', 'forced-key'));
    });

    await waitFor(() => expect(result.current).toMatchObject({ provider: 'turnstile', siteKey: 'forced-key' }));
    const props = result.current;
    if (!props || !('onReady' in props) || !props.onReady) throw new Error('Expected vendor readiness callback');
    const { onReady } = props;
    act(() => onReady(async () => 'forced-token'));

    await expect(pending).resolves.toBe('forced-token');
    expect(core.setAntiBotTokenProvider).not.toHaveBeenCalled();
  });

  it("draws the server's forced check over the app's own vendor check", async () => {
    const { result } = renderHook(() =>
      useAntiBot(settings({ bot_mode: 'human_only', anti_bot: { provider: 'turnstile', site_key: 'own-key' } })),
    );
    expect(result.current).toMatchObject({ provider: 'turnstile', siteKey: 'own-key' });
    const host = antiBotHostFor(core);

    act(() => {
      void host.tokenFor(tokenRequest('hcaptcha', 'forced-key')).catch(() => undefined);
    });

    await waitFor(() => expect(result.current).toMatchObject({ provider: 'hcaptcha', siteKey: 'forced-key' }));
  });
});
