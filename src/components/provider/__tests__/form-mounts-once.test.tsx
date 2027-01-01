import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { appId, deferred, type HttpReply, installLandingEnvironment, type Network } from './support/federated-harness';

const parentPath = '/oidc/requests/parent-1';
const exchangePath = '/auth/session/exchange';
const parent = { data: { request_id: 'parent-1' } };
const refused = { status: 401, data: { error: 'login_required' } };
const never = () => new Promise<HttpReply>(() => undefined);

let network: Network;
const mounted = vi.fn();

/** Stands for the sign-in form: each mount starts empty. */
const Form = () => {
  useEffect(() => mounted(), []);
  return <input aria-label='Email' />;
};

const open = ({ withAppId = true, search = '?parent_challenge_id=parent-1' } = {}) => {
  network = installLandingEnvironment({ pathname: '/web/signin', search });
  network.endpoints.set('/app/settings', { data: network.settingsData });
  network.endpoints.set(parentPath, parent);
  network.endpoints.set(exchangePath, refused);
  return () =>
    render(
      <PassflowProvider
        appId={withAppId ? appId : undefined}
        url='https://auth.example.com'
        signInRequired={false}
        hostedSession={search !== '' || undefined}
      >
        <Form />
      </PassflowProvider>,
    );
};

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const sent = (path: string) => network.requests.filter((request) => request.path === path);

const expectContinuing = () => {
  expect(screen.getByRole('status')).toHaveTextContent('Continuing…');
  expect(mounted).not.toHaveBeenCalled();
};
const expectForm = () => {
  expect(screen.getByRole('textbox', { name: 'Email' })).toBeVisible();
  expect(screen.queryByText(/Continuing/)).toBeNull();
  expect(mounted).toHaveBeenCalledTimes(1);
};

beforeEach(() => {
  vi.useFakeTimers();
  mounted.mockClear();
});
afterEach(() => {
  network.restore();
  vi.useRealTimers();
});

describe('a page that an authorize request opened mounts its form once', () => {
  it('only after the request was read and the exchange was refused', async () => {
    const show = open();
    const answer = deferred<HttpReply>();
    network.endpoints.set(parentPath, answer.promise);
    show();
    expectContinuing();
    await pass(2_000);
    expectContinuing();
    expect(sent('/app/settings')).toHaveLength(1);

    answer.resolve(parent);
    await pass(0);
    expectForm();
  });

  it('only after the app id was found, when the address has none', async () => {
    const show = open({ withAppId: false });
    const answer = deferred<HttpReply>();
    network.endpoints.set('/settings', answer.promise);
    show();
    await pass(2_000);
    expectContinuing();
    expect(sent(parentPath)).toEqual([]);

    answer.resolve({ data: { login_app: { app_id: appId } } });
    await pass(0);
    expect(sent(exchangePath)).toHaveLength(1);
    expectForm();
  });

  it('when the app id is not found', async () => {
    const show = open({ withAppId: false });
    network.endpoints.set('/settings', { status: 500, data: {} });
    show();
    await pass(0);
    expectForm();
    expect(sent(exchangePath)).toEqual([]);
  });

  it.each([
    ['fails', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['answers an error', () => Promise.resolve({ status: 500, data: {} })],
  ])('when the read of the request %s', async (_name, answer) => {
    const show = open();
    const held = answer();
    held.catch(() => undefined);
    network.endpoints.set(parentPath, held);
    show();
    await pass(0);
    expect(sent(exchangePath)).toHaveLength(1);
    expectForm();
  });

  it.each([
    ['the search for the app id', '/settings', false],
    ['the read of the request', parentPath, true],
    ['the exchange', exchangePath, true],
  ])('10 seconds after %s got no answer', async (_name, path, withAppId) => {
    const show = open({ withAppId });
    network.endpoints.set(path, never());
    show();
    await pass(9_900);
    expectContinuing();
    await pass(200);
    expectForm();
  });

  it('and keeps it when the app id comes after that', async () => {
    const show = open({ withAppId: false });
    const answer = deferred<HttpReply>();
    network.endpoints.set('/settings', answer.promise);
    show();
    await pass(11_000);
    expectForm();

    answer.resolve({ data: { login_app: { app_id: appId } } });
    await pass(0);
    expect(sent(exchangePath)).toEqual([]);
    expectForm();
  });
});

it.each([true, false])('an app without an authorize request shows its page at once (app id given: %s)', async (withAppId) => {
  open({ withAppId, search: '' })();
  expectForm();
  await pass(0);
  expectForm();
  expect(sent(exchangePath)).toEqual([]);
});
