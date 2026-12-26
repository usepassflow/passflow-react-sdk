import { Passflow } from '@passflow/core';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import {
  appId,
  installLandingEnvironment,
  makeObserved,
  type Network,
  renderLanding,
} from '../../../provider/__tests__/support/federated-harness';
import { VerifyChallengeMagicLink } from '../verify-challenge-magic-link';

const parentPath = '/oidc/requests/parent-1';
const startPath = '/auth/passwordless/start';
const expiredId = 'error.auth.flow.parent.expired';
const refusal = { error: 'invalid_request', error_description: 'server text' };

let network: Network | undefined;

afterEach(() => {
  vi.useRealTimers();
  network?.restore();
  network = undefined;
});

it.each([
  { name: 'goes to the sign-in page and reloads it when the request is over', id: expiredId, reloads: 1 },
  { name: 'keeps the message when the server does not name the reason', id: undefined, reloads: 0 },
])('a refused resend of the waiting tab $name', async ({ id, reloads }) => {
  const active = installLandingEnvironment({
    pathname: '/web/signin',
    search: `?appid=${appId}&parent_challenge_id=parent-1`,
  });
  network = active;
  active.endpoints.set(parentPath, { data: { request_id: 'parent-1' } });
  active.endpoints.set('/auth/session/exchange', { status: 401, data: {} });
  active.endpoints.set(startPath, {
    data: { challenge_id: 'link-1', expires_at: '2099-11-04T17:12:00Z', match_code: '4821' },
  });
  active.endpoints.set('/auth/passwordless/status', { data: { status: 'pending' } });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  renderLanding({ observed: makeObserved(), flow: true });
  const emailLink = { strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' }, type: 'internal' };
  await active.releaseSettings({
    ...active.settingsData,
    auth_strategies: [...active.settingsData.auth_strategies, emailLink],
  });
  await user.type(await screen.findByRole('textbox', { name: /email/i }), 'hosted@example.com');
  await user.click(screen.getByRole('button', { name: /with email link$/i }));
  const resend = await screen.findByRole('button', { name: /^resend email/i });
  const waitingPath = window.location.pathname;
  expect(waitingPath).not.toBe('/web/signin');

  active.endpoints.set(parentPath, { status: 400, data: { ...refusal, ...(id ? { id } : {}) } });
  active.endpoints.set(startPath, { status: 400, data: { error: { id: expiredId, message: 'x', status: 400 } } });
  await act(() => vi.advanceTimersByTimeAsync(31_000));
  await waitFor(() => expect(resend).toBeEnabled());
  await user.click(resend);

  await waitFor(() => expect(active.requests.filter(({ path }) => path === parentPath)).toHaveLength(2));
  await waitFor(() => expect(active.reloads).toBe(reloads));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(active.reloads).toBe(reloads);
  expect(new URLSearchParams(window.location.search).get('parent_challenge_id')).toBe('parent-1');
  if (reloads) {
    expect(window.location.pathname).toBe('/web/signin');
    expect(new URLSearchParams(window.location.search).has('challenge_id')).toBe(false);
  } else {
    expect(window.location.pathname).toBe(waitingPath);
    expect(screen.getByText('This sign-in request has expired. Start again.')).toBeVisible();
  }
});

it.each([
  { button: 'Resend email', status: 'pending' as const },
  { button: 'Start again', status: 'expired' as const },
])('"$button" does not reload the waiting address when the router navigates later', async ({ button, status }) => {
  const active = installLandingEnvironment({
    pathname: '/web/verify-challenge-magic-link',
    search: `?appid=${appId}&parent_challenge_id=parent-1&challenge_id=link-1&type=passwordless&challenge_type=magic_link&email=hosted%40example.com`,
  });
  network = active;
  active.endpoints.set(parentPath, { status: 400, data: { ...refusal, id: expiredId } });
  active.endpoints.set('/auth/session/exchange', { status: 401, data: {} });
  active.endpoints.set(startPath, { status: 400, data: { error: { id: expiredId, message: 'x', status: 400 } } });
  vi.spyOn(Passflow.prototype, 'getPendingPasswordlessSignIn').mockReturnValue({} as never);
  vi.spyOn(Passflow.prototype, 'waitForPasswordlessSignIn').mockImplementation(() =>
    status === 'expired' ? Promise.resolve({ status }) : new Promise(() => undefined),
  );
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  // This page's navigate only records the destination: the address stays, as before a router that navigates later.
  const observed = makeObserved();
  renderLanding({ observed, flow: false, children: <VerifyChallengeMagicLink signInPath='/web/signin' /> });
  await active.releaseSettings();
  const action = await screen.findByRole('button', { name: new RegExp(`^${button}`, 'i') });
  await act(() => vi.advanceTimersByTimeAsync(31_000));
  await waitFor(() => expect(action).toBeEnabled());

  await user.click(action);

  await waitFor(() => expect(observed.navigations).toEqual([expect.objectContaining({ to: '/web/signin' })]));
  await waitFor(() => expect(active.requests.filter(({ path }) => path === parentPath)).toHaveLength(2));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(active.reloads).toBe(0);
});
