import { act, render } from '@testing-library/react';
import { type FC, type PropsWithChildren, useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { appId, installLandingEnvironment, type Network } from '@/components/provider/__tests__/support/federated-harness';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { useNavigation } from '@/hooks';
import { TwoFactorLoopPrevention } from '@/utils';

let network: Network;
beforeEach(() => {
  network = installLandingEnvironment({ pathname: '/web/two-factor-setup', search: '' });
});
afterEach(() => network.restore());

const flowNavigate = vi.fn();
const appNavigate = vi.fn();
let navigation: ReturnType<typeof useNavigation>;

const App: FC<PropsWithChildren<{ registers?: boolean }>> = ({ registers, children }) => {
  navigation = useNavigation();
  const { setNavigate } = navigation;
  useEffect(() => {
    if (registers) setNavigate(appNavigate);
  }, [registers, setNavigate]);
  return children;
};

const mount = async (pathname: string, registers = false) => {
  flowNavigate.mockClear();
  appNavigate.mockClear();
  await act(async () => {
    render(
      <PassflowProvider appId={appId} url='https://auth.example.com' router='react-router' signInRequired={false}>
        <App registers={registers}>
          <PassflowFlow location={{ pathname, search: '' }} navigate={flowNavigate} />
        </App>
      </PassflowProvider>,
    );
  });
};

it('redirects from the first effect of a screen once, through the flow, with no page load', async () => {
  await mount('/web/two-factor-setup');

  expect(flowNavigate).toHaveBeenCalledTimes(1);
  expect(flowNavigate.mock.calls[0]?.[0]).toMatchObject({ pathname: '/web/signin' });
  expect(network.forwards).toEqual([]);
  expect(TwoFactorLoopPrevention.getRedirectCount()).toBe(1);
});

it('keeps the navigation an app registers in an effect above the flow', async () => {
  await mount('/web/signin', true);
  act(() => navigation.navigate({ to: '/web/signup' }));

  expect(appNavigate).toHaveBeenCalledTimes(1);
  expect(flowNavigate).not.toHaveBeenCalled();
  expect(network.forwards).toEqual([]);
});
