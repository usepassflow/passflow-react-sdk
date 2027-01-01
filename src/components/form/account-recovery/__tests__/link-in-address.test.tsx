import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  installLandingEnvironment,
  makeObserved,
  type Network,
  renderLanding,
} from '@/components/provider/__tests__/support/federated-harness';
import { AccountRecovery } from '../account-recovery';

// The form on a route of the app, with no flow of ours around it.

let network: Network | undefined;
afterEach(() => {
  network?.restore();
  network = undefined;
});

describe("the administrator's link on a route of the app", () => {
  it.each([
    ['a hash route', '/', '?keep=1', '#/recovery?recovery_token=AB12-CD34&user_id=user-1&tab=2', '/?keep=1#/recovery?tab=2'],
    ['a plain fragment', '/recovery', '?keep=1', '#recovery_token=AB12-CD34&user_id=user-1', '/recovery?keep=1'],
    ['the query', '/recovery', '?keep=1&recovery_token=AB12-CD34&user_id=user-1', '', '/recovery?keep=1'],
  ])('is read from %s and taken out of it', async (_place, pathname, search, hash, left) => {
    network = installLandingEnvironment({ pathname, search: search + hash });
    renderLanding({ observed: makeObserved(), flow: false, children: <AccountRecovery /> }, true);
    await network.releaseSettings();

    expect(await screen.findByDisplayValue('AB12-CD34')).toBeInTheDocument();
    await waitFor(() => expect(window.location.pathname + window.location.search + window.location.hash).toBe(left));
  });
});
