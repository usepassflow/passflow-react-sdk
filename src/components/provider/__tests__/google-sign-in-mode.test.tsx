import { Passflow } from '@passflow/core';
import { cleanup, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePassflow } from '@/hooks';
import { PassflowProvider } from '../passflow-provider';

type ModeProps = Pick<ComponentProps<typeof PassflowProvider>, 'federatedSignInMode' | 'googleNative'>;

let current: Passflow | undefined;
const Probe = () => {
  current = usePassflow();
  return null;
};
const tree = (props: ModeProps, appId = 'app-a') => (
  <PassflowProvider url='https://auth.example.com' appId={appId} parseQueryParams={false} {...props} signInRequired={false}>
    <Probe />
  </PassflowProvider>
);

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  // Never answers: settings that arrive could replace the instance on their own.
  vi.spyOn(Passflow.prototype, 'getAppSettings').mockReturnValue(new Promise(() => undefined));
});
afterEach(() => {
  cleanup();
  current = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('PassflowProvider Google sign-in mode', () => {
  it.each<[ModeProps, Passflow['federatedSignInMode']]>([
    [{}, 'native'],
    [{ federatedSignInMode: 'native' }, 'native'],
    [{ federatedSignInMode: 'redirect' }, 'redirect'],
    [{ federatedSignInMode: 'native-then-redirect' }, 'native-then-redirect'],
    [{ googleNative: false }, 'redirect'],
    [{ googleNative: true }, 'native'],
    [{ googleNative: false, federatedSignInMode: 'native' }, 'native'],
    [{ googleNative: true, federatedSignInMode: 'redirect' }, 'redirect'],
  ])('%j gives %s', (props, mode) => {
    render(tree(props));
    expect(current).toBeInstanceOf(Passflow);
    expect(current?.federatedSignInMode).toBe(mode);
  });

  it.each<[ModeProps, ModeProps, Passflow['federatedSignInMode']]>([
    [{ federatedSignInMode: 'native-then-redirect' }, { federatedSignInMode: 'redirect' }, 'native-then-redirect'],
    [{ googleNative: false }, { googleNative: true }, 'redirect'],
    [{}, { federatedSignInMode: 'redirect' }, 'native'],
  ])('%j is read once: a rerender with %j keeps the instance and %s', (before, after, mode) => {
    const view = render(tree(before));
    const first = current;
    view.rerender(tree(after));
    expect(current).toBe(first);
    expect(current?.federatedSignInMode).toBe(mode);
  });

  it('an instance built later for another app keeps the mode read at mount', () => {
    const view = render(tree({ federatedSignInMode: 'native-then-redirect' }));
    const first = current;
    view.rerender(tree({ federatedSignInMode: 'redirect' }, 'app-b'));
    expect(current).not.toBe(first);
    expect(current?.federatedSignInMode).toBe('native-then-redirect');
  });
});
