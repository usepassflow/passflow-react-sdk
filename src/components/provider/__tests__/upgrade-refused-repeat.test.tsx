import { Passflow, PassflowError } from '@passflow/core';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UpgradeProvider } from '@/components/provider/upgrade-provider';
import type { UpgradeDialogProps } from '@/components/ui/upgrade-dialog';
import { initialState, PassflowContext } from '@/context';
import { type UseUpgradeResult, useUpgrade } from '@/hooks/use-upgrade';
import { appId, authTokens, type HttpReply, installLandingEnvironment, type Network } from './support/federated-harness';

const vetoPath = '/user/bank-lock/tenants/t1/requests/r1/veto';
const apiPath = '/api/orders';
const challenged: HttpReply = {
  status: 403,
  data: { error: 'upgrade_required', acr_values: '2', available_factors: ['totp'], totp_digits: 6 },
};
const refusal = (id: string, status: number): HttpReply => ({
  status,
  data: { error: { id, message: 'Refused.', status, location: '', time: '' } },
});

const disposers: Array<() => void> = [];

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

const setUp = () => {
  const network: Network = installLandingEnvironment({ pathname: '/account', search: '' });
  disposers.push(() => network.restore());
  const { access_token, refresh_token, id_token } = authTokens();
  localStorage.setItem('access', access_token);
  localStorage.setItem('refresh', refresh_token);
  localStorage.setItem('id_token', id_token);
  network.endpoints.set('/auth/refresh', { data: authTokens() });
  const passflow = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
  disposers.push(() => passflow.dispose());
  const seen: { upgrade?: UseUpgradeResult; dialog?: UpgradeDialogProps } = {};
  const Probe = () => {
    seen.upgrade = useUpgrade();
    return null;
  };
  render(
    <PassflowContext.Provider value={{ state: initialState, dispatch: () => undefined, passflow }}>
      <UpgradeProvider
        backend='/api'
        interceptFetch
        renderDialog={(props) => {
          seen.dialog = props;
          return null;
        }}
      >
        <Probe />
      </UpgradeProvider>
    </PassflowContext.Provider>,
  );
  return { network, passflow, seen };
};

/** Answers the first request to `path` with a challenge and the repeated one with `repeat`. */
const challengeOnce = (network: Network, path: string, repeat: () => HttpReply) => {
  let sent = 0;
  network.endpoints.set(path, () => (sent++ === 0 ? challenged : repeat()));
  return () => sent;
};

/** Starts `call`, answers its prompt, and gives what the call ended with. */
const verify = async (seen: { upgrade?: UseUpgradeResult }, call: () => Promise<unknown>) => {
  let ended: Promise<unknown> = Promise.resolve();
  act(() => {
    ended = call().catch((error: unknown) => error);
  });
  await waitFor(() => expect(seen.upgrade?.status).toBe('challenged'));
  let result: unknown;
  await act(async () => {
    seen.upgrade?.submit('123456');
    result = await ended;
  });
  return result;
};

describe('a repeated request that fails after a passed step-up', () => {
  it.each([
    ['error.banklock.request.closed', 409],
    ['error.validation', 422],
    ['error.server', 500],
  ])('closes the dialog and rejects with its own %s', async (id, status) => {
    const { network, passflow, seen } = setUp();
    const sent = challengeOnce(network, vetoPath, () => refusal(id, status));

    const error = await verify(seen, () => passflow.bankLock.veto('t1', 'r1'));

    expect(error).toBeInstanceOf(PassflowError);
    expect(error).toMatchObject({ id, status });
    expect(sent()).toBe(2);
    await waitFor(() => expect(seen.upgrade?.status).toBe('idle'));
    expect(seen.dialog?.open).toBe(false);
  });

  it("gives an app's own fetch its network error, with no dialog", async () => {
    const { network, seen } = setUp();
    const lost = new TypeError('Failed to fetch');
    challengeOnce(network, apiPath, () => {
      throw lost;
    });

    expect(await verify(seen, () => fetch(apiPath))).toBe(lost);

    await waitFor(() => expect(seen.upgrade?.status).toBe('idle'));
    expect(seen.dialog?.open).toBe(false);
  });

  it("gives an app's own fetch the refused answer, with no failure in the dialog", async () => {
    const { network, seen } = setUp();
    challengeOnce(network, apiPath, () => refusal('error.orders.closed', 409));

    const response = (await verify(seen, () => fetch(apiPath))) as Response;

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { id: 'error.orders.closed' } });
    await waitFor(() => expect(seen.dialog?.state.kind).toBe('success'));
  });
});

it('keeps the dialog when the verification itself is lost on the network', async () => {
  const { network, passflow, seen } = setUp();
  const sent = challengeOnce(network, vetoPath, () => ({ data: {} }));
  network.endpoints.set('/auth/refresh', refusal('error.service.unavailable', 503));

  await verify(seen, () => passflow.bankLock.veto('t1', 'r1'));

  expect(sent()).toBe(1);
  await waitFor(() => expect(seen.dialog?.state.kind).toBe('transport'));
  expect(seen.dialog?.open).toBe(true);
  expect(seen.upgrade?.errorKind).toBe('transport');
});
