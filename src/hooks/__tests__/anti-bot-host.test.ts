import { afterEach, describe, expect, it, vi } from 'vitest';
import { antiBotHostFor, FORCED_CHECK_MOUNT_TIMEOUT_MS } from '../anti-bot-host';

// The host answers core's token requests for one Passflow instance: from a mounted widget, or by
// naming the check as the forced one and waiting for a screen to mount its widget.
const context = (provider: 'turnstile' | 'hcaptcha' | 'recaptcha' | undefined, siteKey?: string) =>
  ({ action: 'passflow_auth', operation: 'sign-up', provider, siteKey }) as const;
const turnstile = { provider: 'turnstile', siteKey: 'forced-site-key' } as const;

describe('anti-bot host', () => {
  afterEach(() => vi.useRealTimers());

  it('answers at once from a widget that is already mounted for that check', async () => {
    const host = antiBotHostFor({});
    const getToken = vi.fn().mockResolvedValue('mounted-token');
    host.register(turnstile, getToken);

    await expect(host.tokenFor(context('turnstile', 'forced-site-key'))).resolves.toBe('mounted-token');
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(host.forced()).toBeUndefined();
  });

  it('makes a check with no widget the forced check, tells subscribers, and answers once its widget registers', async () => {
    const host = antiBotHostFor({});
    const listener = vi.fn();
    host.subscribe(listener);

    const pending = host.tokenFor(context('turnstile', 'forced-site-key'));
    await Promise.resolve();

    expect(host.forced()).toEqual(turnstile);
    expect(listener).toHaveBeenCalled();

    host.register(turnstile, async () => 'forced-token');
    await expect(pending).resolves.toBe('forced-token');
  });

  it('does not answer a waiting request from a widget of another check', async () => {
    vi.useFakeTimers();
    const host = antiBotHostFor({});
    const pending = host.tokenFor(context('turnstile', 'forced-site-key'));
    const settled = vi.fn();
    pending.then(settled, settled);

    host.register({ provider: 'hcaptcha', siteKey: 'forced-site-key' }, async () => 'wrong-provider');
    host.register({ provider: 'turnstile', siteKey: 'another-key' }, async () => 'wrong-key');
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).not.toHaveBeenCalled();

    host.register(turnstile, async () => 'right-token');
    await expect(pending).resolves.toBe('right-token');
  });

  it('rejects when no screen mounts the widget within the mount timeout', async () => {
    vi.useFakeTimers();
    const host = antiBotHostFor({});
    const pending = host.tokenFor(context('recaptcha', 'unmounted-key'));
    const outcome = pending.then(
      () => 'resolved',
      () => 'rejected',
    );

    await vi.advanceTimersByTimeAsync(FORCED_CHECK_MOUNT_TIMEOUT_MS - 1);
    const early = await Promise.race([outcome, Promise.resolve('pending')]);
    expect(early).toBe('pending');

    await vi.advanceTimersByTimeAsync(2);
    await expect(outcome).resolves.toBe('rejected');
  });

  it('waits ten seconds for the widget', () => {
    expect(FORCED_CHECK_MOUNT_TIMEOUT_MS).toBe(10_000);
  });

  it.each([
    ['no provider', context(undefined, 'some-key')],
    ['no site key', context('turnstile', undefined)],
  ])('rejects at once with %s', async (_, request) => {
    const host = antiBotHostFor({});
    await expect(host.tokenFor(request)).rejects.toBeDefined();
  });

  it('stops answering from a widget once it unregisters', async () => {
    vi.useFakeTimers();
    const host = antiBotHostFor({});
    const getToken = vi.fn().mockResolvedValue('gone-token');
    host.register(turnstile, getToken);
    host.unregister(turnstile, getToken);

    const outcome = host.tokenFor(context('turnstile', 'forced-site-key')).then(
      () => 'resolved',
      () => 'rejected',
    );
    await vi.advanceTimersByTimeAsync(FORCED_CHECK_MOUNT_TIMEOUT_MS + 1);
    await expect(outcome).resolves.toBe('rejected');
    expect(getToken).not.toHaveBeenCalled();
  });

  it('keeps one host per instance and a separate one for another instance', () => {
    const instance = {};
    expect(antiBotHostFor(instance)).toBe(antiBotHostFor(instance));
    expect(antiBotHostFor({})).not.toBe(antiBotHostFor(instance));
  });
});
