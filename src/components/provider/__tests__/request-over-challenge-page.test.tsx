import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { appId, installLandingEnvironment, makeObserved, type Network, renderLanding } from './support/federated-harness';

const exchangePath = '/auth/session/exchange';

let network: Network | undefined;

afterEach(() => {
  network?.restore();
  network = undefined;
});

it.each([
  ['an opened link', '/web/verify-challenge-otp'],
  ['a waiting page', '/web/verify-challenge-magic-link'],
])('%s with a challenge in its address goes on when its request is over', async (_name, pathname) => {
  const active = installLandingEnvironment({
    pathname,
    search: `?appid=${appId}&parent_challenge_id=parent-1&challenge_id=link-1`,
  });
  network = active;
  active.endpoints.set('/oidc/requests/parent-1', {
    status: 400,
    data: {
      error: 'invalid_request',
      id: 'error.auth.flow.parent.expired',
      redirect_uri: 'https://rp.example.com/callback',
      state: 'rp-state',
      oidc_prompt_none: true,
    },
  });
  active.endpoints.set(exchangePath, { status: 401, data: { error: 'login_required' } });
  renderLanding({ observed: makeObserved(), flow: false, children: <p>The page of the challenge</p> });
  await active.releaseSettings();

  await waitFor(() => expect(active.requests.filter(({ path }) => path === exchangePath)).toHaveLength(1));
  expect(await screen.findByText('The page of the challenge')).toBeVisible();
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByTestId('oidc-request-over')).not.toBeInTheDocument();
  expect(active.forwards).toEqual([]);
});
