import { Passflow } from '@passflow/core';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { UpgradeProvider } from '@/components/provider/upgrade-provider';
import type { UpgradeDialogProps } from '@/components/ui/upgrade-dialog';
import { initialState, PassflowContext } from '@/context';
import { setupErrorMessage } from '@/utils/auth-error';
import { appId, authTokens, installLandingEnvironment } from './support/federated-harness';

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

// The new level comes with a token refresh, so without a refresh token the code would be asked for in vain.
it.each([
  ['json_body', false, 'unavailable'],
  ['json_body', true, 'challenge'],
  ['cookie', false, 'challenge'],
] as const)('delivery %s, refresh token stored: %s, shows %s', async (mode, hasRefresh, kind) => {
  const network = installLandingEnvironment({ pathname: '/account', search: '' });
  disposers.push(() => network.restore());
  const { access_token, refresh_token, id_token } = authTokens();
  if (mode === 'cookie') {
    localStorage.setItem(`passflow_id_token:${appId}`, id_token);
    localStorage.setItem(`passflow_delivery_mode:${appId}`, 'cookie');
  } else {
    localStorage.setItem('access', access_token);
    localStorage.setItem('id_token', id_token);
    if (hasRefresh) localStorage.setItem('refresh', refresh_token);
  }
  network.endpoints.set('/api/orders', {
    status: 403,
    data: { error: 'upgrade_required', acr_values: '2', available_factors: ['totp'], totp_digits: 6 },
  });
  const passflow = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
  disposers.push(() => passflow.dispose());
  expect(passflow.getDeliveryMode()).toBe(mode);
  const seen: { dialog?: UpgradeDialogProps } = {};
  render(
    <PassflowContext.Provider value={{ state: initialState, dispatch: () => undefined, passflow }}>
      <UpgradeProvider
        backend='/api'
        interceptFetch
        renderDialog={(props) => {
          seen.dialog = props;
          return null;
        }}
      />
    </PassflowContext.Provider>,
  );
  act(() => void fetch('/api/orders'));
  await waitFor(() => expect(seen.dialog?.open).toBe(true));
  await waitFor(() => expect(seen.dialog?.state.kind).toBe(kind));
  if (kind === 'unavailable') expect(seen.dialog?.state).toMatchObject({ detail: setupErrorMessage });
});
