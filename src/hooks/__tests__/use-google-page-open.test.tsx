import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type GoogleNativeResult, useGooglePageOpen } from '../use-google-native';

const signedIn: GoogleNativeResult = { status: 'signed-in', answer: { access_token: 'session' } };
const flush = () => act(async () => {});
afterEach(cleanup);
function harness(initial = { shown: true, available: true }) {
  const results: GoogleNativeResult[] = [];
  const onResult = (value: GoogleNativeResult) => {
    results.push(value);
  };
  const attempts: AbortSignal[] = [];
  const autoSignIn = async (signal: AbortSignal): Promise<GoogleNativeResult> => {
    attempts.push(signal);
    await Promise.resolve();
    return signal.aborted ? { status: 'none' } : signedIn;
  };
  const mount = () =>
    renderHook(({ shown, available }) => useGooglePageOpen({ autoAvailable: available, autoSignIn }, shown, onResult), {
      initialProps: initial,
      wrapper: StrictMode,
    });
  return { attempts, results, mount, view: mount() };
}
describe('REQ-2 REQ-4 offering the picker once per sign-in mount', () => {
  it('StrictMode leaves exactly one live attempt and delivers its answer once', async () => {
    const h = harness();
    await flush();
    expect(h.attempts.filter((s) => !s.aborted)).toHaveLength(1);
    expect(h.results).toEqual([signedIn]);
  });
  it('rerenders, leaving the form, and an availability toggle after settlement do not reopen it', async () => {
    const h = harness();
    await flush();
    const count = h.attempts.length;
    for (const [shown, available] of [
      [true, true],
      [false, true],
      [true, true],
      [true, false],
      [true, true],
    ]) {
      h.view.rerender({ shown, available });
    }
    await flush();
    expect(h.attempts).toHaveLength(count);
    expect(h.results).toEqual([signedIn]);
  });
  it('becoming available off the form, then showing the form, does not open it', async () => {
    const h = harness({ shown: false, available: false });
    h.view.rerender({ shown: false, available: true });
    h.view.rerender({ shown: true, available: true });
    await flush();
    expect(h.attempts).toEqual([]);
  });
  it('a real remount after sign-out can deliver the same answer again', async () => {
    const h = harness();
    await flush();
    h.view.unmount();
    h.mount();
    await flush();
    expect(h.results).toEqual([signedIn, signedIn]);
  });
  it('cleanup before a token does not settle the mount', async () => {
    const h = harness();
    h.view.rerender({ shown: true, available: false });
    await flush();
    expect(h.results).toEqual([]);
    expect(h.attempts.every((s) => s.aborted)).toBe(true);
    h.view.rerender({ shown: true, available: true });
    await flush();
    expect(h.results).toEqual([signedIn]);
  });
});
