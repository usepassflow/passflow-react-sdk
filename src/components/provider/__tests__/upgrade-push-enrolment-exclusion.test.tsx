import { Passflow, type UpgradeFacade } from '@passflow/core';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpgradeProvider } from '@/components/provider/upgrade-provider';
import { initialState, PassflowContext } from '@/context';
import { appId, installLandingEnvironment } from './support/federated-harness';

const disposers: Array<() => void> = [];

afterEach(() => {
  cleanup();
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

const installedFilter = (url: string, shouldIntercept?: (url: string) => boolean) => {
  const network = installLandingEnvironment({ pathname: '/account', search: '' });
  disposers.push(() => network.restore());
  const passflow = new Passflow({ url, appId, parseQueryParams: false });
  disposers.push(() => passflow.dispose());
  const enable = vi.fn<UpgradeFacade['enable']>(() => () => undefined);
  render(
    <PassflowContext.Provider value={{ state: initialState, dispatch: () => undefined, passflow }}>
      <UpgradeProvider facade={{ enable } as unknown as UpgradeFacade} interceptFetch shouldIntercept={shouldIntercept} />
    </PassflowContext.Provider>,
  );
  return enable.mock.calls[0]?.[0].shouldIntercept;
};

describe('the fetch interceptor and the push enrolment request', () => {
  it.each([
    ['https://auth.example.com/user/device/push', false],
    ['https://auth.example.com/user/device/push?a=1', false],
    ['/passflow/user/device/push', false],
    ['http://[malformed/user/device/push', false],
    ['https://auth.example.com/v2/user/2fa/trusted-devices', true],
    ['https://auth.example.com/user/device/push/more', true],
    ['https://auth.example.com/other?next=/user/device/push', true],
  ])('intercepts %s: %s', (url, intercepted) => {
    expect(installedFilter('https://auth.example.com')?.(url)).toBe(intercepted);
  });

  it("still asks the app's own shouldIntercept, which cannot bring the push enrolment back", () => {
    const own = vi.fn((url: string) => !url.endsWith('/skip'));
    const filter = installedFilter('https://auth.example.com', own);

    expect(filter?.('https://auth.example.com/skip')).toBe(false);
    expect(filter?.('https://auth.example.com/keep')).toBe(true);
    expect(filter?.('https://auth.example.com/user/device/push')).toBe(false);
  });
});
